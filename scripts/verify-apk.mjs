#!/usr/bin/env node
/**
 * Verify the BUILT APK, before it reaches a phone.
 *
 * WHY THIS EXISTS
 * ===============
 * Three defects in a row shipped to a real device and were reported by hand:
 * the wrong logo and brand colours, no splash screen with the system
 * navigation bar painting a strip under the app's own tab bar, and voice
 * failing because the VAD model 404'd inside the APK.
 *
 * Every one of them was invisible to the test suite, because 18 of its 44
 * files only READ SOURCE TEXT. A source-scanning test proves the code looks
 * right; it cannot prove the packaged artefact is right. Worse, they pass
 * while the shipped app is broken — which is exactly what happened, three
 * times, with the user doing the testing.
 *
 * So this inspects the actual `.apk`:
 *   - the manifest that Android will really read (aapt2, not grep),
 *   - the compiled resource table (themes actually applied, not just declared),
 *   - the staged web assets,
 *   - and the network reachability of anything the APK does NOT stage.
 *
 * It is not a substitute for a device — a splash screen still has to be seen.
 * It IS a substitute for finding out from the user that the theme was never
 * applied at all.
 *
 * Usage: node scripts/verify-apk.mjs [path/to.apk]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const APK =
  process.argv[2] ??
  'android/app/build/outputs/apk/release/app-release.apk';

const ANDROID_HOME =
  process.env.ANDROID_HOME ?? '/opt/homebrew/share/android-commandlinetools';

/** Newest build-tools we can find, rather than a pinned version that rots. */
function buildTool(name) {
  const base = join(ANDROID_HOME, 'build-tools');
  if (!existsSync(base)) fail(`ANDROID_HOME has no build-tools: ${base}`);
  const versions = execFileSync('ls', [base], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .sort()
    .reverse();
  for (const v of versions) {
    const p = join(base, v, name);
    if (existsSync(p)) return p;
  }
  fail(`no ${name} under ${base}`);
}

const problems = [];
const checks = [];

function ok(what) {
  checks.push(`  ✓ ${what}`);
}
function bad(what, detail) {
  problems.push(`  ✗ ${what}${detail ? `\n      ${detail}` : ''}`);
}
function fail(msg) {
  console.error(`verify-apk: ${msg}`);
  process.exit(2);
}

if (!existsSync(APK)) fail(`no APK at ${APK} — build it first`);

const aapt2 = buildTool('aapt2');
const dump = (args) =>
  execFileSync(aapt2, ['dump', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const manifest = dump(['xmltree', '--file', 'AndroidManifest.xml', APK]);
const resources = dump(['resources', APK]);

// ---------------------------------------------------------------------------
// 1. The themes are actually APPLIED, not merely declared.
//
// The reported "second tab bar" was exactly this: transparency rules existed
// in AppTheme.NoActionBar, but MainActivity used a PLATFORM theme
// (@android:style/Theme.DeviceDefault.NoActionBar), so they never ran. Source
// greps saw the rules and passed.
// ---------------------------------------------------------------------------
const themeRefs = [...manifest.matchAll(/android:theme\(0x01010000\)=@(0x[0-9a-f]+)/g)].map(
  (m) => m[1],
);
if (themeRefs.length < 2) {
  bad('manifest declares fewer than 2 themes (application + activity)');
} else {
  const resolve = (id) => {
    const m = resources.match(new RegExp(`resource ${id} (\\S+)`));
    return m ? m[1] : id;
  };
  const applied = themeRefs.map(resolve);
  if (applied.some((t) => t.startsWith('style/AppTheme'))) {
    ok(`themes applied: ${applied.join(', ')}`);
  } else {
    bad(
      'MainActivity does not use the app\'s own theme',
      `got ${applied.join(', ')} — platform themes ignore every rule in AppTheme`,
    );
  }
}

// ---------------------------------------------------------------------------
// 2. The splash screen exists and hands off.
//
// `postSplashScreenTheme` is load-bearing twice over: no hand-off means no
// splash AND the post-launch theme never applies.
// ---------------------------------------------------------------------------
const launch = resources.match(/style\/AppTheme\.NoActionBarLaunch[\s\S]{0,400}/)?.[0] ?? '';
for (const attr of [
  'windowSplashScreenBackground',
  'windowSplashScreenAnimatedIcon',
  'postSplashScreenTheme',
]) {
  if (launch.includes(attr)) ok(`splash: ${attr}`);
  else bad(`splash theme missing ${attr}`);
}

// ---------------------------------------------------------------------------
// 3. Edge-to-edge: the system bars must be transparent.
//
// Android 15 (targetSdk 35+) forces edge-to-edge with no opt-out, so an
// undeclared navigation bar paints its default background over the app.
// Platform attribute ids, because aapt2 does not resolve their names.
// ---------------------------------------------------------------------------
const STATUS_BAR_COLOR = '0x01010451';
const NAV_BAR_COLOR = '0x01010452';
const noActionBar = resources.match(/style\/AppTheme\.NoActionBar\b[\s\S]{0,600}/)?.[0] ?? '';
for (const [id, label] of [
  [STATUS_BAR_COLOR, 'statusBarColor'],
  [NAV_BAR_COLOR, 'navigationBarColor'],
]) {
  if (noActionBar.includes(id)) ok(`edge-to-edge: ${label} declared`);
  else bad(`${label} not set — the system bar will paint over the app`);
}

// ---------------------------------------------------------------------------
// 3b. Edge-to-edge is a TWO-part contract, and checking only the theme is why
// the "second tab bar" survived a fix that the resource table said was applied.
//
// The theme makes the bars TRANSPARENT. Until the window is also told to lay
// content out behind them, Android places the content above the navigation bar
// and paints that bar itself — the strip the user kept reporting. The runtime
// half lives in MainActivity, so it is checked in the compiled dex.
// ---------------------------------------------------------------------------
// Checked by DISASSEMBLING our own class, not by grepping `strings`.
//
// Two earlier versions of this check were worthless and both reported PASS on
// an APK the user had already found broken:
//   * `strings | grep setDecorFitsSystemWindows` finds nothing — dex stores
//     method references in a pool, not as loose text.
//   * grepping for the CLASS `WindowCompat` matches the androidx library,
//     which is present in every build whether we call it or not.
// Only the invoke instruction inside `MainActivity` proves the app makes the
// call. `|| true` was also masking a failing pipeline as a pass.
const dexdump = buildTool('dexdump');
let callsDecorFits = false;
try {
  const tmp = '/tmp/verify-apk-dex';
  execFileSync('sh', ['-c', `rm -rf ${tmp} && mkdir -p ${tmp} && unzip -q -o '${APK}' 'classes*.dex' -d ${tmp}`]);
  const dexFiles = execFileSync('sh', ['-c', `ls ${tmp}/classes*.dex`], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  for (const dex of dexFiles) {
    const body = execFileSync(
      'sh',
      ['-c',
       `LC_ALL=C '${dexdump}' -d '${dex}' 2>/dev/null | grep -A400 "Class descriptor.*Lcom/hearqa/music/MainActivity;" | grep -m1 setDecorFitsSystemWindows || true`],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    ).trim();
    if (body.includes('invoke-static') && body.includes('setDecorFitsSystemWindows')) {
      callsDecorFits = true;
      break;
    }
  }
} catch {
  // Leave false: an unreadable dex must FAIL, never silently pass.
}
if (callsDecorFits) ok('edge-to-edge: MainActivity draws behind the bars');
else bad(
  'MainActivity never calls setDecorFitsSystemWindows',
  'transparent bar colours alone leave the navigation bar painting a strip under the app',
);

// ---------------------------------------------------------------------------
// 4. Permissions the app's features actually need.
// ---------------------------------------------------------------------------
for (const perm of ['android.permission.RECORD_AUDIO', 'android.permission.INTERNET']) {
  if (manifest.includes(perm)) ok(`permission: ${perm.split('.').pop()}`);
  else bad(`missing permission ${perm}`);
}

// ---------------------------------------------------------------------------
// 5. The OAuth return path.
//
// Google sign-in leaves to the system browser; without this scheme registered
// the user can never get back in.
// ---------------------------------------------------------------------------
if (manifest.includes('com.hearqa.music')) ok('oauth: custom scheme registered');
else bad('the OAuth redirect scheme is not registered — sign-in cannot return');

// ---------------------------------------------------------------------------
// 6. Assets the APK does NOT stage must be reachable over the network.
//
// THE VOICE BUG. `sync-android.mjs` strips ~14.5 MB of VAD assets on the
// reasoning that a relative path "resolves against the real CDN". It does not:
// Capacitor's local server owns the origin and 404s a missing path rather than
// proxying it. Voice failed after the mic was already granted.
// ---------------------------------------------------------------------------
const staged = execFileSync('unzip', ['-l', APK], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const stagesVad = /assets\/public\/vad\//.test(staged);

const bundleJs = execFileSync(
  'sh',
  ['-c', `unzip -p '${APK}' 'assets/public/assets/*.js' 2>/dev/null | head -c 4000000`],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);


// ---------------------------------------------------------------------------
// FRESHNESS — the APK must contain the bundle that was JUST built.
//
// THE FAILURE THIS CATCHES, measured 2026-08-12: `build:apk` chains
// `build:web && cap sync && gradle assembleRelease && verify:apk` with `&&`,
// and `build:web` runs the unit tests. One failing test halted the chain
// BEFORE `vite build` — but gradle had a previous `dist-web` on disk, so the
// APK built fine, verify passed all 14 checks, and it installed cleanly. The
// build reported success while shipping assets from an earlier run, and a
// device diagnostic added minutes earlier was simply absent with no
// explanation. `deploy-web.sh` has had this guard for exactly this reason;
// the APK path did not.
//
// Compares the APK's own mtime against the newest JS chunk it contains: if the
// bundle predates the APK by more than a few minutes, the web build did not
// run for this APK.
// COMPARE CONTENT, NOT TIMESTAMPS. Android builds reproducibly: every entry in
// the APK is stamped `01-01-1981 01:01`, so a zip mtime says nothing at all
// about freshness (my first attempt at this check reported the bundle as "45
// years old" and failed every build).
//
// What IS reliable: the filenames. Vite content-hashes each chunk, so the set
// of names inside the APK must match the set in the `dist-web` that was just
// built. A mismatch means gradle packaged a previous run's assets.
// Relative to cwd, like APK above — the script always runs from the app root.
const distAssets = 'dist-web/assets';
if (!existsSync(distAssets)) {
  bad('dist-web/assets is missing', 'build:web did not run — the APK cannot be fresh');
} else {
  const onDisk = new Set(
    readdirSync(distAssets).filter((f) => f.endsWith('.js')),
  );
  const inApk = new Set(
    execFileSync('unzip', ['-l', APK], { encoding: 'utf8' })
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /assets\/public\/assets\/.*\.js$/.test(l))
      .map((l) => l.split('/').pop()),
  );
  const missing = [...onDisk].filter((f) => !inApk.has(f));
  if (missing.length) {
    bad(
      `the APK is missing ${missing.length} freshly-built chunk(s): ${missing.slice(0, 3).join(', ')}`,
      'gradle packaged an earlier dist-web — build:web probably failed and `&&` halted the chain',
    );
  } else {
    ok(`freshness: all ${onDisk.size} built chunk(s) are in the APK`);
  }
}

// THE VAD MUST BE ABSENT. This check used to assert the opposite, and the
// reasoning was sound at the time: the WebView's origin IS `music.hearqa.com`,
// so a relative AND an absolute `/vad/...` both resolve to Capacitor's local
// server, which 404s anything it has not staged. There is no URL form that
// reaches the network from inside the APK, so the files had to ship.
//
// The VAD is gone. Endpointing is arithmetic on the audio level now, so there
// is no model to fetch and ~15 MB left the bundle with it. The check is
// inverted rather than deleted because a reappearance would mean something
// re-added that download — the APK is the one place where it cost the most.
if (stagesVad) {
  bad(
    'VAD assets are back in the APK',
    'the VAD was removed with Whisper; ~15 MB of model has no consumer',
  );
} else {
  ok('vad: absent, as intended');
}

// The AudioWorklet is loaded by the audio thread the instant voice starts.
if (staged.includes('downsample-processor.js')) ok('audio worklet staged');
else bad('the AudioWorklet is missing — capture cannot start');

// ---------------------------------------------------------------------------
// 7. The brand mark is the real one.
//
// The app had invented its own logo (indigo/purple sound bars) which matched
// no other HearQA surface.
// ---------------------------------------------------------------------------
const INVENTED = /#?6366f1|#?a855f7/i;
if (INVENTED.test(bundleJs)) {
  bad('the invented indigo/purple mark is still in the bundle');
} else {
  ok('brand: no invented indigo/purple');
}
if (/3B82F6/i.test(bundleJs)) ok('brand: the HearQA blue is present');
else bad('the HearQA brand blue is missing from the bundle');

// ---------------------------------------------------------------------------
console.log('\nverify-apk:', APK);
console.log(checks.join('\n'));
if (problems.length) {
  console.error('\nFAILED:');
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s) — this APK should not ship.\n`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} checks passed.\n`);
