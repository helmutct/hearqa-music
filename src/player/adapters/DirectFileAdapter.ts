/**
 * Direct audio URL adapter — a plain `<audio>` element.
 *
 * Backs the `stream` tier: Jamendo, Internet Archive, and LibriVox all return
 * real audio URLs we are licensed to play. Unlike a YouTube embed, these CAN
 * keep playing when the screen locks — on the web via the browser's own media
 * session, and on Android via the native ExoPlayer service.
 *
 * Because the host element does the work here, the push callbacks are wired to
 * real DOM events rather than a poll.
 */

import type { AdapterFactory, PlayerHandle } from '../PlayerHandle';
import { decodeError, networkError } from '../playbackError';

export const DirectFileAdapter: AdapterFactory = async ({
  media,
  envelope,
  onError,
  startAt,
}) => {
  const listeners: Array<[string, EventListener]> = [];
  const on = (event: string, fn: EventListener) => {
    media.addEventListener(event, fn);
    listeners.push([event, fn]);
  };

  media.src = envelope.src;
  media.preload = 'auto';
  media.load();

  if (startAt && startAt > 0) {
    const seekOnce = () => {
      try {
        media.currentTime = startAt;
      } catch {
        /* seek before metadata — the browser will clamp */
      }
    };
    on('loadedmetadata', seekOnce);
  }

  on('error', () => {
    const code = media.error?.code;
    // MEDIA_ERR_DECODE (3) / SRC_NOT_SUPPORTED (4) are content problems;
    // anything else is treated as transport.
    onError?.(code === 3 || code === 4 ? decodeError() : networkError());
  });

  const handle: PlayerHandle = {
    envelope,
    media,
    tier: 'stream',
    ownsMediaSession: false,
    play: () => media.play(),
    pause: () => media.pause(),
    seek: (seconds) => {
      try {
        media.currentTime = seconds;
      } catch {
        /* not seekable yet */
      }
    },
    setVolume: (level) => {
      media.volume = Math.max(0, Math.min(1, level));
    },
    setMuted: (muted) => {
      media.muted = muted;
    },
    setPlaybackRate: (rate) => {
      media.playbackRate = rate;
    },
    destroy: () => {
      for (const [event, fn] of listeners) media.removeEventListener(event, fn);
      listeners.length = 0;
      try {
        media.pause();
        media.removeAttribute('src');
        media.load();
      } catch {
        /* already torn down */
      }
    },
    onEnded: (cb) => on('ended', cb),
    onTimeUpdate: (cb) =>
      on('timeupdate', () => cb(media.currentTime, Number.isFinite(media.duration) ? media.duration : 0)),
    onPlayingChange: (cb) => {
      on('play', () => cb(true));
      on('pause', () => cb(false));
    },
    onBufferingChange: (cb) => {
      on('waiting', () => cb(true));
      on('playing', () => cb(false));
      on('canplay', () => cb(false));
    },
  };

  return handle;
};
