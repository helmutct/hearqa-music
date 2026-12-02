/**
 * Cross-app drift guard for the files each frontend keeps its own copy of.
 *
 * WHY COPIES AND NOT A SHARED PACKAGE
 * ===================================
 * `hearqa-music` and `hearqa-karaoke` are independent npm packages with NO
 * workspace. "Extract shared" therefore means creating one — a real structural
 * change to how each builds, installs and releases, not a file move. That cost
 * was weighed against the measured risk and rejected:
 *
 *   webAuth.ts       one copy per app, ~340 lines each
 *   check-i18n.mjs   one copy per app, 97 lines each
 *
 * The case for extracting `webAuth` was that it had ALREADY diverged on
 * security behaviour. Measured, it has not: every copy runs the identical PKCE
 * guard, `!verifier || !state || state !== expectedNonce`. The differences are
 * comment wording, formatting, and per-app constants that MUST differ (storage
 * keys, native redirect scheme). A shared module would have to take all of
 * those as configuration, so the shared part is the ~20 lines that were never
 * at risk, while the parts that actually broke in production — the redirect
 * scheme, the storage keys — stay per-app either way.
 *
 * So: keep the copies, and make drift in the part that MATTERS a red build.
 *
 * WHAT DRIFT ACTUALLY COST HERE (both real, both found by reading)
 * ===============================================================
 *   - `hearqa-karaoke` was forked from a sibling app and kept the SOURCE
 *     app's `com.hearqa.<app>://oauthredirect` while its manifest registered
 *     `com.hearqa.karaoke`. Nothing failed to compile or run; Android routed
 *     the finished sign-in to whichever app owned the scheme, so with both
 *     installed that other app took the session and karaoke could never sign
 *     in. Measured on a real device 2026-08-04.
 *   - The same fork left karaoke using the source app's localStorage keys.
 *     Harmless only because the two are separate origins — a fact no reader
 *     can see from the file.
 *
 * Both are per-app constants wearing another app's name. That is the shape
 * this guard checks, alongside the security invariant that must NOT vary.
 *
 * Mirrors `hearqa-asr-cf/scripts/check-party-protocol.mjs`: pure Node, no
 * deps, exits 1 naming the offending file.
 */
import { readFileSync, existsSync } from 'fs';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

// Every app that keeps a copy of the files below. An app listed here but no
// longer present is skipped by the `existsSync` guards rather than failing, so
// this list is the one place to add the next fork — and to drop a retired app,
// which is what keeps the final count honest.
const APPS = ['hearqa-music', 'hearqa-karaoke'];

const problems = [];

// ── 1. The PKCE guard must be IDENTICAL everywhere ──────────────────────────
//
// This is the one line in webAuth.ts that is a security control rather than a
// configuration choice. It rejects an OAuth callback whose PKCE verifier is
// missing or whose state nonce does not match — i.e. the CSRF / code-injection
// defence. If one app ever relaxes it, that app alone becomes attackable and
// nothing else in the build would notice.
const PKCE_GUARD = '!verifier || !state || state !== expectedNonce';

for (const app of APPS) {
  const file = join(repo, app, 'src', 'lib', 'webAuth.ts');
  if (!existsSync(file)) continue;
  const src = readFileSync(file, 'utf8');
  if (!src.includes(PKCE_GUARD)) {
    problems.push(
      `${app}/src/lib/webAuth.ts: the PKCE/state guard is missing or was ` +
        `rewritten. Every app must reject a callback with ` +
        `\`${PKCE_GUARD}\` — this is the CSRF defence, not a style choice.`,
    );
  }
}

// ── 2. Per-app constants must carry THIS app's name ─────────────────────────
//
// The fork bugs above were both "another app's identifier survived the copy".
// Checking the app's own name appears in its own constants catches the whole
// class, including the next fork.
const OWN_NAME = { 'hearqa-music': 'music', 'hearqa-karaoke': 'karaoke' };

for (const app of APPS) {
  const file = join(repo, app, 'src', 'lib', 'webAuth.ts');
  if (!existsSync(file)) continue;
  const src = readFileSync(file, 'utf8');
  const me = OWN_NAME[app];

  for (const konst of ['PKCE_VERIFIER_KEY', 'STATE_NONCE_KEY', 'NATIVE_REDIRECT_URI']) {
    const m = src.match(new RegExp(`const ${konst} = '([^']+)'`));
    if (!m) continue;
    const value = m[1];
    const foreign = Object.values(OWN_NAME).filter((n) => n !== me && value.includes(n));
    if (foreign.length) {
      problems.push(
        `${app}/src/lib/webAuth.ts: ${konst} = '${value}' names ` +
          `'${foreign[0]}', not '${me}'. A constant carrying another app's ` +
          `identity is how karaoke's Android sign-in was routed to a ` +
          `DIFFERENT app — it neither fails to compile nor throws at runtime.`,
      );
    }
  }
}

