'use client';

/**
 * Pointer-drag reordering for a fixed-row-height list.
 *
 * THE THIN SHIM. Every decision lives in `dragReorder.ts` (which row, is it a
 * drag, where the gap goes) because `node --test` has no DOM and logic left in
 * here cannot be tested. This binds pointer events to that arithmetic and does
 * nothing else clever.
 *
 * THREE THINGS THAT ARE NOT OPTIONAL, all of them load-bearing on this screen:
 *
 * 1. `stopPropagation` on pointerdown/up. `NowPlayingScreen` spreads
 *    `useSwipe` over the whole player and dismisses on a downward swipe when
 *    the scroller is at the top — `mayDismiss(scrollTop === 0)`, which is TRUE
 *    for any short queue. Without this, dragging a row down collapses the
 *    player mid-gesture. `setPointerCapture` retargets later events but does
 *    NOT stop them bubbling, so capture alone does not fix it.
 *
 * 2. `touch-action: none`, scoped to the handle only. The list is inside a
 *    vertical scroller and a vertical drag is the same axis, so the browser
 *    would claim the gesture as a scroll before any handler ran. Scoping it to
 *    the 44px handle keeps the rest of the row scrollable by touch.
 *
 * 3. `onPointerCancel` bound to the same terminator as `onPointerUp`. The
 *    browser cancels a pointer for reasons the app never sees (a system
 *    gesture, a call arriving); without it the list stays stuck mid-drag.
 *
 * Copies the one real pointer-drag in the monorepo — `hearqa-tv`'s player
 * scrubber — including its `dragging` ref rather than state on the hot path.
 */

import { useCallback, useRef, useState } from 'react';

import { isDrag, rowAtPoint } from './dragReorder';

interface DragState {
  from: number;
  to: number;
}

export function useDragReorder({
  rowCount,
  onCommit,
}: {
  rowCount: number;
  onCommit: (from: number, to: number) => void;
}) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const startY = useRef(0);
  const active = useRef(false);
  const [drag, setDrag] = useState<DragState | null>(null);

  const geometry = () => {
    const el = listRef.current;
    if (!el || rowCount <= 0) return null;
    const box = el.getBoundingClientRect();
    return { top: box.top, rowHeight: box.height / rowCount };
  };

  const onPointerDown = useCallback(
    (index: number) => (e: React.PointerEvent) => {
      // Left button / touch / pen only — a right-click must not start a drag.
      if (e.button !== 0) return;
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      startY.current = e.clientY;
      active.current = true;
      setDrag({ from: index, to: index });
    },
    [],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!active.current) return;
      // Below the threshold this is still a tap, so the list must not move.
      if (!isDrag(startY.current, e.clientY)) return;
      const geo = geometry();
      if (!geo) return;
      const to = rowAtPoint(e.clientY, geo.top, geo.rowHeight, rowCount);
      setDrag((d) => (d && d.to !== to ? { ...d, to } : d));
    },
    // `rowCount` is read inside `geometry` as well; both change together.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowCount],
  );

  const end = useCallback(
    (e: React.PointerEvent) => {
      if (!active.current) return;
      e.stopPropagation();
      active.current = false;
      setDrag((d) => {
        // A drag that never passed the threshold, or ended where it started,
        // commits nothing — `moveTo` returns null for the latter anyway, but
        // not calling is clearer than calling and discarding.
        if (d && d.from !== d.to) onCommit(d.from, d.to);
        return null;
      });
    },
    [onCommit],
  );

  return {
    /** Put this on the scrolling list element — drag maths measures it. */
    listRef,
    /** `null` unless a drag is in flight. */
    drag,
    /** Spread onto each row's drag HANDLE, not the row. */
    handleProps: (index: number) => ({
      onPointerDown: onPointerDown(index),
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      // See (2) above — scoped here so the row itself still scrolls.
      style: { touchAction: 'none' as const },
    }),
  };
}
