/**
 * Always-listening belongs on an appliance, not on a laptop.
 *
 * Founder: "waken word doesn't makes sense for desktop/ web, only for apk."
 *
 * The cost of getting this wrong is concrete: ~15.8 MB of WASM+ONNX, a
 * persistent WebSocket, continuous VAD on the audio thread, and every
 * utterance in the room uploaded for transcription — on a machine that already
 * has a keyboard.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shouldOfferAmbient, shouldOfferPushToTalk, type AmbientContext } from './ambientAvailability';

const base: AmbientContext = {
  isNative: false,
  isStandalone: false,
  isCoarsePointer: false,
  hasMic: true,
};

test('the APK always offers it', () => {
  // The whole point of the feature, and the founder's steer.
  assert.equal(shouldOfferAmbient({ ...base, isNative: true }), true);
  // Even on a native device reporting a mouse (an Android box with a remote):
  // the APK is an appliance regardless of pointer.
  assert.equal(
    shouldOfferAmbient({ ...base, isNative: true, isCoarsePointer: false }),
    true,
  );
});

test('a desktop browser tab never does', () => {
  // This is the case that was costing money and uploading room audio.
  assert.equal(shouldOfferAmbient(base), false);
  // Not even installed — a desktop PWA is still a keyboard away.
  assert.equal(shouldOfferAmbient({ ...base, isStandalone: true }), false);
});

test('an installed PWA does NOT get the wake word', () => {
  // CHANGED DELIBERATELY, on capability rather than preference: ambient
  // listening needs a runtime RECORD_AUDIO grant that only the native shell
  // can request. A PWA gets the WebView prompt, which "can only grant what the
  // app process already holds" — the documented no-op behind a real report of
  // four silent failures in a row.
  //
  // Offering a button that lands in that dead end is worse than not offering
  // it. Push-to-talk voice search is unaffected on every platform.
  assert.equal(
    shouldOfferAmbient({ ...base, isStandalone: true, isCoarsePointer: true }),
    false,
  );
});

test('a phone browser TAB does not, however it is pointed at', () => {
  // A tab is transient. A feature that holds the microphone open does not
  // belong in something the user closes without thinking.
  assert.equal(shouldOfferAmbient({ ...base, isCoarsePointer: true }), false);
});

test('no microphone means no feature, on any platform', () => {
  // This part of the original check was always right, and must survive.
  for (const ctx of [
    { ...base, hasMic: false, isNative: true },
    { ...base, hasMic: false, isStandalone: true, isCoarsePointer: true },
  ]) {
    assert.equal(shouldOfferAmbient(ctx), false);
  }
});

/**
 * The wiring, not just the decision.
 *
 * `shouldOfferAmbient` being correct is worthless if the button does not call
 * it, and the prewarm being correct is worthless if it runs on the wrong side
 * of the gate. Source assertions, matching `playerLayout.test.ts` — this app
 * has no DOM harness.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const HOOK = read('./useAmbient.ts');
const BUTTON = read('../../ui/AmbientMicButton.tsx');

test('the hook decides with the predicate, not a raw getUserMedia check', () => {
  // Matches the CALL, not one particular argument syntax. The first version
  // required a literal `shouldOfferAmbient({`, which broke when the inputs
  // moved into a named helper so the decision could be logged on-device —
  // a refactor that preserved the invariant exactly. Pinning syntax rather
  // than behaviour turned a green refactor red, and the resulting failure
  // silently halted `build:web`, so the APK shipped stale assets.
  assert.ok(
    /shouldOfferAmbient\(/.test(HOOK),
    'useAmbient must use the predicate, or the gate is decorative',
  );
  assert.ok(
    !/supported: typeof window !== 'undefined' && Boolean\(navigator/.test(HOOK),
    'the old browser-API-only check must be gone, not merely bypassed',
  );
});

test('NOTHING HEAVY IS FETCHED BEFORE THE GATE — or at all', () => {
  // Two tests here used to pin a ~15.8 MB Silero prewarm to the right side of
  // the `supported` gate, because pulling it on every desktop page load was
  // strictly worse than the freeze it was fixing. The model is gone —
  // endpointing is arithmetic on the audio level now — so the correct
  // assertion inverted: there must be no prewarm to place at all.
  assert.ok(BUTTON.includes('if (!supported) return null;'), 'the gate must remain');
  // Matches a CALL, not the word. The file explains in a comment why the
  // prewarm was removed, and that explanation is worth keeping — a test that
  // forbids the word would force the reasoning to be deleted with the code.
  assert.ok(
    !/\bprewarm\w*\s*\(/i.test(BUTTON),
    'a prewarm call reappearing means something heavy is being fetched again',
  );
});

// ─────────────────────────────── falar por TOQUE é outra pergunta

/**
 * ⚠️ AS DUAS PERGUNTAS ESTAVAM COLAPSADAS NUMA SÓ, e o fundador achou abrindo
 * o app no Mac dele: *"nao vejo o botao de ativar voz no meu mac pra chamar
 * pra pedir por microfone"*.
 *
 * `useAmbient` calculava `supported` com `shouldOfferAmbient`, e
 * `AmbientMicButton` faz `if (!supported) return null` — então a decisão sobre
 * ESCUTA CONTÍNUA apagava o botão de TOQUE junto. E o docstring deste arquivo
 * já prometia o contrário por escrito: *"push-to-talk voice SEARCH is
 * unaffected and stays everywhere"*.
 */

const noMac = {
  isNative: false,
  isStandalone: false,
  isCoarsePointer: false,
  hasMic: true,
};

test('NUM LAPTOP: o toque é oferecido, a escuta contínua não', () => {
  assert.equal(shouldOfferPushToTalk(noMac), true,
    'o botão de microfone sumiu de um aparelho que TEM microfone');
  assert.equal(shouldOfferAmbient(noMac), false,
    'a escuta contínua voltou ao laptop — ela mantém um WebSocket aberto e '
    + 'envia toda fala da sala para transcrever');
});

test('sem microfone, nenhuma das duas', () => {
  const semMic = { ...noMac, hasMic: false };
  assert.equal(shouldOfferPushToTalk(semMic), false);
  assert.equal(shouldOfferAmbient(semMic), false);
});

test('no APK as duas valem — ele é o aparelho de bancada', () => {
  const apk = { ...noMac, isNative: true };
  assert.equal(shouldOfferPushToTalk(apk), true);
  assert.equal(shouldOfferAmbient(apk), true);
});

test('o toque NÃO depende de ser toque-na-tela nem de estar instalado', () => {
  // A razão: ele abre o microfone UMA vez, quando a pessoa pediu. Um mouse e
  // um teclado ao lado não tornam isso caro — o que é caro é ficar escutando.
  for (const variacao of [
    { ...noMac, isCoarsePointer: true },
    { ...noMac, isStandalone: true },
    { ...noMac, isCoarsePointer: true, isStandalone: true },
  ]) {
    assert.equal(shouldOfferPushToTalk(variacao), true);
  }
});
