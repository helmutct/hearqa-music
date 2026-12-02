/**
 * The browser history, behind an interface — and a no-op everywhere else.
 *
 * WHY IT IS PLATFORM-GATED
 * ========================
 * This same `dist-web` bundle ships inside Capacitor as the Android app, where
 * there is no address bar, no shareable link, and the page is loaded from a
 * `file://`-style origin. Calling `pushState` there changes a URL nobody can
 * see and that the app never reads back, so the whole module is a no-op on
 * that build: `push`/`replace` do nothing, `subscribe` never fires, and
 * `current()` reports `/`. `App.tsx` therefore needs no platform branches — it
 * always calls the same functions.
 *
 * `__HEARQA_PLATFORM__` is the build-time define (`'web'` in
 * `vite.web.config.ts`, `'capacitor'` in `vite.config.ts`), so the dead branch
 * is dropped from the Android bundle entirely.
 *
 * Mirrors `hearqa-tv/src/lib/nav/history.ts`, which shipped this pattern and
 * was validated live on tv.hearqa.com with zero Tizen/Android regression.
 */

const HAS_HISTORY_API = __HEARQA_PLATFORM__ === 'web';

export interface NavHistory {
  /** A deliberate "go deeper" step: opening an artist, the player, a tab.
   *  No-op when already at that path, so Back never needs two presses. */
  push(path: string): void;
  /** Swap the CURRENT entry without adding one — the boot sync, and lateral
   *  changes that should not become their own Back step (e.g. typing in the
   *  search box, which would otherwise push one entry per keystroke). */
  replace(path: string): void;
  /** Fires on a REAL Back/Forward (button, swipe, keyboard) with the resulting
   *  path. Never fires for our own push/replace — `pushState` does not emit
   *  `popstate` — so there is no feedback loop to guard against. */
  subscribe(cb: (path: string) => void): () => void;
  /** Current path, read once at boot for the initial deep link. */
  current(): string;
}

function currentPath(): string {
  return window.location.pathname + window.location.search;
}

const webHistory: NavHistory = {
  push(path) {
    if (currentPath() === path) return;
    window.history.pushState(null, '', path);
  },
  replace(path) {
    if (currentPath() === path) return;
    window.history.replaceState(null, '', path);
  },
  subscribe(cb) {
    const onPop = () => cb(currentPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  },
  current: currentPath,
};

const nativeHistory: NavHistory = {
  push() {},
  replace() {},
  subscribe() {
    return () => {};
  },
  current: () => '/',
};

export const navHistory: NavHistory = HAS_HISTORY_API ? webHistory : nativeHistory;
