/**
 * Which input the user is driving the app with, right now.
 *
 * WHY THE APP NEEDS TO KNOW
 * =========================
 * The same bundle runs on a desktop with a mouse, a phone with a thumb, a
 * counter-top tablet, and a television with a D-pad remote — and the correct
 * navigation model differs per device, not per screen size:
 *
 *   web/desktop  Tab is the primary mechanism  -> roving tabindex (APG)
 *   TV/remote    Tab does not exist            -> spatial navigation
 *
 * Running both at once means two focus systems fighting over the same
 * elements, so exactly one is started, chosen by this module.
 *
 * WHY NOT `:focus-visible` ALONE
 * ==============================
 * It is the right tool for keyboard-vs-mouse and is Baseline since 2022 — but
 * it cannot tell a REMOTE from a KEYBOARD, because a D-pad arrives as ordinary
 * arrow keydowns. CSS sees no difference. The distinction is the whole reason
 * this module exists, so the ring is still driven by `:focus-visible` and only
 * the *strategy* is driven by this.
 *
 * THE TRAP THAT WOULD HAVE MISCLASSIFIED THE TV
 * =============================================
 * A D-pad remote reports `pointer: none` — NOT `coarse`. A touch check written
 * as `(pointer: coarse)` therefore reads a television as a desktop, and the
 * spatial-navigation path would never start on the one device that needs it.
 * `hover` has to be paired with `pointer` for the same reason: hybrid
 * touchscreen laptops report only their PRIMARY pointer.
 */

export type InputMode = 'mouse' | 'touch' | 'keyboard' | 'remote';

/** Keys a D-pad emits. 13 and 23 are both DPAD_CENTER depending on the box. */
const DPAD_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']);

export interface ModalityHints {
  /** `PointerEvent.pointerType` when the event was a pointer, else null. */
  pointerType: 'mouse' | 'pen' | 'touch' | null;
  /** `event.key` when the event was a keydown, else null. */
  key: string | null;
  /** Does the platform look like a TV? (`(pointer: none)` matches.) */
  isTvLike: boolean;
}

/**
 * The mode implied by one event.
 *
 * Pure so the whole decision table is testable without a device — the same
 * split `queueLogic` and `recovery` use.
 */
export function inputModeFor(hint: ModalityHints, previous: InputMode): InputMode {
  if (hint.pointerType) {
    // `pen` counts as touch: it is a direct-manipulation device, and treating
    // it as a mouse would enable hover-to-focus for a stylus that has no hover.
    return hint.pointerType === 'mouse' ? 'mouse' : 'touch';
  }
  if (hint.key) {
    // A D-PAD AND A KEYBOARD ARE INDISTINGUISHABLE BY KEY ALONE. Arrow keys
    // arrive identically from both, so the PLATFORM decides which it is —
    // that is what `isTvLike` carries. Getting this backwards is what would
    // leave a television running the desktop tab-order model.
    if (DPAD_KEYS.has(hint.key)) return hint.isTvLike ? 'remote' : 'keyboard';
    // Tab, letters, everything else: only a real keyboard produces these, so a
    // TV that somehow sees them is being driven by a paired keyboard.
    return 'keyboard';
  }
  return previous;
}

/**
 * Is this device a television / keyboard-only surface?
 *
 * `(pointer: none)` is the honest signal — a remote is not a coarse pointer,
 * it is NO pointer. Read once at call time rather than cached, because a
 * Bluetooth mouse can be paired to an Android TV mid-session.
 */
export function isTvLike(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: none)').matches;
}

/** Which navigation strategy should be live. */
export function usesSpatialNavigation(mode: InputMode): boolean {
  return mode === 'remote';
}

// ── The live tracker ─────────────────────────────────────────────────────────

let current: InputMode = 'mouse';
let lastRealPointerMoveAt = 0;
const listeners = new Set<(mode: InputMode) => void>();

function set(mode: InputMode, force = false): void {
  // `force` exists for the SEED. Without it the initial write is skipped
  // whenever the seeded mode equals the default, so `data-input` is absent
  // until the mode first CHANGES — and on a television, which starts in
  // `remote` and may never change, the attribute would never appear at all.
  // Measured live: the attribute was null on load and only appeared after a
  // keypress. CSS that keys off `[data-input="remote"]` would never match.
  if (mode === current && !force) return;
  current = mode;
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.input = mode;
  }
  for (const fn of listeners) fn(mode);
}

export function getInputMode(): InputMode {
  return current;
}

export function onInputModeChange(fn: (mode: InputMode) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Did the cursor ACTUALLY move recently?
 *
 * SCROLL-INDUCED PHANTOM HOVER, carried over from `hearqa-tv` where it was a
 * real defect: scrolling a rail moves cards underneath a STATIONARY cursor, and
 * the browser fires a genuine `mouseenter` with no accompanying `pointermove`.
 * A hover-to-focus handler then steals focus mid-scroll, so the list appears to
 * fight the user. Requiring recent real motion separates the two.
 */
export function wasRealPointerMoveRecent(withinMs = 250): boolean {
  return Date.now() - lastRealPointerMoveAt < withinMs;
}

let installed = false;

/** Start tracking. Idempotent; safe to call from module scope. */
export function installInputModeTracking(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const tv = isTvLike();
  // Capture phase: the mode must be settled BEFORE any handler that reads it,
  // otherwise the first press of a session is classified with the old value.
  window.addEventListener(
    'keydown',
    (e) => set(inputModeFor({ pointerType: null, key: e.key, isTvLike: tv }, current)),
    true,
  );
  window.addEventListener(
    'pointerdown',
    (e) =>
      set(
        inputModeFor(
          { pointerType: (e as PointerEvent).pointerType as never, key: null, isTvLike: tv },
          current,
        ),
      ),
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      // Only a real MOUSE move counts: a touch drag also emits pointermove, and
      // treating that as cursor motion would re-enable the phantom-hover bug on
      // a touchscreen.
      if ((e as PointerEvent).pointerType === 'mouse') lastRealPointerMoveAt = Date.now();
    },
    true,
  );

  // Seed from the platform so the very first render is already correct: a TV
  // must not spend its first frame in the desktop model. Forced, so the
  // attribute is written even when the seed equals the default.
  set(tv ? 'remote' : 'mouse', true);
}
