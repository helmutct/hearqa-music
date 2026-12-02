/**
 * A counter-top tablet should never sleep. A phone in a pocket should.
 *
 * Founder: "also, has batery good practices."
 *
 * The app held the screen wake lock unconditionally — playing or not, plugged
 * in or not, on every platform — and nothing anywhere was battery-aware
 * (verified: no `getBattery`, no charging check). The display is the single
 * largest drain an app can cause.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shouldHoldWakeLock } from './wakeLockPolicy';

test('a plugged-in tablet never sleeps, playing or idle', () => {
  // The documented behaviour this must NOT regress: "the gaps are exactly when
  // a person reaches for it".
  assert.equal(shouldHoldWakeLock({ charging: true, playing: false }), true);
  assert.equal(shouldHoldWakeLock({ charging: true, playing: true }), true);
});

test('a phone on battery keeps the screen only while playing', () => {
  assert.equal(shouldHoldWakeLock({ charging: false, playing: true }), true);
  assert.equal(shouldHoldWakeLock({ charging: false, playing: false }), false);
});

test('an unknown charging state keeps the appliance behaviour', () => {
  // `navigator.getBattery()` is absent on iOS and in Firefox. Treating "I
  // could not tell" as "on battery" would silently remove the documented
  // behaviour from devices that never opted out — a regression in exactly the
  // case this policy exists to protect.
  assert.equal(shouldHoldWakeLock({ charging: null, playing: false }), true);
  assert.equal(shouldHoldWakeLock({ charging: null, playing: true }), true);
});

test('only the on-battery-and-idle combination releases the lock', () => {
  // Stated as a truth table so a future edit cannot widen the release case by
  // accident — releasing while playing would blank the screen mid-song.
  const cases: Array<[boolean | null, boolean, boolean]> = [
    [true, true, true],
    [true, false, true],
    [null, true, true],
    [null, false, true],
    [false, true, true],
    [false, false, false],
  ];
  for (const [charging, playing, expected] of cases) {
    assert.equal(
      shouldHoldWakeLock({ charging, playing }),
      expected,
      `charging=${charging} playing=${playing}`,
    );
  }
});
