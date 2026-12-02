/**
 * The header is a contract with a decoder we cannot see.
 *
 * A wrong byte here does not throw — the audio decodes at the wrong speed and
 * the model answers fluently and wrongly. That failure already happened in this
 * app once (a worklet decimating for 48 kHz against a 44.1 kHz context), and it
 * cost a device session to find, because every layer reported success.
 *
 * So these tests read the bytes back at their documented offsets rather than
 * round-tripping through an encoder-decoder pair that could agree on a mistake.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { WAV_HEADER_BYTES, encodeWav, toBase64 } from './wavEncoder';

const CAPTURE_RATE = 16_000;

/** `n` bytes of arbitrary but non-zero PCM. */
const pcm = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) % 251);

function tag(wav: Uint8Array, offset: number, length = 4): string {
  return String.fromCharCode(...wav.subarray(offset, offset + length));
}

function u32(wav: Uint8Array, offset: number): number {
  return new DataView(wav.buffer, wav.byteOffset, wav.byteLength).getUint32(offset, true);
}

function u16(wav: Uint8Array, offset: number): number {
  return new DataView(wav.buffer, wav.byteOffset, wav.byteLength).getUint16(offset, true);
}

test('THE SAMPLE RATE IS WRITTEN WHERE A DECODER LOOKS FOR IT', () => {
  // The field the whole file exists for. If this is wrong the audio plays at
  // the wrong speed and the answer comes back confident and wrong.
  const wav = encodeWav(pcm(320), CAPTURE_RATE);
  assert.equal(u32(wav, 24), CAPTURE_RATE);
});

test('a header is exactly 44 bytes and the samples follow it untouched', () => {
  const samples = pcm(640);
  const wav = encodeWav(samples, CAPTURE_RATE);
  assert.equal(wav.byteLength, WAV_HEADER_BYTES + samples.byteLength);
  assert.deepEqual(wav.subarray(WAV_HEADER_BYTES), samples, 'audio must not be altered');
});

test('the RIFF/WAVE/fmt/data tags are at their fixed offsets', () => {
  const wav = encodeWav(pcm(64), CAPTURE_RATE);
  assert.equal(tag(wav, 0), 'RIFF');
  assert.equal(tag(wav, 8), 'WAVE');
  assert.equal(tag(wav, 12), 'fmt ', 'note the trailing space — the tag is 4 bytes');
  assert.equal(tag(wav, 36), 'data');
});

test('RIFF size counts everything AFTER that field, not the whole file', () => {
  // The classic off-by-eight. A decoder that trusts it reads past the end or
  // truncates the last samples — either way the tail of the command is lost,
  // and the tail is where the artist name is.
  const samples = pcm(1000);
  const wav = encodeWav(samples, CAPTURE_RATE);
  assert.equal(u32(wav, 4), wav.byteLength - 8);
  assert.equal(u32(wav, 4), 36 + samples.byteLength);
});

test('the data chunk length is the PCM length, excluding the header', () => {
  const samples = pcm(888);
  assert.equal(u32(encodeWav(samples, CAPTURE_RATE), 40), samples.byteLength);
});

test('the format block describes 16-bit mono PCM', () => {
  const wav = encodeWav(pcm(64), CAPTURE_RATE);
  assert.equal(u32(wav, 16), 16, 'PCM fmt chunk size');
  assert.equal(u16(wav, 20), 1, 'format 1 = uncompressed');
  assert.equal(u16(wav, 22), 1, 'mono');
  assert.equal(u16(wav, 34), 16, 'bits per sample');
});

test('byte rate and block align agree with the other fields', () => {
  // Derived values. A decoder may use these INSTEAD of recomputing, so a
  // disagreement produces the same wrong-speed failure as a wrong rate.
  const wav = encodeWav(pcm(64), CAPTURE_RATE);
  const blockAlign = u16(wav, 32);
  assert.equal(blockAlign, 2, 'mono 16-bit is 2 bytes per frame');
  assert.equal(u32(wav, 28), CAPTURE_RATE * blockAlign);
});

