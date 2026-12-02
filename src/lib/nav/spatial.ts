'use client';

/**
 * Spatial navigation — the D-pad model, started ONLY on a remote.
 *
 * THE DEFECT THIS FIXES, measured on a real Mi TV over ADB:
 *
 *   DOWN from a content card  -> the page scrolled, focus did not move
 *   DOWN three more times     -> focus jumped to "Ajustes" in the SIDEBAR,
 *                                skipping every card in two rows
 *
 * The WebView was walking DOM order, not screen geometry. Nothing was wrong
 * with the markup: sequential focus simply is not spatial focus, and no amount
 * of `tabindex` tuning turns one into the other.
 *
 * WHY NOT THE OTHER OPTIONS
 * =========================
 *   CSS `spatial-navigation-1`  — frozen as a 2019 Working Draft, behind a
 *                                 Chromium flag, shipping nowhere by default.
 *   `android:nextFocusUp/...`   — a native View attribute. A WebView is ONE
 *                                 View to Android, so it cannot reach inside.
 *   Chrome's `--enable-spatial-navigation` — a command-line flag we cannot set
 *                                 from inside a Capacitor app, and geometric
 *                                 only: it has no concept of our rails.
 *
 * WHY IT MUST NOT RUN ON THE WEB
 * ==============================
 * `hearqa-tv`'s focusables are `<div role="button" tabIndex={-1}>` — every one
 * REMOVED from the tab order, because on a TV Tab does not exist. This app has
 * real `<button>`s and a roving-tabindex model (see `roving.ts`) that Tab
 * depends on. Running both means two focus systems on the same elements, each
 * undoing the other. So exactly one is live, chosen by `inputMode`.
 */

import {
  init,
  setFocus,
  getCurrentFocusKey,
  doesFocusableExist,
} from '@noriginmedia/norigin-spatial-navigation';
import { getInputMode, onInputModeChange, usesSpatialNavigation } from './inputMode';

let started = false;

/**
 * Start the engine if — and only if — this device is remote-driven.
 *
 * Idempotent, and safe to call before the mode is known: it re-checks on every
 * modality change, so a TV that reports late (or a remote picked up after a
 * mouse) still gets it.
 */
export function installSpatialNavigation(): void {
  // THE ENGINE IS INITIALISED EVERYWHERE; only FOCUSABILITY is conditional.
  //
  // MEASURED ON A REAL PHONE (SM-S711B, 2026-08-12): every launch logged
  // `Uncaught (in promise) TypeError: Cannot read properties of undefined
  // (reading 'measureLayout')`, once per focusable element.
  //
  // `useFocusable` is a hook, so it CANNOT be called conditionally — it runs on
  // a phone too. Norigin's `addFocusable` ends by calling `updateLayout`
  // unconditionally (no adapter guard), and `updateLayout` reaches for
  // `layoutAdapter.measureLayout`, which only exists after `init()`. So
  // skipping `init()` did not make the hook inert; it made every registration
  // throw.
  //
  // Initialising here is safe and does NOT reintroduce the two-focus-systems
  // problem this file was written to prevent — that problem is about what can
  // TAKE focus, and `useSpatialFocus` still passes `focusable: false` off the
  // remote, so the graph stays empty and nothing can be focused or moved. What
  // `init()` adds is the layout adapter the library needs merely to register a
  // component.
  init({
    // `shouldFocusDOMNode` moves REAL focus to the underlying element, which
    // is what makes `:focus-visible` light up and what lets Enter activate a
    // native <button>. The TV app sets this false because its focusables are
    // divs it styles itself; ours are real buttons, so true is correct here.
    shouldFocusDOMNode: true,
    debug: false,
    visualDebug: false,
  });

  // `started` alone decides whether anything is FOCUSABLE (see
  // `isSpatialActive`). `init()` above already ran, so there is nothing to
  // start here beyond flipping that flag — calling `init()` a second time
  // would rebind the key handlers.
  const startIfRemote = () => {
    if (started || !usesSpatialNavigation(getInputMode())) return;
    started = true;
  };
  startIfRemote();
  onInputModeChange(startIfRemote);
}

/**
 * `setFocus`, retried across frames until focus actually LANDS.
 *
 * Ported from `hearqa-tv/src/lib/focus.ts`, where this was a real defect worth
 * the words: Norigin registers a node's focusable flag in a passive
 * `useEffect` — which React runs AFTER paint — while a `requestAnimationFrame`
 * callback runs BEFORE paint. So a single `setFocus` immediately after a node
 * becomes focusable (opening a screen, a rail rendering its first card)
 * silently no-ops, and the remote appears dead until the user presses
 * something else.
 */
export function focusWhenReady(key: string, tries = 14): void {
  if (!started) return;
  const tick = (n: number) => {
    if (doesFocusableExist(key)) void setFocus(key);
    if (getCurrentFocusKey() === key || n <= 0) return;
    requestAnimationFrame(() => tick(n - 1));
  };
  requestAnimationFrame(() => tick(tries));
}

/** Is the spatial engine live? Components branch their props on this. */
export function isSpatialActive(): boolean {
  return started;
}
