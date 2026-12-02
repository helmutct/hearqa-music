/**
 * PlayerHandle — the uniform control surface every playback engine exposes.
 *
 * Ported from `hearqa-website/src/features/home/player/PlayerHandle.ts`,
 * trimmed to what music needs: no multi-audio-track selection and no live-edge
 * seeking, because nothing this app plays has alternate audio tracks or a live
 * edge. A track is a track, start to finish.
 *
 * The optional-callback design is the load-bearing part: `onEnded` /
 * `onTimeUpdate` / `onPlayingChange` exist because some engines REPLACE the
 * host element rather than drive it. A YouTube iframe and a native ExoPlayer
 * both own their own playback and must PUSH events; a plain `<audio>` can have
 * them read off the element. Making the interface push-based is what lets the
 * singleton treat all three identically.
 */

import type { MediaEnvelope, PlaybackTier } from '../lib/types';
import type { PlaybackError } from './playbackError';

export interface PlayerHandle {
  envelope: MediaEnvelope;
  /** The host `<audio>`/`<video>`. For engines that replace it (YouTube,
   *  native) this is a dummy element kept only so the singleton has a stable
   *  reference — never read `.paused` or `.currentTime` off it. */
  media: HTMLMediaElement;
  play: () => Promise<void>;
  pause: () => void;
  seek: (seconds: number) => void;
  /** 0..1. */
  setVolume: (level: number) => void;
  setMuted: (muted: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;

  /** Which tier this handle runs at. The singleton reads it on
   *  `visibilitychange` to decide pause-vs-continue, and the UI reads it to
   *  show or hide the background-playback affordance. */
  readonly tier: PlaybackTier;

  /** True when the OS owns the media session (native Android service). The
   *  web layer must then NOT also drive `navigator.mediaSession`, or the user
   *  gets two competing notifications. */
  readonly ownsMediaSession: boolean;

  onEnded?: (cb: () => void) => void;
  onTimeUpdate?: (cb: (currentTime: number, duration: number) => void) => void;
  onPlayingChange?: (cb: (playing: boolean) => void) => void;
  onBufferingChange?: (cb: (buffering: boolean) => void) => void;
}

export interface AdapterFactoryArgs {
  media: HTMLMediaElement;
  envelope: MediaEnvelope;
  /** Report a fatal engine-level error that surfaces AFTER the factory
   *  resolves (e.g. a video that turns out to be region-blocked). */
  onError?: (err: PlaybackError) => void;
  /** Resume offset in seconds, for a restored session. */
  startAt?: number;
}

export type AdapterFactory = (args: AdapterFactoryArgs) => Promise<PlayerHandle>;
