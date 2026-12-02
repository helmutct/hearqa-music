/**
 * "Nothing queued yet." must never be shown while a station is loading.
 *
 * The founder's report: tapping a category showed an empty queue for the whole
 * fetch, which reads as a broken app. A cold station pool pays a live fan-out,
 * so this window is seconds, not milliseconds — long enough to give up on.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emptyPlayerView } from './nowPlayingState';

test('a loading station never says the queue is empty', () => {
  const v = emptyPlayerView({ hasEnvelope: false, buffering: true, stationSeed: 'Sertanejo' });
  assert.equal(v.kind, 'starting');
  assert.notEqual(v.kind, 'empty', 'the app looked broken while it was working');
});

test('the station is named while it starts', () => {
  // "Starting Sertanejo" answers "did my tap register?"; a bare spinner does not.
  const v = emptyPlayerView({ hasEnvelope: false, buffering: true, stationSeed: 'Jazz' });
  assert.deepEqual(v, { kind: 'starting', stationName: 'Jazz' });
});

test('a nameless load still shows progress, not emptiness', () => {
  // Playing a single track sets `buffering` with no station. Falling back to
  // the empty message here would reintroduce the bug for the commonest action.
  const v = emptyPlayerView({ hasEnvelope: false, buffering: true, stationSeed: null });
  assert.deepEqual(v, { kind: 'starting', stationName: null });
  const blank = emptyPlayerView({ hasEnvelope: false, buffering: true, stationSeed: '  ' });
  assert.equal(blank.kind === 'starting' && blank.stationName, null);
});

test('a genuinely empty queue still says so', () => {
  // The message is correct on a cold start, and must not be replaced by a
  // spinner that never resolves.
  assert.deepEqual(emptyPlayerView({ hasEnvelope: false, buffering: false }), { kind: 'empty' });
});

test('a playing track is neither empty nor loading', () => {
  // Buffering mid-track (a seek, a slow segment) must not blank the player.
  assert.deepEqual(
    emptyPlayerView({ hasEnvelope: true, buffering: true, stationSeed: 'Rock' }),
    { kind: 'track' },
  );
});
