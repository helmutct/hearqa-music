/**
 * Roving tabindex — one tab stop per row, arrows to reach what is inside it.
 *
 * THE PROBLEM, MEASURED
 * =====================
 * The home screen had **61 tab stops**, because `TrackRow` renders four
 * buttons (play, like, play-next, add-to-queue) and a list is fifteen rows.
 * Tabbing to the second rail meant ~20 presses, and on the TV the D-pad walked
 * the same DOM order — which is why DOWN from a card landed in the sidebar.
 *
 * THE PATTERN
 * ===========
 * The APG answer for a composite widget: the CONTAINER is one tab stop, and
 * arrows move between the controls inside it. Exactly one child carries
 * `tabindex="0"`; the rest carry `-1`. Tab therefore leaves the row entirely
 * rather than walking through it.
 *
 * WHY ROVING TABINDEX AND NOT `aria-activedescendant`: roving moves REAL DOM
 * focus, so the browser scrolls the focused control into view for free and
 * `:focus-visible` just works. `aria-activedescendant` is additionally broken
 * with VoiceOver on grids and ignored by mobile screen readers. It is the right
 * tool only where focus must stay in a text input — a search combobox.
 *
 * Pure index maths, so the whole thing is testable without a DOM.
 */

export interface RovingMove {
  /** The index that should now hold `tabindex="0"` and receive focus. */
  index: number;
  /** True when the key was consumed and the caller must `preventDefault`. */
  handled: boolean;
}

/**
 * Where does this key move within a horizontal group of `count` controls?
 *
 * `Home`/`End` are included because the APG requires them for composites, and
 * they are the cheapest way to reach the play button from the far end of a row.
 */
export function rovingMove(key: string, current: number, count: number): RovingMove {
  if (count <= 0) return { index: 0, handled: false };
  const clamp = (i: number) => Math.min(count - 1, Math.max(0, i));

  switch (key) {
    case 'ArrowRight':
      // NO WRAPPING. At the last control, Right must fall through to the
      // browser so a spatial-navigation layer (or the next row) can take it —
      // wrapping back to the start is the classic "trapped in the widget"
      // complaint and reads as the app eating the key.
      return current >= count - 1
        ? { index: current, handled: false }
        : { index: current + 1, handled: true };
    case 'ArrowLeft':
      return current <= 0
        ? { index: current, handled: false }
        : { index: current - 1, handled: true };
    case 'Home':
      return { index: 0, handled: true };
    case 'End':
      return { index: count - 1, handled: true };
    default:
      // UP/DOWN ARE DELIBERATELY NOT HANDLED. They move between ROWS, which is
      // the list's job, not the row's. Consuming them here is what turns a
      // vertical list into a keyboard trap.
      return { index: clamp(current), handled: false };
  }
}

/** `tabindex` for the child at `index`, given which one is active. */
export function tabIndexFor(index: number, active: number): 0 | -1 {
  return index === active ? 0 : -1;
}

/**
 * Keep the active index valid when the control count changes.
 *
 * A row's buttons are conditional (`onToggleLike && …`), so the count changes
 * with the surrounding screen. An index left pointing past the end means the
 * row has NO tabbable child and silently vanishes from the tab order.
 */
export function clampActive(active: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, active));
}