// ── 3. The i18n guard must actually run in every app's build ────────────────
//
// The per-app copies of check-i18n.mjs are functionally identical (only the
// app name in two strings differs), so they are genuine duplication — but the
// thing worth guarding is not their text, it is that each build RUNS one.
// `hearqa-music` shipped without a lint step and had the weakest build of the
// family; a locale guard that exists but is not wired is the same failure.
for (const app of APPS) {
  const pkgPath = join(repo, app, 'package.json');
  if (!existsSync(pkgPath)) continue;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const scripts = pkg.scripts || {};
  // Only scripts that BUILD THE APP. `build:icons` and friends generate
  // assets and never bundle a locale, so requiring the check there would be
  // noise — and a guard that cries wolf is one people learn to skip.
  // Detected by what the script actually does (invokes the bundler) rather
  // than by name, so a differently-named build is still covered.
  const buildish = Object.entries(scripts).filter(
    ([name, body]) =>
      name.startsWith('build') && /\bvite build\b|\btsc\b/.test(String(body)),
  );

  for (const [name, body] of buildish) {
    if (!String(body).includes('check-i18n')) {
      problems.push(
        `${app}/package.json: script "${name}" does not run check-i18n.mjs, ` +
          `so a missing translation ships silently as English to a ` +
          `non-English user.`,
      );
    }
  }
}

// ── The audio capture chain ────────────────────────────────────────────────
//
// One more duplicated file, outside the app family above: the downsample
// AudioWorklet, shared between
// `hearqa-website` (interview transcription) and `hearqa-music` (ambient
// voice). Unlike `webAuth.ts`, this file has NO per-app constants — it is pure
// DSP — so the correct assertion is stricter: byte equality.
//
// It also carries the one line in this codebase that has already shipped a
// total-failure bug. `decimStep` must be a FRACTIONAL division:
//
//     this.decimStep = this.sourceSampleRate / TARGET_SAMPLE_RATE
//
// Rounded, a 44.1 kHz AudioContext (iOS Safari, much Android hardware) yields
// 14700 Hz instead of 16000 Hz. Whisper hears every voice pitched ~8% low and
// returns gibberish — which reads as "the model is bad", not "one number is
// wrong". Naming the exact regression here means a re-introduction is a red
// build rather than a support ticket.
const WORKLET = 'audio/downsample-processor.js';
const WORKLET_COPIES = [
  join(repo, 'hearqa-website', 'public', WORKLET),
  join(repo, 'hearqa-music', 'public-web', WORKLET),
];

const workletPresent = WORKLET_COPIES.filter((f) => existsSync(f));
if (workletPresent.length > 1) {
  const hashes = workletPresent.map((f) => [
    f,
    createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 12),
  ]);
  const distinct = new Set(hashes.map(([, h]) => h));
  if (distinct.size > 1) {
    problems.push(
      `${WORKLET} has DIVERGED across apps (` +
        hashes.map(([f, h]) => `${f.replace(repo + '/', '')}=${h}`).join(', ') +
        `). It is pure DSP with no per-app constants, so the copies must be ` +
        `byte-identical; a difference is a silent transcription-quality bug.`,
    );
  }
}

for (const file of workletPresent) {
  const src = readFileSync(file, 'utf8');
  const where = file.replace(repo + '/', '');
  if (!/this\.decimStep\s*=\s*this\.sourceSampleRate\s*\/\s*TARGET_SAMPLE_RATE\s*;/.test(src)) {
    problems.push(
      `${where}: decimStep is not a plain fractional division. Any rounding ` +
        `shifts the output sample rate on 44.1kHz contexts and Whisper ` +
        `returns gibberish.`,
    );
  }
  if (/decimStep\s*=\s*Math\.(round|floor|ceil|trunc)/.test(src)) {
    problems.push(
      `${where}: decimStep is ROUNDED — this is the exact bug that shipped ` +
        `once and produced unusable transcripts on iOS.`,
    );
  }
}

