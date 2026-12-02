/**
 * Characterization tests for the mic state machine.
 *
 * `MicPhase` replaced three independent booleans that drifted out of sync
 * in real failure modes — the reproducible one being a spinner that spun
 * forever while the status text said "Tap to start mic". The predicates
 * below are what the UI branches on, so an exhaustiveness gap here brings
 * that bug straight back.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  type MicPhase,
  isSpinnerPhase,
  isCancellablePhase,
  phaseI18nKey,
} from './micPhase';

const ALL_PHASES: MicPhase[] = [
  { kind: 'idle' },
  { kind: 'requesting-permission' },
  { kind: 'loading-model' },
  { kind: 'initializing' },
  { kind: 'active' },
  { kind: 'reconnecting', attempt: 1, max: 5 },
  { kind: 'failed', reason: 'boom' },
];

test('the spinner runs during init and reconnect, and only then', () => {
  // The original bug was a spinner that outlived the state driving it.
  // These three must spin; the settled states must not.
  const spinning = ALL_PHASES.filter(isSpinnerPhase).map((p) => p.kind);
  assert.deepEqual(spinning.sort(), [
    'initializing',
    'loading-model',
    'reconnecting',
    'requesting-permission',
  ]);
});

test('terminal phases never spin', () => {
  // idle / active / failed are settled. If any of them span, the user sees
  // a spinner with no operation behind it — the exact reported symptom.
  assert.equal(isSpinnerPhase({ kind: 'idle' }), false);
  assert.equal(isSpinnerPhase({ kind: 'active' }), false);
  assert.equal(isSpinnerPhase({ kind: 'failed', reason: 'x' }), false);
});

test('cancel is offered during init but not once active', () => {
  // Once active the mic button itself stops recording, so a separate
  // Cancel would be a second control for the same action.
  assert.equal(isCancellablePhase({ kind: 'requesting-permission' }), true);
  assert.equal(isCancellablePhase({ kind: 'loading-model' }), true);
  assert.equal(isCancellablePhase({ kind: 'initializing' }), true);
  assert.equal(isCancellablePhase({ kind: 'active' }), false);
  assert.equal(isCancellablePhase({ kind: 'idle' }), false);
});

test('reconnecting spins but is not cancellable', () => {
  // Deliberate asymmetry: reconnect is automatic and bounded, so there is
  // nothing for the user to cancel, but it must still look busy.
  const p: MicPhase = { kind: 'reconnecting', attempt: 2, max: 5 };
  assert.equal(isSpinnerPhase(p), true);
  assert.equal(isCancellablePhase(p), false);
});

test('every phase has a distinct i18n key', () => {
  // A duplicated key means two different states render identical text —
  // which is how "flickering between two labels" reads to a user.
  const keys = ALL_PHASES.map(phaseI18nKey);
  assert.equal(new Set(keys).size, keys.length, `duplicate key in ${keys.join(', ')}`);
  for (const k of keys) assert.match(k, /^mic\.phase\.[a-zA-Z]+$/);
});
