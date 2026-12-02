/**
 * A row of buttons must be ONE tab stop, not four.
 *
 * MEASURED BEFORE THIS: 61 tab stops on the home screen, because `TrackRow`
 * renders play + like + play-next + add-to-queue and a list is fifteen rows.
 * Reaching the second rail took ~20 presses, and on the TV the D-pad walked
 * the same DOM order — which is why DOWN from a card landed in the sidebar
 * instead of the next row.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampActive, rovingMove, tabIndexFor } from './roving';

test('right and left move within the row', () => {
  assert.deepEqual(rovingMove('ArrowRight', 0, 4), { index: 1, handled: true });
  assert.deepEqual(rovingMove('ArrowLeft', 2, 4), { index: 1, handled: true });
});

test('the ends do NOT wrap — the key falls through', () => {
  // Wrapping is the classic "trapped in the widget" complaint: at the last
  // control, Right must reach whatever is beyond the row (the next row, or the
  // spatial layer on a TV) rather than jumping back to the start.
  assert.deepEqual(rovingMove('ArrowRight', 3, 4), { index: 3, handled: false });
  assert.deepEqual(rovingMove('ArrowLeft', 0, 4), { index: 0, handled: false });
});

test('up and down are never consumed', () => {
  // They move between ROWS. Consuming them here turns a vertical list into a
  // keyboard trap — and on a remote it would make the list unnavigable.
  for (const key of ['ArrowUp', 'ArrowDown']) {
    assert.equal(rovingMove(key, 1, 4).handled, false, key);
  }
});

test('Home and End reach the ends directly', () => {
  // Required by APG for composites, and the cheapest way back to the play
  // button from the far end of a row.
  assert.deepEqual(rovingMove('Home', 3, 4), { index: 0, handled: true });
  assert.deepEqual(rovingMove('End', 0, 4), { index: 3, handled: true });
});

test('exactly one child is tabbable', () => {
  // This IS the tab-stop reduction: three of four carry -1, so Tab enters the
  // row once and leaves.
  const count = 4;
  const active = 2;
  const tabbable = Array.from({ length: count }, (_, i) => tabIndexFor(i, active)).filter(
    (t) => t === 0,
  );
  assert.equal(tabbable.length, 1);
  assert.equal(tabIndexFor(2, 2), 0);
  assert.equal(tabIndexFor(0, 2), -1);
});

test('a shrinking row never loses its tab stop', () => {
  // The action buttons are conditional (`onToggleLike && …`), so the count
  // changes with the screen. An index left past the end means NO child is
  // tabbable and the row silently disappears from the tab order.
  assert.equal(clampActive(3, 1), 0);
  assert.equal(clampActive(3, 2), 1);
  assert.equal(clampActive(0, 4), 0);
});

test('a row with no controls does not throw', () => {
  assert.equal(clampActive(2, 0), 0);
  assert.equal(rovingMove('ArrowRight', 0, 0).handled, false);
});

test('an unknown key is left alone', () => {
  // Letters must reach the shortcut layer and type-ahead, not be swallowed.
  for (const key of ['k', ' ', 'Enter', 'Escape', 'Tab']) {
    assert.equal(rovingMove(key, 1, 4).handled, false, key);
  }
});

/**
 * The hook must find its items through the CONTAINER, not per-item refs.
 *
 * MEASURED LIVE: the first implementation collected a ref from every item via
 * `itemProps`. That works when the caller writes the component, and silently
 * fails when the items arrive as `children` and are cloned — `cloneElement`
 * has to reach a component that forwards the ref all the way to a DOM node,
 * and any link dropping it leaves the array empty.
 *
 * The symptom was precise and easy to misread: the active index advanced
 * 2 -> 3 correctly (state was fine, `preventDefault` fired) while focus never
 * moved, because `refs.current[3]` was null. It looked like a key-handling bug
 * and was a ref-plumbing bug.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const hookSource = readFileSync(
  fileURLToPath(new URL('./useRovingRow.ts', import.meta.url)),
  'utf8',
);

test('focus is moved via a container query, not a per-item ref array', () => {
  assert.ok(
    /containerRef/.test(hookSource),
    'the hook must expose a container ref',
  );
  assert.ok(
    /querySelectorAll/.test(hookSource),
    'items must be found by querying the container, which no ref chain can break',
  );
  // CODE, not prose. The comment explaining the old bug NAMES `refs.current[`,
  // so a bare string search fails on the explanation and would pass on a
  // reintroduction written differently. Strip comments first — the same trap
  // that made the `REASON_SEEK` assertion pass earlier this session.
  const code = hookSource.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(
    !/refs\.current\[/.test(code),
    'the per-item ref array is what silently failed through cloneElement',
  );
});

test('itemProps carries no ref for the caller to forward', () => {
  // If a ref reappears here, an item component that forgets to forward it
  // breaks arrow navigation with no error anywhere.
  assert.ok(!/ref: \(el/.test(hookSource));
});
