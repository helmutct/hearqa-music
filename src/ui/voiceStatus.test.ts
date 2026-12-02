/**
 * A voice failure must be READABLE on the device it happens on.
 *
 * THE REPORT THIS EXISTS FOR: a real phone, four attempts, zero information.
 * The only error surface was a `title` attribute — and a phone has no hover,
 * so `title` never renders. The app knew each time exactly why it had failed.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const strip = stripComments;

const BUTTON = strip(read('./AmbientMicButton.tsx'));
const STATUS = strip(read('./VoiceStatus.tsx'));
const CLIENT = strip(read('../lib/voice/AmbientClient.ts'));

test('the button no longer hides errors in a title attribute', () => {
  assert.ok(
    !/title=\{error/.test(BUTTON),
    'title is invisible on a touch device — the exact defect reported',
  );
  assert.ok(/<VoiceStatus/.test(BUTTON), 'the visible status line must be rendered');
});

test('status is announced to screen readers, errors assertively', () => {
  assert.ok(/role="status"/.test(STATUS));
  assert.ok(/aria-live="assertive"/.test(STATUS), 'an error must interrupt');
  assert.ok(/aria-live="polite"/.test(STATUS), 'ordinary phases must not');
});

test('an error outranks the phase', () => {
  // A failed session that still reads "Listening" is the lie this replaces.
  const errIdx = STATUS.indexOf('aria-live="assertive"');
  const phaseIdx = STATUS.indexOf("voice.status.listening");
  assert.ok(errIdx !== -1 && phaseIdx !== -1);
  assert.ok(errIdx < phaseIdx, 'the error branch must come first');
});

test('what was heard is echoed back', () => {
  // `state.heard` was computed and documented "for the indicator only" — and
  // no indicator existed. It is the strongest proof to a user (especially a
  // deaf one) that the words were understood, not merely that the mic was on.
  assert.ok(/heard/.test(STATUS));
  assert.ok(/heard=\{heard\}/.test(BUTTON), 'the button must pass it through');
});

test('a failed session does not look identical to an idle one', () => {
  assert.ok(
    /phase === 'failed'/.test(BUTTON),
    'failed rendered pixel-identically to idle, so nothing looked wrong',
  );
});

test('A FAILED REQUEST LEAVES THE UI TELLING THE TRUTH', () => {
  // "A dead session must look dead" — the invariant survived the rewrite even
  // though its original subject did not. It used to be about `ws.onclose`
  // reporting an error while leaving the phase on `listening`, so the button
  // stayed indigo over a socket that had closed minutes earlier.
  //
  // The socket is gone; the same trap is now in `finishUtterance`. It sets
  // phase `thinking` before the request, so a throw that did not reset it
  // would leave the button violet and "Thinking…" on screen forever, with the
  // microphone still open and nothing in flight. The `finally` is what
  // prevents that, and it must both restore the phase AND report the error.
  const idx = CLIENT.indexOf('private async finishUtterance');
  assert.notEqual(idx, -1, 'precondition: finishUtterance exists');
  const body = CLIENT.slice(idx);

  assert.ok(/onPhase\('thinking'\)/.test(body), 'precondition: it claims to be thinking');
  // Window widened deliberately: the catch now branches on HTTP status before
  // falling through to the generic report, so the distance from `catch` to the
  // last `onError` grew. The invariant is unchanged — every path out of the
  // catch must tell the user something.
  assert.ok(/catch[\s\S]{0,1600}onError\(/.test(body), 'a failure must be reported');
  // `done`, not `listening`. The invariant is unchanged — the UI must never be
  // left claiming to think — but a command is now one TURN that ends, rather
  // than a listener that re-arms. Re-arming is what kept the overlay sitting on
  // top of its own answer and the microphone looking live after the turn.
  assert.ok(
    /finally\s*\{[\s\S]{0,600}onPhase\('done'\)/.test(body),
    'the turn must reach a TERMINAL phase however the request ended — ' +
      'otherwise the button says "Thinking…" over a pipeline that stopped',
  );
});

test('THE RESTING MIC IS NOT STRUCK THROUGH', () => {
  // Seen on an SM-S711B: the control you must press to speak rendered a
  // slashed-out `MicOff` at rest — the universal symbol for muted or broken.
  //
  // It was correct under the old model, where the button armed a STANDING
  // listener and off/on was the real distinction. A tap is now the addressing,
  // so the resting state means READY, and only an unavailable microphone
  // (denied permission, device held elsewhere) earns the slash.
  const off = BUTTON.indexOf('MicOff size');
  assert.notEqual(off, -1, 'precondition: MicOff is still rendered somewhere');
  const guard = BUTTON.lastIndexOf("phase === 'failed'", off);
  assert.ok(
    guard !== -1 && off - guard < 200,
    'MicOff must be reachable ONLY from the failed branch — at rest it tells ' +
      'the user the microphone is disabled, on the one control they must press',
  );
});
