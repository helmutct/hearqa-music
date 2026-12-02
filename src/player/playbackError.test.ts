/**
 * Playback error classification — the copy a user actually reads when a track
 * fails, and the flag that decides whether the player tries the next one.
 *
 * WHY THIS FILE EXISTS
 * ====================
 * `hearqa-music` shipped with ZERO tests and no runner. This is the app where
 * a silent station failure was fixed this session — the music simply stopped
 * mid-listen with no message — and nothing protected the fix afterwards.
 *
 * Two properties matter here and neither is enforced by the type system:
 *
 *   1. PLAIN ENGLISH. The project rule is no HTTP codes and no acronyms in
 *      user-facing copy: "error 150" tells a listener nothing they can act on.
 *      A future contributor pasting a raw code into a message would pass tsc.
 *   2. `recoverable` DRIVES BEHAVIOUR. It is what makes the player advance to
 *      another version rather than stopping, so getting it backwards on a
 *      removed video means retrying something that can never work.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  decodeError,
  embedBlockedError,
  fromYouTubeErrorCode,
  networkError,
  unavailableError,
  unknownError,
} from './playbackError';

const ALL = [
  unavailableError(),
  embedBlockedError(),
  networkError(),
  decodeError(),
  unknownError(),
];

test('every message is plain English — no codes, no acronyms', () => {
  for (const err of ALL) {
    assert.ok(err.message.length > 0, `${err.kind} has no message`);
    assert.doesNotMatch(
      err.message,
      /\b\d{3}\b|HTTP|error \d|code \d/i,
      `${err.kind} leaks a status code at the user: ${err.message}`,
    );
  }
});

test('every message says what happens next', () => {
  // A dead end with no next step reads as the app giving up. Each message
  // either promises another attempt or tells the user what to do.
  for (const err of ALL) {
    assert.match(
      err.message,
      /trying|try again|check your/i,
      `${err.kind} leaves the user with nowhere to go: ${err.message}`,
    );
  }
});

test('a YouTube "removed or private" video is unavailable', () => {
  // 100 = the video is gone. Not an embed restriction, not a decode fault.
  assert.equal(fromYouTubeErrorCode(100).kind, 'unavailable');
});

test('a YouTube embed block is not mistaken for a dead video', () => {
  // 101/150 mean the OWNER disabled embedding — the track exists and another
  // upload of it usually plays, so this must stay distinct from `unavailable`.
  for (const code of [101, 150]) {
    assert.equal(fromYouTubeErrorCode(code).kind, 'embed_blocked', `code ${code}`);
  }
});

test('a YouTube HTML5 player fault is a decode problem', () => {
  assert.equal(fromYouTubeErrorCode(5).kind, 'decode');
});

test('an unrecognised code degrades to unknown rather than throwing', () => {
  // The IFrame API is free to add codes. An unmapped one must still produce a
  // usable, recoverable error — never a crash inside the error handler.
  for (const code of [0, 2, 7, 999, -1]) {
    const err = fromYouTubeErrorCode(code);
    assert.equal(err.kind, 'unknown', `code ${code}`);
    assert.equal(err.recoverable, true);
  }
});

test('every classification is recoverable so the player keeps trying', () => {
  // `recoverable: false` stops the ladder dead. Nothing here warrants that:
  // even a removed video means "try another upload of this song".
  for (const err of ALL) {
    assert.equal(err.recoverable, true, `${err.kind} would halt the fallback ladder`);
  }
});
