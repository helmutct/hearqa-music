/**
 * Two players must never own the OS controls at once.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * `handlersAttached` was a one-way boolean: set on the first attach, never
 * cleared, with no detach function anywhere in the module. The singleton
 * correctly skips ATTACHING when a handle owns the media session natively
 * (`handle.ownsMediaSession`), but handlers registered earlier by a WebView
 * track stayed live — so once a YouTube track had run, a later native track
 * left both the web MediaSession and the native Media3 session claiming the
 * OS, and one lock-screen press could reach two players.
 *
 * The same latch also made re-attach impossible: attaching a second time with
 * different controls was silently ignored.
 *
 * Stubs `navigator.mediaSession` the way `selectAdapter.test.ts` stubs
 * `window.Capacitor` — define the minimum the code reads, before importing it.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

type Handler = (() => void) | null;

const registered = new Map<string, Handler>();
const g = globalThis as unknown as { navigator?: unknown };
g.navigator ??= {};
(g.navigator as Record<string, unknown>).mediaSession = {
  playbackState: 'none',
  setActionHandler(action: string, handler: Handler) {
    registered.set(action, handler);
  },
};

const { attachMediaSessionHandlers, detachMediaSessionHandlers } = await import('./mediaSession');

const controls = {
  play: () => {},
  pause: () => {},
  next: () => {},
  previous: () => {},
  seek: () => {},
  stop: () => {},
};

/** How many actions currently have a real (non-null) handler. */
const liveHandlers = () => [...registered.values()].filter(Boolean).length;

/**
 * Reset BOTH the stub and the module's own state.
 *
 * The module holds the attached controls in a module-level variable (it has to
 * — the player outlives every React remount), so clearing only the stub map
 * leaves it believing it is still attached and the next `attach` is skipped.
 * Found by this test file leaking between its own cases.
 */
const reset = () => {
  detachMediaSessionHandlers();
  registered.clear();
};

test('attaching registers the transport actions', () => {
  reset();
  attachMediaSessionHandlers(controls);
  assert.ok(liveHandlers() >= 5, 'the OS needs play/pause/next/previous/stop');
});

test('detaching clears every handler it registered', () => {
  // The whole defect: without this, a native track inherits live web handlers.
  reset();
  attachMediaSessionHandlers(controls);
  assert.ok(liveHandlers() > 0);
  detachMediaSessionHandlers();
  assert.equal(
    liveHandlers(),
    0,
    'a handler left behind lets one lock-screen press reach two players',
  );
});

test('handlers are set to null, not to a no-op', () => {
  // An explicitly-cleared action is REMOVED from the OS control set; a no-op
  // leaves a button that does nothing, which is worse than no button.
  reset();
  attachMediaSessionHandlers(controls);
  detachMediaSessionHandlers();
  for (const [action, handler] of registered) {
    assert.equal(handler, null, `${action} was not cleared`);
  }
});

test('re-attaching after a detach works', () => {
  // The old boolean latch made this impossible: once attached, forever
  // "attached", so a track returning to the WebView engine got no controls.
  reset();
  attachMediaSessionHandlers(controls);
  detachMediaSessionHandlers();
  attachMediaSessionHandlers(controls);
  assert.ok(liveHandlers() >= 5, 'controls did not come back after a detach');
});

test('detaching twice is safe', () => {
  reset();
  attachMediaSessionHandlers(controls);
  detachMediaSessionHandlers();
  detachMediaSessionHandlers();
  assert.equal(liveHandlers(), 0);
});

test('detaching without attaching is safe', () => {
  reset();
  detachMediaSessionHandlers();
  assert.equal(liveHandlers(), 0);
});
