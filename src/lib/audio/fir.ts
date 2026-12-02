/**
 * The anti-alias filter design used by the downsample worklet.
 *
 * This math lives here, separate from `public/audio/downsample-processor.js`,
 * for one reason: the worklet file calls `registerProcessor` at module scope
 * and references the AudioWorkletGlobalScope `sampleRate` binding, so it
 * cannot be imported by a test — or by anything else — outside an
 * AudioWorklet. The coefficient design is pure arithmetic and is the single
 * most algorithmically risky piece of the capture path, so it is extracted
 * here where it can be verified.
 *
 * The worklet keeps its own copy of these two functions on purpose. An
 * AudioWorklet module is fetched by URL as a standalone script and cannot
 * import from the app bundle, so a shared import is not physically possible.
 * `fir.test.ts` guards the duplication by parsing the worklet source and
 * asserting the two implementations agree numerically — if they drift, the
 * test fails rather than the audio silently degrading.
 *
 * Why band-limited resampling at all: a naive linear-interpolation
 * downsample folds 8–24 kHz aliasing energy back into the 0–8 kHz range that
 * Whisper consumes — directly into the 4–8 kHz sibilant band it relies on to
 * tell s / sh / f / th / k apart. The audible symptom is not noise, it is
 * consonant confusion in the transcript.
 */

/** Modified Bessel function of the first kind, order 0. Series form
 *  converges quickly for the |x| values the Kaiser window hits. */
export function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 25; k++) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

/**
 * Kaiser-windowed sinc low-pass FIR, normalised to unity DC gain.
 *
 * The normalisation is what preserves loudness: without it the filter's
 * passband gain drifts with `beta` and the whole signal is quietly scaled.
 */
export function makeFirCoeffs(
  numTaps: number,
  cutoffHz: number,
  sourceSampleRate: number,
  beta: number,
): Float32Array {
  const fc = cutoffHz / sourceSampleRate; // normalized
  const M = numTaps - 1;
  const i0Beta = besselI0(beta);
  const coeffs = new Float32Array(numTaps);
  let sum = 0;
  for (let n = 0; n < numTaps; n++) {
    // Kaiser window
    const ratio = (2 * n / M) - 1;
    const w = besselI0(beta * Math.sqrt(Math.max(0, 1 - ratio * ratio))) / i0Beta;
    // Ideal sinc LPF, shifted to (M/2) for causality
    const t = 2 * fc * (n - M / 2);
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    coeffs[n] = 2 * fc * sinc * w;
    sum += coeffs[n];
  }
  // Normalize so DC gain = 1.0 (preserves loudness).
  for (let n = 0; n < numTaps; n++) coeffs[n] /= sum;
  return coeffs;
}

/** Filter parameters the worklet ships with. Duplicated in
 *  `public/audio/downsample-processor.js`; `fir.test.ts` asserts they match. */
export const FIR_TAPS = 32;
export const FIR_CUTOFF_HZ = 7500; // < Nyquist of the 16 kHz output (8 kHz)
export const KAISER_BETA = 8.6; // ~80 dB stopband attenuation
export const TARGET_SAMPLE_RATE = 16000;
