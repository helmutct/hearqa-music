/**
 * Drag-to-reorder, the part that can be wrong.
 *
 * THE ASK: "in the queue page the re-order works by arrows, this is not the way
 * i remember apps do re-order, the conventional is a icon on the right of each
 * element where the user can tap to drag and drop."
 *
 * Correct about the convention. The arrows STAY — they are the only reorder
 * path a keyboard or a D-pad can use, and the APK ships to devices that have
 * one — so the handle is additive, not a replacement.
 *
 * Everything here is index arithmetic because that is where drag reorder goes
 * wrong: an off-by-one in the gap, or a tap read as a zero-distance move. The
 * DOM binding on top is a thin shim, which is deliberate — `node --test` has no
 * DOM, so logic that lives in the component cannot be tested at all.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DRAG_THRESHOLD_PX, isDrag, rowAtPoint, shiftFor } from './dragReorder';
import { moveTo, moveWithin } from '../player/queueEdits';

test('the row under the pointer is the one the maths picks', () => {
  // 44px rows starting at y=100 — the app's own 44px target size.
  assert.equal(rowAtPoint(100, 100, 44, 5), 0);
  assert.equal(rowAtPoint(143, 100, 44, 5), 0, 'still inside row 0');
  assert.equal(rowAtPoint(144, 100, 44, 5), 1, 'one pixel into row 1');
  assert.equal(rowAtPoint(276, 100, 44, 5), 4);
});

test('dragging past either end targets the end, not a row that does not exist', () => {
  assert.equal(rowAtPoint(-500, 100, 44, 5), 0, 'above the list');
  assert.equal(rowAtPoint(9999, 100, 44, 5), 4, 'below the last row');
});

test('a degenerate list cannot produce a negative or NaN index', () => {
  assert.equal(rowAtPoint(120, 100, 44, 0), 0, 'empty list');
  assert.equal(rowAtPoint(120, 100, 0, 5), 0, 'unmeasured rows');
});

test('a tap is not a drag', () => {
  // Without this, every press on the handle commits a zero-distance reorder,
  // and a finger that shifts a few pixels moves a song the user never touched.
  assert.equal(isDrag(200, 200), false);
  assert.equal(isDrag(200, 200 + DRAG_THRESHOLD_PX - 1), false);
  assert.equal(isDrag(200, 200 + DRAG_THRESHOLD_PX), true);
  assert.equal(isDrag(200, 200 - DRAG_THRESHOLD_PX), true, 'upward too');
});

test('the gap opens where the row will land, in both directions', () => {
  // Dragging row 1 down to row 3: rows 2 and 3 slide up, nothing else moves.
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => shiftFor(i, 1, 3)), [0, 0, -1, -1, 0]);
  // Dragging row 3 up to row 1: rows 1 and 2 slide down.
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => shiftFor(i, 3, 1)), [0, 1, 1, 0, 0]);
});

test('a drag that goes nowhere shifts nothing', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => shiftFor(i, 2, 2)), [0, 0, 0, 0, 0]);
});

test('the dragged row is never shifted by the gap maths', () => {
  // It follows the pointer; shifting it too would double its movement.
  //
  // `to === from` is excluded deliberately: that case returns 0 through the
  // "nothing moved" branch, so including it let the guard pass with the
  // `index === from` check deleted — verified by mutation.
  for (const to of [0, 1, 3, 4]) assert.equal(shiftFor(2, 2, to), 0, `to ${to}`);
});

test('moveTo speaks the same two coordinate spaces as moveWithin', () => {
  // Visible-row space in, absolute queue space out. A drag from visible row 0
  // to visible row 3, with the playing track at queue index 2, is queue 3 -> 6.
  assert.deepEqual(moveTo(5, 3, 0, 3), { from: 3, to: 6 });
  // And a one-step drag must agree exactly with the arrow that does the same.
  assert.deepEqual(moveTo(5, 3, 1, 2), moveWithin(5, 3, 1, 1));
  assert.deepEqual(moveTo(5, 3, 2, 1), moveWithin(5, 3, 2, -1));
});

test('an impossible move is null, so it cannot mutate', () => {
  assert.equal(moveTo(5, 3, -1, 2), null, 'from outside the list');
  assert.equal(moveTo(5, 3, 0, 5), null, 'to past the end');
  assert.equal(moveTo(5, 3, 2, 2), null, 'a drag that ended where it began');
  assert.equal(moveTo(0, 0, 0, 0), null, 'an empty list');
});

/**
 * THE THREE REASONS THE CODE PREVIOUSLY REFUSED TO DO THIS.
 *
 * `QueuePanel` carried an explicit anti-drag comment, and every objection in it
 * was correct. Building the handle anyway is only justified if each one is
 * ANSWERED, so each is pinned here — otherwise the next person deletes the
 * answer and rediscovers the bug.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const hook = () =>
  stripComments(readFileSync(fileURLToPath(new URL('./useDragReorder.ts', import.meta.url)), 'utf8'));
const panel = () =>
  stripComments(readFileSync(fileURLToPath(new URL('./QueuePanel.tsx', import.meta.url)), 'utf8'));

test('the drag does not collapse the player under it', () => {
  // `NowPlayingScreen` spreads `useSwipe` over the whole player and dismisses
  // on a downward swipe when the scroller is at the top — `mayDismiss(0)` is
  // TRUE for any short queue. `setPointerCapture` retargets later events but
  // does NOT stop them bubbling, so capture alone leaves this bug in place.
  const src = hook();
  assert.match(src, /setPointerCapture/, 'the pointer must be captured for the drag');
  assert.ok(
    (src.match(/stopPropagation/g) ?? []).length >= 2,
    'pointerdown AND the terminator must stop bubbling, or a drag dismisses the player',
  );
});

test('the drag wins the vertical axis from the scroller', () => {
  // The list scrolls vertically and the drag IS vertical, so without this the
  // browser claims the gesture as a scroll before any handler runs. Scoped to
  // the handle so the rest of the row still scrolls by touch.
  assert.match(hook(), /touchAction:\s*'none'/, 'the handle must opt out of touch scrolling');
});

test('a cancelled pointer ends the drag', () => {
  // The browser cancels pointers for reasons the app never sees (a system
  // gesture, an incoming call). Without this the list stays stuck mid-drag.
  assert.match(hook(), /onPointerCancel:\s*end/, 'cancel must terminate like pointerup');
});

test('the arrows survive for the inputs a drag cannot serve', () => {
  // A pointer drag emits no key event and no focus change, so on a D-pad or a
  // keyboard the handle is a DEAD control — `useSpatialFocus` and
  // `useRovingRow` are both blind to pointer events. The APK ships to devices
  // with a remote, so removing the arrows would be a straight regression.
  const src = panel();
  // The CALL, not the import — asserting on the bare name passed with the
  // call replaced by `false`, because the import line still matched.
  assert.match(
    src,
    /usesSpatialNavigation\(useInputMode\(\)\)/,
    'the row must actually ask which input is driving, not just import the helper',
  );
  assert.match(src, /moveWithin\(/, 'the arrow path must still exist');
  assert.match(src, /player\.moveUp/, 'and still be labelled for a screen reader');
});

test('the drag handle leads the row, away from the delete button', () => {
  // REPORTED: "the reorder button is on the right, close to the delete, the
  // common place to have it is the right of the title". Right on both counts —
  // the grip belongs at the LEADING edge, and a drag target sitting beside a
  // destructive one is how a mis-tap removes a track instead of moving it.
  //
  // Asserted as ORDER rather than by class name: the row is a flex container,
  // so DOM order IS visual order here, and a class assertion would pass just as
  // happily with the elements the wrong way round.
  // ⚠️ A PARTIR DA ALÇA, não do início do arquivo. A faixa TOCANDO ganhou a
  // sua própria linha (com `player.jumpTo` e sem alça, porque ela não se
  // reordena) e ela fica ACIMA da lista — então procurar `jumpTo` do começo
  // achava a linha fixada e lia a ordem errada. A regra vale dentro das linhas
  // que TÊM alça, que é onde o relato do fundador nasceu.
  //
  // `<GripVertical`, not `GripVertical` — the bare name matches the IMPORT at
  // the top of the file, which sits before everything and made this guard pass
  // with the handle moved back to the right. Verified by mutation.
  const src = panel();
  const handle = src.indexOf('<GripVertical');
  const title = src.indexOf('player.jumpTo', handle);
  const remove = src.indexOf('player.removeFromQueue', handle);
  assert.ok(handle > 0 && title > 0 && remove > 0, 'all three controls must exist');
  assert.ok(handle < title, 'the grip must come BEFORE the title, not after it');
  assert.ok(title < remove, 'remove stays last — the destructive control is furthest away');
});