test('a non-capture rate is carried through, not silently normalised', () => {
  // Android hands back 44.1 kHz contexts regardless of what was requested. The
  // encoder must record what it was GIVEN — quietly rewriting it to 16 kHz is
  // how the samples and the header come to disagree.
  assert.equal(u32(encodeWav(pcm(64), 44_100), 24), 44_100);
});

test('AN IMPLAUSIBLE RATE THROWS INSTEAD OF SHIPPING A BROKEN HEADER', () => {
  // `ctx.sampleRate` reads 0 on a closed AudioContext. Encoding that produces
  // a file every decoder rejects, arriving as an opaque server-side failure.
  // Failing here names the cause.
  for (const bad of [0, -1, NaN, Infinity]) {
    assert.throws(() => encodeWav(pcm(64), bad), RangeError, `rate ${bad} must throw`);
  }
});

test('an empty capture still produces a valid, self-consistent header', () => {
  const wav = encodeWav(new Uint8Array(0), CAPTURE_RATE);
  assert.equal(wav.byteLength, WAV_HEADER_BYTES);
  assert.equal(u32(wav, 40), 0);
  assert.equal(u32(wav, 4), 36);
});

test('BASE64 SURVIVES A FULL-LENGTH UTTERANCE', () => {
  // THE crash the chunking exists for. `String.fromCharCode(...bytes)` spreads
  // every byte into an argument list; 12 s of 16 kHz PCM16 is ~384,000 of them,
  // past the engine's limit. It throws on the longest commands only — the ones
  // most worth getting right — and passes every short test phrase.
  const twelveSeconds = new Uint8Array(12 * 16_000 * 2);
  const encoded = toBase64(twelveSeconds);
  assert.equal(encoded.length, Math.ceil(twelveSeconds.byteLength / 3) * 4);
});

test('base64 round-trips byte for byte', () => {
  const bytes = pcm(5_000);
  const decoded = Uint8Array.from(atob(toBase64(bytes)), (c) => c.charCodeAt(0));
  assert.deepEqual(decoded, bytes);
});

test('the encoded utterance fits the server cap', () => {
  // MAX_AUDIO_BASE64_LEN is 800_000 on the server. A 12 s capture must fit or
  // the longest real command is rejected as too large.
  const wav = encodeWav(new Uint8Array(12 * 16_000 * 2), CAPTURE_RATE);
  assert.ok(toBase64(wav).length < 800_000, 'a full-length command must be sendable');
});

test('THE CALL SITE PASSES THE WORKLET RATE, NOT THE CONTEXT RATE', () => {
  // THE BUG THIS EXISTS FOR, and the reason it is a source-reading test: every
  // assertion above passed while voice was silently broken on real devices,
  // because the encoder was correct and its CALLER was not.
  //
  // `AmbientClient` used to pass `ctx.sampleRate`. That is the rate going INTO
  // the worklet; the worklet decimates everything to its own 16 kHz. On the
  // 44.1 kHz contexts Android commonly returns, the header therefore claimed
  // 44100 for 16 kHz samples — audio 2.76x too fast. The model heard chipmunks,
  // returned `addressed: false`, and the command vanished with no error and a
  // log line identical to ordinary overheard speech.
  const client = readFileSync(new URL('./AmbientClient.ts', import.meta.url), 'utf8');
  const worklet = readFileSync(
    new URL('../../../public-web/audio/downsample-processor.js', import.meta.url),
    'utf8',
  );

  // The worklet's own constant is the source of truth.
  const target = Number(/TARGET_SAMPLE_RATE\s*=\s*([\d_]+)/.exec(worklet)?.[1]?.replace(/_/g, ''));
  assert.equal(target, 16_000, 'precondition: the worklet decimates to 16 kHz');

  const declared = Number(
    /WORKLET_OUTPUT_RATE\s*=\s*([\d_]+)/.exec(client)?.[1]?.replace(/_/g, ''),
  );
  assert.equal(declared, target, 'the client constant must match the worklet it describes');

  const call = /encodeWav\(([^)]*)\)/.exec(client)?.[1] ?? '';
  assert.ok(call.includes('WORKLET_OUTPUT_RATE'), `encodeWav must be given the worklet rate, got: ${call}`);
  assert.ok(
    !/sampleRate/.test(call),
    'passing any context sampleRate here is the 2.76x bug — the context rate is the INPUT rate',
  );
});
