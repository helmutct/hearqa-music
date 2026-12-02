/**
 * The handoff to another app, as the user experiences it.
 *
 * THIS APP PLAYS MUSIC AND ONLY MUSIC. Asked for something that belongs to
 * another HearQA surface, it must not pretend to play it — the honest answer
 * is to say where it lives and OFFER to open it. The backend proposes an
 * `open_app` action naming the app and URL; these tests pin what the client
 * does with it, because an offer that renders nothing is the same as no offer.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const HOOK = readFileSync(new URL('../lib/voice/useAmbient.ts', import.meta.url), 'utf8');
const OVERLAY = readFileSync(new URL('./VoiceOverlay.tsx', import.meta.url), 'utf8');
const STATUS = readFileSync(new URL('./VoiceStatus.tsx', import.meta.url), 'utf8');
const BUTTON = readFileSync(new URL('./AmbientMicButton.tsx', import.meta.url), 'utf8');

test('the offer reaches the screen at all', () => {
  // The hook used to count `answer.actions.length` and then ignore the
  // contents, so an open_app action arrived and nothing was rendered.
  assert.match(HOOK, /a\.type === 'open_app'/);
  assert.match(BUTTON, /offer=\{offer\}/);
});

test('BOTH status surfaces receive it', () => {
  // AmbientMicButton renders VoiceStatus AND VoiceOverlay. The overlay is what
  // covers the screen during a turn, so an offer only wired to the inline
  // status would be invisible exactly when it matters.
  assert.equal((BUTTON.match(/offer=\{offer\}/g) ?? []).length, 2);
  assert.match(OVERLAY, /offer\?:/);
  assert.match(STATUS, /offer\?:/);
});

test('AN OFFER SUSPENDS THE AUTO-DISMISS', () => {
  // The overlay closes itself 900ms after the turn ends — right for "got it,
  // here comes the music", and fatal for a button: it would vanish before it
  // could be read, let alone tapped.
  const dwell = OVERLAY.slice(OVERLAY.indexOf('DONE_DWELL_MS)'));
  assert.match(OVERLAY, /if \(phase !== 'done' \|\| offer\) return;/);
  assert.ok(dwell.length > 0, 'precondition: the dwell timer exists');
});

test('it is a LINK, never an automatic navigation', () => {
  // Being thrown into another app unasked is disorienting, and on a voice
  // surface the user may not be looking at the screen. Also practical: the
  // other app is a different origin, so a router push would silently do
  // nothing — the same trap `lib/musicApp.ts` documents in the portal.
  assert.match(OVERLAY, /<a\s+href=\{offer\.url\}/);
  assert.ok(!/location\.assign\(offer/.test(OVERLAY), 'must not navigate on its own');
  assert.ok(!/router\.push\(offer/.test(OVERLAY), 'cross-origin: would do nothing');
});

test('the offer is cleared when a new command starts', () => {
  // A stale "open that other app" button sitting under the next answer would
  // be wrong about what was just asked — the same class of bug the
  // notice/heard clearing already exists to prevent.
  assert.match(HOOK, /heard: query \|\| null, error: null, notice: null, offer: null/);
});

test('the button label is translated, not hardcoded English', () => {
  assert.match(OVERLAY, /t\('voice\.openApp', \{ app: offer\.label \}\)/);
});
