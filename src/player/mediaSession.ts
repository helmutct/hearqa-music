/**
 * Web MediaSession — lock-screen / notification / headset controls.
 *
 * Only used when the handle does NOT own the media session. On Android the
 * native `MediaSessionService` renders its own notification, and driving this
 * too would give the user two competing sets of controls.
 *
 * Adds what the website player was missing: `setPositionState`. Without it the
 * lock-screen scrubber sits frozen at 0:00 even while audio plays.
 */

import type { MediaEnvelope } from '../lib/types';

interface TransportControls {
  play: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  stop: () => void;
}

function session(): MediaSession | null {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator
    ? navigator.mediaSession
    : null;
}

/**
 * Every action this module ever registers.
 *
 * Named once so `detach` cannot drift from `attach` — a handler that is set
 * here and forgotten there is precisely the leak this module had.
 */
const ACTIONS: MediaSessionAction[] = [
  'play',
  'pause',
  'nexttrack',
  'previoustrack',
  'stop',
  'seekto',
];

/**
 * The controls currently registered, or null when nothing is.
 *
 * WAS A ONE-WAY BOOLEAN, and that was the bug. `handlersAttached` was set on
 * first attach and never cleared, with no detach function anywhere — so once a
 * WebView track had registered these, a NATIVE track taking over could not
 * remove them. The singleton correctly skips attaching when
 * `handle.ownsMediaSession`, but the previously-set handlers stayed live, and
 * both the web session and the native Media3 session could claim the OS.
 *
 * Holding the reference instead of a flag also makes re-attach work: attaching
 * a SECOND time with new controls was silently ignored, so after a detach the
 * old boolean would have refused to wire anything up again.
 */
let attachedTo: TransportControls | null = null;

export function attachMediaSessionHandlers(controls: TransportControls): void {
  const ms = session();
  if (!ms || attachedTo === controls) return;
  attachedTo = controls;

  const set = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      /* the browser doesn't support this action — harmless */
    }
  };

  set('play', () => controls.play());
  set('pause', () => controls.pause());
  set('nexttrack', () => controls.next());
  set('previoustrack', () => controls.previous());
  set('stop', () => controls.stop());
  set('seekto', (details) => {
    if (typeof details.seekTime === 'number') controls.seek(details.seekTime);
  });
}

/**
 * Hand the OS controls back.
 *
 * Called when a handle that OWNS the media session takes over (the native
 * Android service). Without it the web handlers registered by a previous
 * WebView track stay live alongside the native ones, so a lock-screen press
 * can reach two players at once.
 *
 * `null` rather than a no-op handler: an explicitly-cleared action is removed
 * from the OS's control set, while a no-op leaves a button that does nothing —
 * which is worse than no button.
 */
export function detachMediaSessionHandlers(): void {
  const ms = session();
  if (!ms || attachedTo === null) return;
  attachedTo = null;
  for (const action of ACTIONS) {
    try {
      ms.setActionHandler(action, null);
    } catch {
      /* unsupported action — nothing was registered to clear */
    }
  }
  // A stale "playing" state would leave the OS showing a pause button for a
  // session this layer no longer drives.
  try {
    ms.playbackState = 'none';
  } catch {
    /* older browsers */
  }
}

export function applyMediaSessionMetadata(envelope: MediaEnvelope): void {
  const ms = session();
  if (!ms || typeof MediaMetadata === 'undefined') return;
  try {
    ms.metadata = new MediaMetadata({
      title: envelope.title,
      artist: envelope.subtitle ?? '',
      artwork: envelope.artwork
        ? [{ src: envelope.artwork, sizes: '512x512', type: 'image/jpeg' }]
        : [],
    });
  } catch {
    /* non-fatal — the OS just shows less */
  }
}

// setPositionState is a relatively expensive cross-process call, so it is
// throttled to ~1Hz rather than fired on every 250ms position tick.
let lastPositionSync = 0;

export function syncPositionState(
  position: number,
  duration: number,
  playing: boolean,
): void {
  const ms = session();
  if (!ms) return;
  try {
    ms.playbackState = playing ? 'playing' : 'paused';
  } catch {
    /* ignore */
  }
  const now = Date.now();
  if (now - lastPositionSync < 1000) return;
  lastPositionSync = now;
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    ms.setPositionState?.({
      duration,
      playbackRate: 1,
      position: Math.min(position, duration),
    });
  } catch {
    /* some browsers reject a position past duration mid-seek */
  }
}