// The capture constraints are counter-intuitive by design: NS and AGC are
// disabled because they degrade Whisper (browser NS is RNNoise, tuned for
// human listeners; AGC moves the spectral floor mid-utterance). Anyone
// reconstructing this from memory will "fix" them, and the damage is a quiet
// accuracy loss nobody traces back to a constraint object.
for (const app of APPS.concat('hearqa-website')) {
  for (const rel of [
    join('src', 'lib', 'audio', 'captureStreams.ts'),
    join('src', 'features', 'live-audio', 'captureStreams.ts'),
  ]) {
    const file = join(repo, app, rel);
    if (!existsSync(file)) continue;
    // READ THE OBJECT, NOT THE FILE. The first version tested the whole
    // source, so the PROSE explaining these flags satisfied it: flipping the
    // real `noiseSuppression` to `true` left the build green because the
    // sentence "`noiseSuppression: false` ... look like mistakes" still
    // matched. A guard that its own documentation can satisfy is decorative.
    const src = readFileSync(file, 'utf8');
    const obj = src.slice(src.indexOf('MIC_CONSTRAINTS'));
    const body = obj.slice(obj.indexOf('{'), obj.indexOf('}') + 1);
    if (!/noiseSuppression:\s*false/.test(body) || !/autoGainControl:\s*false/.test(body)) {
      problems.push(
        `${app}/${rel}: MIC_CONSTRAINTS must keep noiseSuppression:false and ` +
          `autoGainControl:false. Both are lossy pre-processors tuned for a ` +
          `human listener on a phone call, and they cost accuracy for every ` +
          `consumer here: measurably higher WER for the website's ` +
          `Whisper-class ASR, and the same removed detail for the music app's ` +
          `Gemini path, which also reads prosody and non-speech sound.`,
      );
    }
  }
}

// ── N. Cada app tem uma IDENTIDADE VISUAL própria ───────────────────────────
//
// O DEFEITO QUE ISTO IMPEDE, relatado pelo fundador: "os logos estão todos
// iguais, causa confusão". Medido nos ícones versionados antes da correção,
// dois apps da família tinham o MESMO `ic_launcher.png` — md5 byte a byte
// igual. Na grade de uma TV, a 3 metros, eram o mesmo quadrado azul. E o
// `tv_banner.png` de cada um JÁ estava diferenciado ("HearQA Music" /
// "Karaoke"), o que prova que a intenção existia e só o ícone ficou para trás.
//
// `brand-identity.mjs` é copiado em cada app (mesma decisão que o resto deste
// arquivo documenta), então o risco é o simétrico: alguém copia de novo e leva
// junto a identidade do app de origem. Esta regra torna isso um build vermelho.
{
  const IDENTIDADES = {
    'hearqa-music': 'music',
    'hearqa-karaoke': 'karaoke',
  };
  const vistos = new Map();
  for (const app of APPS) {
    const file = join(repo, app, 'scripts', 'brand-identity.mjs');
    if (!existsSync(file)) continue;
    const src = readFileSync(file, 'utf8');

    // A identidade deste app tem de EXISTIR no módulo…
    const chave = IDENTIDADES[app];
    if (chave && !new RegExp(`\\b${chave}:`).test(src)) {
      problems.push(
        `${app}/scripts/brand-identity.mjs: não define a identidade ` +
          `\`${chave}\`. Um app sem cor e símbolo próprios recria os ícones ` +
          `idênticos que este guarda existe para impedir.`,
      );
    }

    // …e as três rampas de cor têm de ser DIFERENTES entre si.
    const rampas = [...src.matchAll(/^\s{2}(tv|music|karaoke): \['(#[0-9A-Fa-f]{6})'/gm)]
      .map((m) => `${m[1]}=${m[2]}`);
    for (const r of rampas) {
      const [nome, cor] = r.split('=');
      if (vistos.has(cor) && vistos.get(cor) !== nome) {
        problems.push(
          `brand-identity.mjs: ${nome} e ${vistos.get(cor)} usam a MESMA cor ` +
            `(${cor}). Numa grade de TV a cor é o primeiro sinal — dois apps ` +
            `com o mesmo matiz voltam a ser indistinguíveis de longe.`,
        );
      }
      vistos.set(cor, nome);
    }
  }
}


if (problems.length) {
  console.error('[check-shared-drift] ✗ FAILED');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`[check-shared-drift] ✓ ${APPS.length} apps agree on what must not drift`);
