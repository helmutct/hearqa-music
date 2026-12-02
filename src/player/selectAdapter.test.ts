/**
 * Adapter routing — a LICENSING guardrail with no test until now.
 *
 * `selectAdapter` is 6 lines of branching, which is exactly why it was
 * untested: it looks too simple to break. What it actually encodes is a Terms
 * of Service obligation. YouTube forbids extracting stream URLs and forbids
 * background / audio-only playback of embedded content, so a YouTube envelope
 * reaching the native ExoPlayer engine would violate both and put the Play
 * Store listing at risk.
 *
 * The rule survives today because ONE branch happens to come first. Reordering
 * those branches — or adding a "native first when backgrounded" fast path, the
 * obvious future optimisation — silently breaks it. Nothing else in the build
 * would notice: it compiles, it plays, and the violation is invisible until
 * someone reads the ToS.
 *
 * These tests pin the RULE, not the branch order, so any implementation that
 * keeps the promise passes and any that breaks it fails.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// `selectAdapter` consults `hasNativeAudio()`, which reads `window.Capacitor`.
// Node has no `window`, so define the minimum the platform helper looks at —
// and let each test choose the platform, since the non-YouTube branches differ
// between Android native and web.
const g = globalThis as unknown as { window?: unknown };
g.window ??= {};

function setPlatform(kind: 'android-native' | 'web'): void {
  const w = g.window as { Capacitor?: unknown };
  w.Capacitor =
    kind === 'android-native'
      ? { isNativePlatform: () => true, getPlatform: () => 'android' }
      : undefined;
}

import { selectAdapter } from './selectAdapter';
import { YouTubeAdapter } from './adapters/YouTubeAdapter';
import type { MediaEnvelope } from '../lib/types';

function env(over: Partial<MediaEnvelope> = {}): MediaEnvelope {
  return {
    id: 'x',
    kind: 'music',
    adapter: 'youtube',
    title: 'A Song',
    src: 'https://example.test/a',
    ...over,
  } as MediaEnvelope;
}

test('a YouTube envelope ALWAYS routes to the iframe adapter', () => {
  assert.equal(selectAdapter(env({ adapter: 'youtube' })), YouTubeAdapter);
});

test('YouTube routing does not depend on any other field', () => {
  // The guarantee is unconditional. If a future branch inspects `kind`, `tier`
  // or a URL shape BEFORE the YouTube check, one of these starts failing —
  // which is the whole point of varying them.
  const variations: Partial<MediaEnvelope>[] = [
    { kind: 'music' },
    { kind: 'movie' },
    { src: 'https://rr3---sn-abc.googlevideo.com/videoplayback?x=1' },
    { src: '' },
    { durationSeconds: 0 },
    { durationSeconds: 99999 },
    { title: '' },
  ];

  for (const over of variations) {
    assert.equal(
      selectAdapter(env({ adapter: 'youtube', ...over })),
      YouTubeAdapter,
      `a YouTube envelope with ${JSON.stringify(over)} escaped the iframe adapter — ` +
        `native playback of YouTube violates its Terms of Service`,
    );
  }
});

test('a non-YouTube envelope never routes to the YouTube adapter', () => {
  setPlatform('web');
  // The converse: the iframe engine cannot play a direct file, so misrouting
  // this way is a silent playback failure rather than a licensing one.
  for (const adapter of ['direct', 'hls', 'dash'] as const) {
    assert.notEqual(
      selectAdapter(env({ adapter })),
      YouTubeAdapter,
      `'${adapter}' was handed to the YouTube iframe adapter`,
    );
  }
});

test('every adapter kind resolves to something playable', () => {
  setPlatform('web');
  // A missing branch returns undefined and the player would fail with a
  // useless error far from the cause.
  for (const adapter of ['youtube', 'direct', 'hls', 'dash'] as const) {
    const factory = selectAdapter(env({ adapter }));
    assert.ok(factory, `no adapter for '${adapter}'`);
    assert.equal(typeof factory, 'function');
  }
});

test('YouTube stays on the iframe adapter even on Android native', () => {
  // The riskiest case, and the reason the check is unconditional: on Android
  // the native engine EXISTS and would happily play a stream URL. This is the
  // configuration where a reordered branch would actually violate the ToS
  // rather than merely being wrong.
  setPlatform('android-native');
  assert.equal(selectAdapter(env({ adapter: 'youtube' })), YouTubeAdapter);
  setPlatform('web');
});
