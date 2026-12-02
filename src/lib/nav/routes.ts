/**
 * Route encode/decode — the URL for every screen this app can show, and the
 * single place that turns app state into a path and back.
 *
 * WHY THIS EXISTS
 * ===============
 * The app had NO routes. Navigation was four `useState` values in `App.tsx`,
 * so every screen shared one URL. The founder's report:
 *
 *   "the app doesn't have routes, besides the bad url, this cause problems
 *    like refreshing leaving out the page the user is, also, hard to navigate
 *    and send a url to a friend"
 *
 * All three are the same missing thing. Reload dropped you on Home from
 * wherever you were, the browser's Back button left the app entirely (there
 * was no in-app entry to go back to), and no screen could be sent to anyone.
 *
 * Route table:
 *   /                     What is playing and what follows it
 *   /search               Search — a pushed screen, not a tab (?q=<term>)
 *   /library              Your library
 *   /settings             Settings
 *   /playlist/:id         One of your lists (pushed over any tab)
 *   /player               The full-screen player
 *
 * Kept PURE — no React, no player state, no `window` — so it is trivially
 * testable and so `App.tsx` never hand-rolls a URL string. Mirrors
 * `hearqa-tv/src/lib/nav/routes.ts`, which shipped this same pattern.
 */

/**
 * The bottom-bar destinations — PLACES, not actions.
 *
 * `search` left this union deliberately. Searching and speaking to the app are
 * the same intent ("find me something"), and they were 500px apart in different
 * chrome: the mic alone in the header, Search a tab. Both are now header
 * actions, and the freed slot went to the QUEUE — which changes under the
 * listener (stations refill, a voice command replaces it) and, until this
 * change, had no reliable route on a phone at all.
 *
 * Search keeps its `/search?q=` URL as a pushed screen, the same shape as a
 * playlist, so shared links and Back are unaffected.
 *
 * ⚠️ `home` AND `artist` LEFT WITH THE ENGINE. Home was `fetchStations` — our
 * own catalogue of scenes — and an artist page was `fetchArtist`. Neither has a
 * source any more, so the QUEUE is where the app opens: it is the one screen
 * that always has something true on it.
 */
export type Tab = 'queue' | 'library' | 'settings';

export type Route =
  | { kind: 'tab'; tab: Tab }
  | { kind: 'search'; q?: string }
  | { kind: 'playlist'; id: string }
  | { kind: 'player' };

const TAB_PATH: Record<Tab, string> = {
  queue: '/',
  library: '/library',
  settings: '/settings',
};

export function toPath(route: Route): string {
  if (route.kind === 'player') return '/player';
  if (route.kind === 'playlist') return `/playlist/${encodeURIComponent(route.id)}`;
  if (route.kind === 'search') {
    // The query lives in the URL so a search is shareable and survives reload —
    // the whole point of `?q=`. Empty/whitespace is omitted rather than left as
    // a bare `?q=`, which would be noise in a shared link.
    const q = route.q?.trim();
    return q ? `/search?q=${encodeURIComponent(q)}` : '/search';
  }
  return TAB_PATH[route.tab];
}

export function fromPath(path: string): Route {
  // Tolerate a full href, a missing leading slash, and a trailing slash: this
  // parses whatever a browser, a pasted link, or a deep link hands us.
  let raw = path;
  try {
    if (/^https?:/i.test(raw)) {
      const u = new URL(raw);
      raw = u.pathname + u.search;
    }
  } catch {
    /* not a URL — treat as a path */
  }
  const [pathname = '/', search = ''] = raw.split('?');
  const clean = ('/' + pathname.replace(/^\/+/, '')).replace(/\/+$/, '') || '/';
  const q = new URLSearchParams(search).get('q') ?? undefined;

  if (clean === '/player') return { kind: 'player' };
  if (clean === '/playlist' || clean.startsWith('/playlist/')) {
    const id =
      clean === '/playlist' ? '' : decodeURIComponent(clean.slice('/playlist/'.length));
    // Falls back to LIBRARY: your lists live there, so a broken or truncated
    // link lands on the nearest sensible parent.
    if (id.trim()) return { kind: 'playlist', id };
    return { kind: 'tab', tab: 'library' };
  }
  if (clean === '/search') {
    // OMIT `q` rather than setting it to `undefined`. An explicit undefined key
    // is not deep-equal to an absent one, so `fromPath(toPath(r))` would stop
    // matching `r` — which is exactly the round trip a reload depends on.
    return q?.trim() ? { kind: 'search', q } : { kind: 'search' };
  }
  for (const [tab, p] of Object.entries(TAB_PATH) as [Tab, string][]) {
    if (clean === p) return { kind: 'tab', tab };
  }
  // UNKNOWN PATHS OPEN THE QUEUE rather than rendering nothing. A stale link
  // from an older build — `/artist/Queen` and `/` both land here now — or a
  // typo in a shared URL, must still open a working app.
  return { kind: 'tab', tab: 'queue' };
}
