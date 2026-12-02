/**
 * The music must get out of the way when the OS says so.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * ExoPlayer gets audio focus for free (`handleAudioFocus = true`): it ducks for
 * navigation prompts, pauses for calls, and stops when headphones are pulled.
 * The YouTube-in-WebView path — which is what 10 of 10 measured production
 * queries actually play through — had NONE of it.
 *
 * So on the APK today: a phone call talks over the music, and unplugging
 * headphones blasts the track out of the phone speaker in a quiet room.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { focusAction, nextFocusState, type FocusState } from './audioFocus';

const IDLE: FocusState = { pausedByTransientLoss: false };
const ARMED: FocusState = { pausedByTransientLoss: true };

test('a phone call pauses, and is resumable', () => {
  assert.deepEqual(focusAction('lossTransient', IDLE), { kind: 'pause', resumable: true });
});

test('another music app taking over is a permanent stop', () => {
  // Not resumable: the user switched to Spotify, they are not coming back to
  // us on their own, and starting again later would be a jump-scare.
  assert.deepEqual(focusAction('loss', IDLE), { kind: 'pause', resumable: false });
});

test('unplugging headphones pauses and never auto-resumes', () => {
  // The OS does NOT take audio focus when headphones are pulled, which is why
  // this needs its own signal. Without it the track keeps playing on the phone
  // speaker — the most embarrassing thing a music app can do.
  assert.deepEqual(focusAction('becomingNoisy', IDLE), { kind: 'pause', resumable: false });
  assert.equal(nextFocusState('becomingNoisy', ARMED, true).pausedByTransientLoss, false);
});

test('a navigation prompt ducks rather than stopping', () => {
  assert.deepEqual(focusAction('duck', IDLE), { kind: 'duck' });
});

test('focus returning after a call resumes the music', () => {
  assert.deepEqual(focusAction('gain', ARMED), { kind: 'restore', resume: true });
});

test('focus returning does NOT resume music the user had paused', () => {
  // The subtle half. A call arriving while already paused must not start music
  // when it ends — resuming unconditionally is worse than never resuming.
  assert.deepEqual(focusAction('gain', IDLE), { kind: 'restore', resume: false });
});

test('a transient loss only arms a resume if something was playing', () => {
  assert.equal(nextFocusState('lossTransient', IDLE, true).pausedByTransientLoss, true);
  assert.equal(nextFocusState('lossTransient', IDLE, false).pausedByTransientLoss, false);
});

test('ducking during a call does not erase the pending resume', () => {
  // A duck can arrive between the transient loss and the gain. Treating it as
  // a state change would silently drop the resume and leave the user in
  // silence after the call ends.
  assert.equal(nextFocusState('duck', ARMED, false).pausedByTransientLoss, true);
});

test('a permanent loss clears any pending resume', () => {
  assert.equal(nextFocusState('loss', ARMED, true).pausedByTransientLoss, false);
});

test('gain clears the flag so a later gain cannot resume twice', () => {
  assert.equal(nextFocusState('gain', ARMED, false).pausedByTransientLoss, false);
});
