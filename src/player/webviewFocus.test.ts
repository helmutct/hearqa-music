/**
 * Two audio-focus requesters in one process fight each other.
 *
 * THE BUG, measured on an SM-S711B. A voice command resolved perfectly —
 * `Raul Seixas`, confidence 1.0, `play_ok` logged — and no music played.
 * `handle.play()` did NOT reject, so it was not an autoplay block; the
 * autoplay-blocked error path never fired at all.
 *
 * logcat had the answer:
 *
 *   requestAudioFocus() from uid 10457 ... org.chromium.content.browser
 *   propagateFocusLossFromGain ... com.hearqa.music.player.AudioFocusP...
 *   dispatching onAudioFocusChange(-1) to ...AudioFocusPlugin
 *
 * Chromium requests audio focus itself when the YouTube iframe starts. Android
 * revoked the focus our native plugin held and delivered AUDIOFOCUS_LOSS (-1),
 * which `audioFocus.ts` correctly reads as "another app took over — pause".
 * The other app was us. The track started and the app paused its own player a
 * fraction of a second later.
 *
 * So the WebView engine must not take native focus. Chromium owns the sound
 * for that engine, so it owns the focus.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { stripComments } from '../lib/testSource';

const strip = stripComments;

const PLAYER = strip(
  readFileSync(new URL('./musicPlayerSingleton.ts', import.meta.url), 'utf8'),
);

test('THE WEBVIEW ENGINE DOES NOT REQUEST NATIVE AUDIO FOCUS', () => {
  // The regression is someone restoring `void requestAudioFocus()` to "fix"
  // lock-screen controls for iframe playback — which would silently reintroduce
  // a self-inflicted pause on every track.
  assert.ok(
    !/requestAudioFocus\(\)/.test(PLAYER),
    'requesting focus for the iframe engine makes Chromium evict us and the ' +
      'app pauses its own player',
  );
});

test('native engines still HAND BACK focus when switching away', () => {
  // The other half: the `else` branch (a native track) must still abandon the
  // request, or we hold focus for an engine that is not playing.
  assert.match(
    PLAYER,
    /abandonAudioFocus\(\)/,
    'switching to a native engine must release any focus we hold',
  );
});

test('a focus LOSS still pauses — the mapping itself was never wrong', () => {
  // Worth pinning so nobody "fixes" this bug at the wrong layer by making
  // AUDIOFOCUS_LOSS a no-op. A genuine loss (another music app, a call) must
  // still stop playback; the defect was who was requesting, not how a real
  // loss is handled.
  const focus = strip(readFileSync(new URL('./audioFocus.ts', import.meta.url), 'utf8'));
  assert.match(
    focus,
    /case 'loss':[\s\S]{0,200}kind: 'pause'/,
    'a real focus loss must still pause playback',
  );
});
