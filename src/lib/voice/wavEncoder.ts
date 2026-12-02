/**
 * Wrap raw PCM16 in a WAV container.
 *
 * WHY A CONTAINER AT ALL. The worklet already produces exactly the bytes we
 * want — 16 kHz mono PCM16 — so the audio itself needs no conversion. But raw
 * samples carry no sample rate, and an audio model handed headerless bytes has
 * to be TOLD the rate out of band. Getting that wrong does not fail loudly: the
 * audio plays back at the wrong speed and the model returns a confident,
 * fluent, completely wrong answer. That exact failure has already happened once
 * in this app, from a worklet decimating for 48 kHz against a 44.1 kHz context.
 *
 * A 44-byte header makes the rate travel WITH the samples, so there is one
 * place it can be wrong instead of two places that must agree.
 *
 * The encoder is deliberately the minimum: canonical PCM, no LIST chunk, no
 * fact chunk. Every field is fixed by the format except the two lengths.
 */

/** Bytes in a canonical PCM WAV header. Not a magic number — 12 (RIFF) + 24
 *  (fmt) + 8 (data), and the tests assert on it. */
export const WAV_HEADER_BYTES = 44;

/** Bits per sample. PCM16 is what the worklet emits and what the model wants. */
const BITS_PER_SAMPLE = 16;

/** Mono. A second channel would double the upload for no extra information —
 *  the microphone is one capsule and the model does not localise sound. */
const CHANNELS = 1;

/**
 * Build a WAV file from little-endian PCM16 samples.
 *
 * `sampleRate` is REQUIRED and has no default, on purpose. A default here is
 * the whole bug this file exists to prevent: it would silently paper over a
 * context that came back at an unexpected rate, and the caller — which is the
 * only code that knows the real rate — would never be forced to look.
 */
export function encodeWav(pcm16: Uint8Array, sampleRate: number): Uint8Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`encodeWav: implausible sampleRate ${sampleRate}`);
  }

  const out = new Uint8Array(WAV_HEADER_BYTES + pcm16.byteLength);
  const view = new DataView(out.buffer);
  const blockAlign = (CHANNELS * BITS_PER_SAMPLE) / 8;

  ascii(view, 0, 'RIFF');
  // Everything after this field. Not the file length — a classic off-by-eight.
  view.setUint32(4, 36 + pcm16.byteLength, true);
  ascii(view, 8, 'WAVE');

  ascii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk is 16 bytes
  view.setUint16(20, 1, true); // 1 = uncompressed PCM
  view.setUint16(22, CHANNELS, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);

  ascii(view, 36, 'data');
  view.setUint32(40, pcm16.byteLength, true);

  out.set(pcm16, WAV_HEADER_BYTES);
  return out;
}

/**
 * Base64 for a fetch body.
 *
 * CHUNKED, because the obvious one-liner is a crash. `String.fromCharCode(...
 * bytes)` spreads every byte into an argument list, and 12 seconds of audio is
 * ~384,000 of them — well past the engine's argument limit, so it throws
 * `RangeError: Maximum call stack size exceeded` on exactly the longest and
 * most valuable utterances while working fine on every short test phrase.
 */
export function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function ascii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}
