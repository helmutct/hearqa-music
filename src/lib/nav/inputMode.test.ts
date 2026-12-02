/**
 * The app must know whether it is being driven by a remote or a keyboard.
 *
 * WHY THIS DECIDES EVERYTHING ELSE
 * ================================
 * The same bundle runs on a desktop, a phone, a counter-top tablet and a
 * television. Tab is the primary mechanism in a browser; on a TV it does not
 * exist at all. Those need DIFFERENT focus models — roving tabindex vs spatial
 * navigation — and running both at once means two systems fighting over the
 * same elements. This module picks one.
 *
 * THE TRAP THESE TESTS EXIST FOR
 * ==============================
 * A D-pad remote reports `pointer: none`, NOT `coarse`. A touch check written
 * as `(pointer: coarse)` reads a television as a desktop — so the spatial path
 * would never start on the one device that reported the bug.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inputModeFor, usesSpatialNavigation, type InputMode } from './inputMode';

const DESKTOP = { isTvLike: false };
const TV = { isTvLike: true };

test('arrow keys on a TV are a remote, on a desktop a keyboard', () => {
  // THE WHOLE POINT: identical events, different meaning. CSS cannot see this
  // difference at all, which is why `:focus-visible` alone is not enough.
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']) {
    assert.equal(inputModeFor({ pointerType: null, key, ...TV }, 'mouse'), 'remote', key);
    assert.equal(inputModeFor({ pointerType: null, key, ...DESKTOP }, 'mouse'), 'keyboard', key);
  }
});

test('a mouse click is a mouse, a tap is touch', () => {
  assert.equal(inputModeFor({ pointerType: 'mouse', key: null, ...DESKTOP }, 'keyboard'), 'mouse');
  assert.equal(inputModeFor({ pointerType: 'touch', key: null, ...DESKTOP }, 'mouse'), 'touch');
});

test('a stylus counts as touch, not as a mouse', () => {
  // A pen is direct manipulation with no hover. Classing it as a mouse would
  // enable hover-to-focus for a device that cannot hover.
  assert.equal(inputModeFor({ pointerType: 'pen', key: null, ...DESKTOP }, 'mouse'), 'touch');
});

test('a real keyboard on a TV is still a keyboard', () => {
  // Tab and letters cannot come from a D-pad, so a TV seeing them has a paired
  // keyboard — and must not be forced into the remote model.
  for (const key of ['Tab', 'k', '/', 'Escape']) {
    assert.equal(inputModeFor({ pointerType: null, key, ...TV }, 'remote'), 'keyboard', key);
  }
});

test('an event carrying no signal keeps the previous mode', () => {
  // Modality is sticky: it changes only on evidence, never on noise.
  const modes: InputMode[] = ['mouse', 'touch', 'keyboard', 'remote'];
  for (const previous of modes) {
    assert.equal(
      inputModeFor({ pointerType: null, key: null, ...DESKTOP }, previous),
      previous,
    );
  }
});

test('only the remote mode turns on spatial navigation', () => {
  // If this ever returns true for a browser mode, the tab order and the
  // spatial engine both run and each fights the other.
  assert.equal(usesSpatialNavigation('remote'), true);
  for (const mode of ['mouse', 'touch', 'keyboard'] as InputMode[]) {
    assert.equal(usesSpatialNavigation(mode), false, mode);
  }
});

test('switching input mid-session is honoured', () => {
  // A Bluetooth mouse paired to an Android TV, or a user who reaches for the
  // trackpad after typing. Whichever was used LAST wins.
  let mode: InputMode = 'remote';
  mode = inputModeFor({ pointerType: 'mouse', key: null, ...TV }, mode);
  assert.equal(mode, 'mouse');
  mode = inputModeFor({ pointerType: null, key: 'ArrowDown', ...TV }, mode);
  assert.equal(mode, 'remote');
});

/**
 * The seed must WRITE, not just set a variable.
 *
 * MEASURED LIVE: `data-input` was absent on load and only appeared after the
 * first keypress, because `set()` early-returns when the new mode equals the
 * current one and the seed equals the default. On a television — which starts
 * in `remote` and may never change — the attribute would never appear at all,
 * so any CSS keyed on `[data-input="remote"]` could never match.
 */
test('installing the tracker publishes the mode immediately', async () => {
  const g = globalThis as unknown as { window?: unknown; document?: unknown };
  const root = { dataset: {} as Record<string, string> };
  g.document ??= { documentElement: root };
  g.window ??= {
    addEventListener: () => {},
    matchMedia: () => ({ matches: false }),
  };

  const { installInputModeTracking, getInputMode } = await import('./inputMode');
  installInputModeTracking();

  assert.ok(
    (globalThis as unknown as { document: { documentElement: { dataset: Record<string, string> } } })
      .document.documentElement.dataset.input,
    'the mode must be published on install, not only on the first change',
  );
  assert.ok(getInputMode());
});
