/**
 * Native Android audio via the `NativeAudio` Capacitor plugin (Media3
 * ExoPlayer running inside a `MediaSessionService`).
 *
 * This is the ONLY path that gives real background playback: the service —
 * not the Activity — owns the player, so audio survives the screen locking,
 * and the OS renders the lock-screen / notification transport controls.
 *
 * LICENSING: this engine must only ever receive direct audio URLs we are
 * licensed to play (Jamendo / Internet Archive / LibriVox). `selectAdapter`
 * routes every YouTube envelope to the iframe adapter before this is ever
 * considered, and the Kotlin `play()` additionally rejects any
 * `youtube.com` / `googlevideo.com` URL. Two independent checks, because a
 * single mistake here is a Terms-of-Service violation.
 *
 * The queue deliberately stays in JavaScript — ExoPlayer holds exactly one
 * MediaItem at a time. Mirroring a self-refilling radio queue into the native
 * player would create two sources of truth and guarantee desync.
 */

import { registerPlugin } from '@capacitor/core';
import { diagError } from '../../lib/diag';
import { isAndroidNative } from '../../webShell/platform';
import type { AdapterFactory, PlayerHandle } from '../PlayerHandle';
import { networkError, unknownError } from '../playbackError';

interface NativeStatusEvent {
  status: 'playing' | 'paused' | 'buffering' | 'ended' | 'error';
  message?: string;
}

interface NativeTimeEvent {
  positionMs: number;
  durationMs: number;
}

interface RemoteCommandEvent {
  action: 'next' | 'previous' | 'play' | 'pause' | 'stop';
}

interface NativeAudioPlugin {
  play(options: {
    src: string;
    title: string;
    artist: string;
    artworkUrl?: string;
    startAtMs?: number;
  }): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  seek(options: { positionMs: number }): Promise<void>;
  setVolume(options: { level: number }): Promise<void>;
  addListener(
    event: 'status',
    fn: (e: NativeStatusEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    event: 'timeUpdate',
    fn: (e: NativeTimeEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    event: 'remoteCommand',
    fn: (e: RemoteCommandEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeAudio = registerPlugin<NativeAudioPlugin>('NativeAudio');

/** Whether the native audio engine is available on this device. */
export function hasNativeAudio(): boolean {
  return isAndroidNative();
}

/** Lock-screen / headset commands originate in the OS and must drive the JS
 *  queue, which is the source of truth. The singleton subscribes here. */
type RemoteHandler = (action: RemoteCommandEvent['action']) => void;
let remoteHandler: RemoteHandler | null = null;
let remoteSubscribed = false;

export function onNativeRemoteCommand(handler: RemoteHandler): void {
  remoteHandler = handler;
  if (remoteSubscribed || !hasNativeAudio()) return;
  remoteSubscribed = true;
  // ⚠️ A REJEIÇÃO TEM DE DESARMAR A BANDEIRA, senão os botões do ecrã de
  // bloqueio ficam mortos PARA SEMPRE: `remoteSubscribed` é posto antes de a
  // promessa resolver, portanto uma falha de registo nunca mais é tentada —
  // e nada no ecrã diz que aconteceu.
  //
  // Mesma forma do defeito que o `audioFocusBridge` tinha, apanhado pela
  // varredura em `oFocoDeAudioNaoFalhaEmSilencio.test.ts`.
  void NativeAudio.addListener('remoteCommand', (e) => remoteHandler?.(e.action)).catch(
    (err: unknown) => {
      remoteSubscribed = false;
      diagError('player', 'remote_command_listener_failed', err);
    },
  );
}

export const NativeAudioAdapter: AdapterFactory = async ({
  media,
  envelope,
  onError,
  startAt,
}) => {
  // Defence in depth — `selectAdapter` should never route a YouTube envelope
  // here, but a licensing violation is not something to leave to one check.
  if (/(?:^|\.)youtube\.com|googlevideo\.com|youtu\.be/i.test(envelope.src)) {
    throw new Error('refusing to play a YouTube source through the native engine');
  }

  const removers: Array<{ remove: () => Promise<void> }> = [];
  let endedCb: (() => void) | undefined;
  let timeCb: ((t: number, d: number) => void) | undefined;
  let playingCb: ((playing: boolean) => void) | undefined;
  let bufferingCb: ((buffering: boolean) => void) | undefined;

  removers.push(
    await NativeAudio.addListener('status', (e) => {
      switch (e.status) {
        case 'playing':
          bufferingCb?.(false);
          playingCb?.(true);
          break;
        case 'paused':
          playingCb?.(false);
          break;
        case 'buffering':
          bufferingCb?.(true);
          break;
        case 'ended':
          playingCb?.(false);
          endedCb?.();
          break;
        case 'error':
          onError?.(e.message ? networkError() : unknownError());
          break;
      }
    }),
  );

  removers.push(
    await NativeAudio.addListener('timeUpdate', (e) => {
      if (e.durationMs > 0) timeCb?.(e.positionMs / 1000, e.durationMs / 1000);
    }),
  );

  await NativeAudio.play({
    src: envelope.src,
    title: envelope.title,
    artist: envelope.subtitle ?? '',
    artworkUrl: envelope.artwork ?? undefined,
    startAtMs: startAt && startAt > 0 ? Math.floor(startAt * 1000) : undefined,
  });

  const handle: PlayerHandle = {
    envelope,
    media,
    tier: 'stream',
    // The Android MediaSessionService renders the notification and lock-screen
    // controls itself; the web layer must not also drive navigator.mediaSession
    // or the user sees two competing sets of controls.
    ownsMediaSession: true,
    play: () => NativeAudio.resume(),
    pause: () => {
      void NativeAudio.pause();
    },
    seek: (seconds) => {
      void NativeAudio.seek({ positionMs: Math.floor(seconds * 1000) });
    },
    setVolume: (level) => {
      void NativeAudio.setVolume({ level: Math.max(0, Math.min(1, level)) });
    },
    setMuted: (muted) => {
      void NativeAudio.setVolume({ level: muted ? 0 : 1 });
    },
    setPlaybackRate: () => {
      /* not exposed by the plugin yet — rate is a rare need for music */
    },
    destroy: () => {
      void NativeAudio.stop();
      for (const r of removers) void r.remove();
      removers.length = 0;
    },
    onEnded: (cb) => {
      endedCb = cb;
    },
    onTimeUpdate: (cb) => {
      timeCb = cb;
    },
    onPlayingChange: (cb) => {
      playingCb = cb;
    },
    onBufferingChange: (cb) => {
      bufferingCb = cb;
    },
  };

  return handle;
};
