'use client';

/**
 * Applies the roving-tabindex decisions from `roving.ts` to a real row.
 *
 * Returns the props each control needs, so a component wires it in one line
 * per button and cannot get the `tabIndex` bookkeeping subtly wrong.
 */

import { useCallback, useRef, useState } from 'react';
import { clampActive, rovingMove, tabIndexFor } from './roving';

export function useRovingRow(count: number) {
  const [active, setActive] = useState(0);
  // THE CONTAINER, not a ref per child.
  //
  // The first version collected a ref from every item via `itemProps`. That
  // works for a component the caller writes, and silently does NOT work when
  // the items are passed as `children` and cloned — `cloneElement` has to
  // reach a component that forwards the ref all the way to a DOM node, and any
  // link in that chain dropping it leaves the array empty.
  //
  // Measured live: the active index advanced 2 -> 3 correctly while focus
  // never moved, because `refs.current[3]` was null. Querying the container
  // for its focusable descendants has no such chain to break.
  const containerRef = useRef<HTMLElement | null>(null);
  const safeActive = clampActive(active, count);

  const itemAt = (index: number): HTMLElement | null => {
    const root = containerRef.current;
    if (!root) return null;
    const items = root.querySelectorAll<HTMLElement>('a,button,[tabindex]');
    return items[index] ?? null;
  };

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const move = rovingMove(e.key, safeActive, count);
      if (!move.handled) return;
      // Only once we have decided to act — a blanket preventDefault here would
      // swallow Tab, Enter and the app's own shortcuts.
      e.preventDefault();
      e.stopPropagation();
      setActive(move.index);
      // Move REAL focus, which is the point of roving over
      // `aria-activedescendant`: the browser scrolls it into view for free and
      // `:focus-visible` lights the right control with no extra work.
      itemAt(move.index)?.focus();
    },
    [count, safeActive],
  );

  const itemProps = useCallback(
    (index: number) => ({
      tabIndex: tabIndexFor(index, safeActive),
      // Clicking or spatially focusing a control makes it the row's tab stop,
      // so returning with Tab lands where the user last was rather than
      // resetting to the play button.
      onFocus: () => setActive(index),
    }),
    [safeActive],
  );

  return { onKeyDown, itemProps, containerRef, activeIndex: safeActive };
}
