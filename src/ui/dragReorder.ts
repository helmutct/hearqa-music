/**
 * Which row a drag is currently over — the only arithmetic in drag-to-reorder.
 *
 * WHY THIS IS A SEPARATE, PURE MODULE
 * ===================================
 * This app's tests are `node --test` with NO DOM harness (see package.json:
 * `tsx --test "src/**\/*.test.ts"`), so anything that needs rendering cannot be
 * tested at all. `queueEdits.ts` is split the same way for the same reason: the
 * decision is pure and tested, the binding is a thin uninteresting shim.
 *
 * WHY UNIFORM ROW HEIGHT IS SOUND HERE
 * ====================================
 * Every queue row is the same fixed height — `flex items-center gap-2 p-2` with
 * a single-line title and subtitle — so the target index is just the pointer's
 * offset divided by that height. This would be wrong for a list with variable
 * rows, and that is a real constraint on the component, not an assumption
 * hidden in the maths.
 */

/**
 * The row index a pointer at `pointerY` is over.
 *
 * `topY` is the list's top edge and `rowHeight` one row, both in the same
 * coordinate space (viewport, via `getBoundingClientRect`). The result is
 * clamped to the list: dragging past the last row targets the last row rather
 * than returning an index that does not exist.
 */
export function rowAtPoint(
  pointerY: number,
  topY: number,
  rowHeight: number,
  rowCount: number,
): number {
  if (rowCount <= 0 || rowHeight <= 0) return 0;
  const raw = Math.floor((pointerY - topY) / rowHeight);
  if (raw < 0) return 0;
  if (raw >= rowCount) return rowCount - 1;
  return raw;
}

/**
 * Has the pointer moved far enough to be a DRAG rather than a tap?
 *
 * Without this every tap on the handle is a zero-distance reorder, and — worse
 * on touch — a finger that moves three pixels while pressing would commit a
 * move the user never intended.
 *
 * 8px matches the deadzone `hearqa-tv`'s guide grid already uses to separate a
 * pan from a tap; one number for "this is a gesture" across the monorepo.
 */
export const DRAG_THRESHOLD_PX = 8;

export function isDrag(startY: number, currentY: number): boolean {
  return Math.abs(currentY - startY) >= DRAG_THRESHOLD_PX;
}

/**
 * Where each row sits while a drag is in flight.
 *
 * Returns the number of ROWS each index should be visually shifted, so the list
 * opens a gap under the dragged row instead of only highlighting a target. Rows
 * between the origin and the target slide one place toward the origin; the
 * dragged row follows the finger and is handled by the caller.
 *
 * Pure, and the reason it is worth having: "the gap is in the wrong place" is
 * the classic drag-reorder bug, it is entirely arithmetic, and it is invisible
 * in review because both directions look plausible.
 */
export function shiftFor(index: number, from: number, to: number): number {
  if (from === to) return 0;
  // Dragging DOWN: rows between the origin and the target move UP one.
  //
  // The dragged row needs no special case — `index > from` already excludes it
  // here, and `index < from` does below. An explicit `index === from` guard was
  // written first and then deleted: exhaustive comparison over the whole input
  // space found ZERO cases where it changed the answer, so no test could ever
  // have caught its removal, and an unfalsifiable guard is worse than none.
  if (from < to) return index > from && index <= to ? -1 : 0;
  // Dragging UP: rows between the target and the origin move DOWN one.
  return index >= to && index < from ? 1 : 0;
}
