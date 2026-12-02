/**
 * The contract between real audio and what the button claims.
 *
 * These drive the REAL `AmbientClient.onPcm` path via its private `meter`,
 * rather than reimplementing the rules — a test that restates the logic passes
 * whatever the shipped code does, which is how a broken microphone kept
 * looking healthy in the first place.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { AmbientClient } from './AmbientClient';
import { NO_AUDIO_AFTER_MS } from './micLevel';

/** A frame of constant-amplitude PCM16 — 100ms at 16kHz, as the worklet posts. */
function frame(amp: number, samples = 1600): Uint8Array {
  const pcm = new Int16Array(samples);
  for (let i = 0; i < samples; i++) pcm[i] = Math.round(amp * 32767) * (i % 2 ? -1 : 1);
  return new Uint8Array(pcm.buffer);
}

/**
 * A client with no audio graph — only the metering path is exercised.
 *
 * `meter` is private, so this reaches it deliberately: the alternative is
 * constructing an AudioContext and a worklet in Node, which tests the mock
 * rather than the code.
 */
function meteringClient() {
  const events: string[] = [];
  let level = 0;
  const client = new AmbientClient({
    stream: { getTracks: () => [] } as unknown as MediaStream,
    locale: 'en',
    callbacks: {
      onIntent: () => {},
      onPhase: (p) => events.push(`phase:${p}`),
      onError: (e) => events.push(`error:${e}`),
      onLevel: (v) => {
        level = v;
      },
      onAudioStarted: () => events.push('audioStarted'),
      onNoAudio: () => events.push('noAudio'),
    },
  });
  const push = (amp: number, times = 1) => {
    for (let i = 0; i < times; i++) {
      (client as unknown as { meter(f: Uint8Array): void }).meter(frame(amp));
    }
  };
  return { push, events, level: () => level };
}

test('WARM-UP: the first frame is what says audio is flowing', () => {
  // The bug: `start()` used to announce "listening" as soon as the graph was
  // built, a few hundred ms before the first frame. The user starts talking
  // into a pipeline that is not running and loses the first word — which for
  // this app is the wake word itself, so nothing happens at all.
  const c = meteringClient();
  assert.equal(c.events.length, 0, 'nothing is claimed before audio arrives');

  c.push(0.2);
  assert.deepEqual(c.events, ['audioStarted'], 'the first frame promotes the phase');

  c.push(0.2, 5);
  assert.equal(
    c.events.filter((e) => e === 'audioStarted').length,
    1,
    'and only ever fires once',
  );
});

test('a SILENT first frame still counts as audio flowing', () => {
  // The gate is "is the pipeline delivering", not "is anyone talking". A user
  // in a quiet room must still see the mic go live, or it looks broken.
  const c = meteringClient();
  c.push(0);
  assert.deepEqual(c.events.slice(0, 1), ['audioStarted']);
});

test('a dead microphone is reported, once', () => {
  const c = meteringClient();
  c.push(0, NO_AUDIO_AFTER_MS / 100 + 1);
  assert.equal(c.events.filter((e) => e === 'noAudio').length, 1, 'exactly one warning');
});

test('the warning does not repeat every frame', () => {
  // Ten times a second would make a screen reader unusable and the status line
  // flicker. The re-arm is on sound RETURNING, not on a timer.
  const c = meteringClient();
  c.push(0, 100); // 10 seconds of silence
  assert.equal(c.events.filter((e) => e === 'noAudio').length, 1);
});

test('a microphone that comes back can fail again later', () => {
  // Without the re-arm, a mic unplugged after one successful command would
  // never be reported for the rest of the session.
  const c = meteringClient();
  c.push(0, NO_AUDIO_AFTER_MS / 100 + 1);
  assert.equal(c.events.filter((e) => e === 'noAudio').length, 1);

  c.push(0.4, 3); // someone speaks — re-arm
  c.push(0, NO_AUDIO_AFTER_MS / 100 + 1); // and it dies again
  assert.equal(
    c.events.filter((e) => e === 'noAudio').length,
    2,
    'a second failure must be reported',
  );
});

test('a normal conversation never triggers the warning', () => {
  // The false-positive case that would make the warning untrustworthy: speech
  // with ordinary pauses between sentences.
  const c = meteringClient();
  for (let i = 0; i < 10; i++) {
    c.push(0.3, 8); // ~800ms of speech
    c.push(0.0005, 12); // ~1.2s pause, near the noise floor
  }
  assert.equal(c.events.filter((e) => e === 'noAudio').length, 0);
});

test('the level actually tracks the audio', () => {
  // The whole point: a still ring must mean a silent microphone. If the level
  // never moved, the indicator would be decorative and prove nothing.
  const c = meteringClient();
  c.push(0, 5);
  const quiet = c.level();
  c.push(0.4, 5);
  const loud = c.level();
  assert.ok(loud > quiet + 0.3, `speech must move the meter: ${quiet} → ${loud}`);
});

test('START does not announce listening before audio', () => {
  // Source-level guard on the regression, since `start()` needs a real
  // AudioContext to run. Comments are stripped first: the explanation of this
  // very bug contains the string being searched for, and matching prose
  // instead of code has produced a false pass three times in this codebase.
  const src = readFileSync(new URL('./AmbientClient.ts', import.meta.url), 'utf8')
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const startBody = src.slice(src.indexOf('async start('), src.indexOf('private async openAudio'));
  assert.ok(
    !startBody.includes("onPhase('listening')"),
    'start() must not claim to be listening before the first audio frame',
  );
});
