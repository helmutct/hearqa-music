/**
 * Adapter routing — which engine plays this envelope.
 *
 * THE ORDER HERE IS A LICENSING GUARDRAIL, NOT A STYLE CHOICE.
 *
 * YouTube is checked FIRST and UNCONDITIONALLY. YouTube's Terms of Service
 * forbid extracting stream URLs and forbid background / audio-only playback of
 * embedded content. Handing a YouTube source to the native ExoPlayer engine
 * would violate both and put the Play Store listing at risk. By making
 * "youtube → always the iframe adapter" the first branch, there is no code
 * path — present or future — where a YouTube envelope reaches native
 * playback. The Kotlin side additionally rejects any `googlevideo.com` /
 * `youtube.com` URL, so the invariant is enforced on both sides.
 *
 * Everything else is a direct URL we are licensed to play, and native gets
 * first refusal because only native can survive backgrounding.
 */

import type { MediaEnvelope } from '../lib/types';
import type { AdapterFactory } from './PlayerHandle';
import { DirectFileAdapter } from './adapters/DirectFileAdapter';
import { YouTubeAdapter } from './adapters/YouTubeAdapter';
import { NativeAudioAdapter, hasNativeAudio } from './adapters/NativeAudioAdapter';

export function selectAdapter(envelope: MediaEnvelope): AdapterFactory {
  // 1. YouTube: iframe only. Never native. See the note above.
  if (envelope.adapter === 'youtube') return YouTubeAdapter;

  // 2. Licensed direct audio on Android: native, for real background playback.
  if (hasNativeAudio()) return NativeAudioAdapter;

  // 3. Web (and any non-Android native): a plain <audio> element.
  //    HLS/DASH music sources are rare enough that adding those engines is
  //    deferred until a provider actually returns one; `direct` covers
  //    Jamendo, Internet Archive, and LibriVox today.
  return DirectFileAdapter;
}
