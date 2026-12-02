/**
 * A track that never starts must not leave the user on a spinner forever.
 *
 * The native plugin gives up after 20s of buffering; the YouTube adapter had
 * no timeout at all — and YouTube is what nearly every track plays through, so
 * the one engine with no stall detection was the one everybody uses. The
 * error→next-candidate ladder already existed; nothing ever triggered it.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BUFFER_STALL_MS, shouldEscalate } from './bufferWatchdog';

test('a track that is not buffering never escalates', () => {
  assert.equal(shouldEscalate(null, 1_000_000), false);
});

test('a normal buffer does not escalate', () => {
  // Two seconds of buffering is a track starting, not a track failing.
  assert.equal(shouldEscalate(1_000_000, 1_002_000), false);
});

test('a stalled track escalates once past the threshold', () => {
  assert.equal(shouldEscalate(1_000_000, 1_000_000 + BUFFER_STALL_MS), true);
  assert.equal(shouldEscalate(1_000_000, 1_000_000 + BUFFER_STALL_MS + 5_000), true);
});

test('the boundary is inclusive and one tick under is not', () => {
  // Pinned because an off-by-one here means either a watchdog that fires a
  // tick early on every slow track, or one that never fires at all.
  assert.equal(shouldEscalate(0, BUFFER_STALL_MS - 1), false);
  assert.equal(shouldEscalate(0, BUFFER_STALL_MS), true);
});

test('the threshold sits ABOVE the native watchdog', () => {
  // When both are armed the native one must win: it knows why the stream
  // stalled and reports a specific cause. This is the backstop, not the
  // primary. If someone lowers this below 20s, the native error stops being
  // the one the user sees.
  assert.ok(
    BUFFER_STALL_MS > 20_000,
    'the JS backstop must not pre-empt the native plugin watchdog',
  );
});

test('a backwards clock jump does not fire instantly', () => {
  // A device syncing its time mid-track can move `now` behind the start.
  // Kept as a REGRESSION test, not as proof of a guard: `>=` is already false
  // for a negative elapsed. An explicit `elapsed < 0` check was written first
  // and measured dead — the mutation that deleted it changed no test result.
  assert.equal(shouldEscalate(1_000_000, 500_000), false);
  assert.equal(shouldEscalate(1_000_000, Number.NaN), false);
});

test('a custom threshold is honoured', () => {
  // The caller can tighten this for a test or a future engine.
  assert.equal(shouldEscalate(0, 5_000, 5_000), true);
  assert.equal(shouldEscalate(0, 4_999, 5_000), false);
});
