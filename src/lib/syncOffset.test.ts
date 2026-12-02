/**
 * The music app must apply the learned lyric offset in the SAME direction the
 * karaoke stage does.
 *
 * WHY THE SIGN GETS ITS OWN TEST
 * ==============================
 * A sign error is worse than doing nothing: it moves the words the wrong way
 * and DOUBLES the drift. It is invisible in review — both directions "apply the
 * offset" and typecheck identically — and it would only ever be caught by
 * someone singing along to a song that already had a stored correction.
 *
 * This is a second copy of the website's module by the deliberate choice
 * documented in `check-shared-drift.mjs` (three independent npm packages, no
 * workspace). The copies are allowed; a drifting SIGN is not, which is what
 * these assertions pin.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampOffset, correctedPosition } from './syncOffset';

test('a late-starting upload pushes the words later, not earlier', () => {
  // The store's own example: the audio starts 4.5s LATER than the cues claim.
  // So 10s into playback the song is really at 5.5s, and a line due at 6.0s
  // must NOT have fired yet.
  const corrected = correctedPosition(10, 4.5);
  assert.equal(corrected, 5.5);
  assert.ok(corrected < 6.0, 'a 6.0s cue must not fire yet on a late upload');
});

test('an early upload pulls the words earlier', () => {
  assert.equal(correctedPosition(10, -3), 13);
});

test('no learned offset leaves timing exactly as it was', () => {
  // The common case today: any drift here regresses every song with no stored
  // correction, which is nearly all of them.
  assert.equal(correctedPosition(42.5, 0), 42.5);
});

test('a nonsense offset is clamped, matching the server', () => {
  assert.equal(clampOffset(120), 30);
  assert.equal(clampOffset(-120), -30);
  assert.equal(correctedPosition(10, 120), -20);
});

test('a broken offset value never corrupts the position', () => {
  // Degrades to "no correction" rather than to the clamp: an infinite offset is
  // a broken value, not a 30-second one.
  assert.equal(correctedPosition(10, NaN), 10);
  assert.equal(correctedPosition(10, Infinity), 10);
});
