/**
 * AudioWorkletProcessor — downsample 48 kHz Float32 mono mic input to
 * 16 kHz mono PCM16, batch into ~100 ms chunks, post to main thread.
 *
 * THIS FILE IS THE RUNTIME AUDIO PATH. An AudioWorklet module is fetched
 * by URL as a standalone script and cannot import from the app bundle, so
 * it is served from public/ and necessarily carries its own copy of the
 * filter design below.
 *
 * The same math is mirrored in src/features/live-audio/fir.ts, where it
 * can actually be imported and tested — this file calls registerProcessor
 * at module scope and reads the AudioWorkletGlobalScope `sampleRate`
 * binding, so it cannot be loaded outside a worklet.
 *
 * That duplication is unavoidable, but it is not unguarded:
 * fir.test.ts parses this file and asserts both implementations produce
 * numerically identical coefficients. If you edit the filter here, edit
 * fir.ts too — the test will tell you if you forget.
 *
 * Resampling: 32-tap Kaiser-windowed sinc FIR low-pass filter at
 * fc = 7500 Hz, then 3:1 decimation. The naive linear-interp approach
 * we used before would fold 8–24 kHz aliasing energy back into the
 * 0–8 kHz Whisper input range — directly into the 4–8 kHz sibilant
 * band Whisper relies on for English consonant discrimination
 * (s, sh, f, th, k). The carelesswhisper.app write-up is unambiguous
 * on the mechanism, and AssemblyAI / OpenAI Whisper guides converge
 * on band-limited resampling as the production-correct choice.
 *
 * 32 taps × 1600 outputs/sec ≈ 51 K multiply-adds/sec — negligible
 * CPU. Coefficients are precomputed at construction time so the hot
 * `process()` path is a tight convolve + decimate loop.
 */

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_INTERVAL_MS = 100;
const CHUNK_SAMPLES = (TARGET_SAMPLE_RATE * CHUNK_INTERVAL_MS) / 1000;

// Anti-alias filter parameters.
const FIR_TAPS = 32;
const FIR_CUTOFF_HZ = 7500; // < Nyquist of 16 kHz output (8 kHz)
const KAISER_BETA = 8.6;    // ~80 dB stopband attenuation

// Modified Bessel function of the first kind, order 0. Series form
// converges quickly for the |x| values we hit (β·sqrt(...) ≤ KAISER_BETA).
function besselI0(x) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 25; k++) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

function makeFirCoeffs(numTaps, cutoffHz, sourceSampleRate, beta) {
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

class DownsampleProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sourceSampleRate = sampleRate;
    // Fractional decimation step. For 48 kHz input this is exactly 3.0
    // (clean integer). For 44.1 kHz (iOS Safari sometimes ignores the
    // AudioContext sampleRate hint and falls back to native hardware
    // rate) this is 2.7563 — and the previous `Math.round` made the
    // output rate 14700 Hz instead of 16000 Hz, shifting Whisper's
    // perceived pitch by 8% and producing gibberish. Using the
    // fractional step + nearest-sample FIR keeps the output rate
    // exactly correct on any input rate ≥ 32 kHz; the worst-case
    // sample-position error is half an input sample (~11 µs at 48 kHz)
    // — well below the 32-tap Kaiser passband transition.
    this.decimStep = this.sourceSampleRate / TARGET_SAMPLE_RATE;
    this.coeffs = makeFirCoeffs(
      FIR_TAPS,
      FIR_CUTOFF_HZ,
      this.sourceSampleRate,
      KAISER_BETA,
    );
    // Ring buffer of the most recent FIR_TAPS source samples. Sized
    // 2× to avoid wraparound checks in the inner loop.
    this.ring = new Float32Array(FIR_TAPS * 2);
    this.ringIdx = 0; // index of NEXT write slot
    this.ringPrimed = 0; // how many samples written total, capped at FIR_TAPS
    // Fractional cursor — counts up by 1 per input sample; emits an
    // output every time it crosses an integer multiple of decimStep.
    this.fracCursor = 0;
    this.nextOutputAt = this.decimStep;
    this.downsampledBuffer = new Float32Array(0);
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    // Mix all input channels to mono. Microphone capture is always mono
    // (we request channelCount=1), but tab audio via getDisplayMedia is
    // commonly stereo (Zoom/Meet often put each party in a different
    // channel). Previously we only read channel 0 → right-side speaker
    // was silently dropped. Averaging preserves every speaker's energy.
    const numChannels = input.length;
    const ch0 = input[0];
    if (!ch0 || ch0.length === 0) return true;
    const frameLen = ch0.length;
    const N = FIR_TAPS;
    const coeffs = this.coeffs;
    const ring = this.ring;

    // Process each input sample: push into ring, emit output every
    // time the fractional cursor crosses decimStep.
    const outChunk = new Float32Array(Math.ceil(frameLen / this.decimStep) + 2);
    let outLen = 0;
    for (let i = 0; i < frameLen; i++) {
      // Mono mix-down — average all channels at this sample position.
      let mono = ch0[i];
      for (let c = 1; c < numChannels; c++) {
        const chan = input[c];
        if (chan && chan.length > i) mono += chan[i];
      }
      if (numChannels > 1) mono /= numChannels;

      ring[this.ringIdx] = mono;
      ring[this.ringIdx + N] = mono; // mirror for wrap-free read
      this.ringIdx = (this.ringIdx + 1) % N;
      if (this.ringPrimed < N) this.ringPrimed++;
      this.fracCursor++;
      while (this.fracCursor >= this.nextOutputAt) {
        if (this.ringPrimed >= N) {
          // Convolution: y = sum_{k=0}^{N-1} coeffs[k] * x[t - k]
          // The most-recent sample sits at ring[ringIdx - 1 + N] (mirror),
          // and stepping backwards across N indices is contiguous thanks
          // to the mirrored slot.
          const tail = this.ringIdx + N - 1; // most recent
          let acc = 0;
          for (let k = 0; k < N; k++) acc += coeffs[k] * ring[tail - k];
          outChunk[outLen++] = acc;
        }
        this.nextOutputAt += this.decimStep;
      }
    }

    if (outLen === 0) return true;

    // Append to the 100 ms chunk accumulator.
    const next = new Float32Array(this.downsampledBuffer.length + outLen);
    next.set(this.downsampledBuffer, 0);
    next.set(outChunk.subarray(0, outLen), this.downsampledBuffer.length);
    this.downsampledBuffer = next;

    while (this.downsampledBuffer.length >= CHUNK_SAMPLES) {
      const chunk = this.downsampledBuffer.subarray(0, CHUNK_SAMPLES);
      this.downsampledBuffer = this.downsampledBuffer.slice(CHUNK_SAMPLES);

      const pcm16 = new Int16Array(chunk.length);
      for (let i = 0; i < chunk.length; i++) {
        let s = chunk[i];
        if (s > 1) s = 1;
        else if (s < -1) s = -1;
        pcm16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      }
      this.port.postMessage({ pcm16: pcm16.buffer }, [pcm16.buffer]);
    }

    return true;
  }
}

registerProcessor('hearqa-downsample', DownsampleProcessor);
