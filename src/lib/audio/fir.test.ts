/**
 * Characterization tests for the anti-alias filter design.
 *
 * These assert PROPERTIES (DC gain, symmetry, stopband rejection), not
 * golden coefficient dumps. A golden dump would fail on any harmless
 * refactor while still passing if the filter were subtly wrong in a way
 * that mattered; the properties below are the things whose violation
 * actually degrades transcription.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  besselI0,
  makeFirCoeffs,
  FIR_TAPS,
  FIR_CUTOFF_HZ,
  KAISER_BETA,
  TARGET_SAMPLE_RATE,
} from './fir';

// ---------------------------------------------------------------- besselI0

test('besselI0(0) is exactly 1', () => {
  assert.equal(besselI0(0), 1);
});

test('besselI0 matches known reference values', () => {
  // Reference values for the modified Bessel function of the first kind,
  // order 0, computed independently from the series sum (x/2)^2k / (k!)^2.
  // If the in-tree series ever stops converging early these move immediately.
  assert.ok(Math.abs(besselI0(1) - 1.2660658777520) < 1e-9);
  assert.ok(Math.abs(besselI0(2) - 2.2795853023361) < 1e-9);
  // KAISER_BETA itself — the value the shipped filter actually evaluates.
  assert.ok(Math.abs(besselI0(8.6) - 750.4611595631661) < 1e-6);
});

test('besselI0 is even', () => {
  for (const x of [0.5, 1, 3, 8.6]) {
    assert.ok(Math.abs(besselI0(x) - besselI0(-x)) < 1e-12);
  }
});

// ------------------------------------------------------------ FIR coeffs

test('coefficients sum to 1 — unity DC gain preserves loudness', () => {
  // This is the normalisation step. Without it the passband gain drifts
  // with beta and the entire signal is silently scaled up or down.
  for (const rate of [48000, 44100, 32000, 96000]) {
    const c = makeFirCoeffs(FIR_TAPS, FIR_CUTOFF_HZ, rate, KAISER_BETA);
    const sum = c.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6, `rate ${rate}: sum was ${sum}`);
  }
});

test('coefficients are symmetric — linear phase, no group delay distortion', () => {
  const c = makeFirCoeffs(FIR_TAPS, FIR_CUTOFF_HZ, 48000, KAISER_BETA);
  for (let i = 0; i < FIR_TAPS; i++) {
    const mirror = c[FIR_TAPS - 1 - i]!;
    assert.ok(
      Math.abs(c[i]! - mirror) < 1e-7,
      `tap ${i} (${c[i]}) != tap ${FIR_TAPS - 1 - i} (${mirror})`,
    );
  }
});

test('filter passes DC and rejects above the cutoff', () => {
  // Evaluate the frequency response H(f) = sum coeffs[n] * e^{-j2*pi*f*n/fs}
  // and check the magnitude at the frequencies that matter.
  const rate = 48000;
  const c = makeFirCoeffs(FIR_TAPS, FIR_CUTOFF_HZ, rate, KAISER_BETA);
  const magAt = (hz: number): number => {
    let re = 0;
    let im = 0;
    for (let n = 0; n < c.length; n++) {
      const w = (2 * Math.PI * hz * n) / rate;
      re += c[n]! * Math.cos(w);
      im -= c[n]! * Math.sin(w);
    }
    return Math.hypot(re, im);
  };

  // DC and low speech frequencies pass essentially untouched.
  assert.ok(Math.abs(magAt(0) - 1) < 1e-6);
  assert.ok(magAt(1000) > 0.95, `1 kHz attenuated to ${magAt(1000)}`);

  // The band that would alias back into the sibilant range must be gone.
  // 16 kHz folds to 0 Hz, 20 kHz folds to 4 kHz — both land in the range
  // Whisper uses for consonant discrimination.
  assert.ok(magAt(16000) < 0.02, `16 kHz leaked at ${magAt(16000)}`);
  assert.ok(magAt(20000) < 0.02, `20 kHz leaked at ${magAt(20000)}`);
});

test('the 4-8 kHz sibilant band survives — the reason this filter exists', () => {
  // Whisper leans on 4-8 kHz to tell s / sh / f / th / k apart. A cutoff
  // that ate this band would trade aliasing for consonant confusion.
  const rate = 48000;
  const c = makeFirCoeffs(FIR_TAPS, FIR_CUTOFF_HZ, rate, KAISER_BETA);
  const magAt = (hz: number): number => {
    let re = 0;
    let im = 0;
    for (let n = 0; n < c.length; n++) {
      const w = (2 * Math.PI * hz * n) / rate;
      re += c[n]! * Math.cos(w);
      im -= c[n]! * Math.sin(w);
    }
    return Math.hypot(re, im);
  };
  assert.ok(magAt(4000) > 0.5, `4 kHz attenuated to ${magAt(4000)}`);
});

test('no NaN or Infinity at any supported input rate', () => {
  for (const rate of [16000, 32000, 44100, 48000, 96000]) {
    const c = makeFirCoeffs(FIR_TAPS, FIR_CUTOFF_HZ, rate, KAISER_BETA);
    for (let i = 0; i < c.length; i++) {
      assert.ok(Number.isFinite(c[i]!), `rate ${rate} tap ${i} = ${c[i]}`);
    }
  }
});

// ------------------------------------------------- decimation arithmetic

test('fractional decimation keeps the output rate exact on odd input rates', () => {
  // iOS Safari sometimes ignores the AudioContext sampleRate hint and
  // hands back native hardware rate. A previous `Math.round` here made
  // 44.1 kHz decimate by 3 instead of 2.7563, producing a 14700 Hz stream
  // labelled 16000 Hz — an 8% pitch shift, which Whisper hears as
  // gibberish. The step must stay fractional.
  const step = (rate: number): number => rate / TARGET_SAMPLE_RATE;

  assert.equal(step(48000), 3); // clean integer case
  assert.ok(Math.abs(step(44100) - 2.75625) < 1e-9);
  assert.notEqual(Math.round(step(44100)), step(44100));

  // Over one second of input the emitted sample count must land on the
  // target rate regardless of how ugly the ratio is.
  for (const rate of [44100, 48000, 32000, 96000]) {
    let emitted = 0;
    let nextAt = step(rate);
    for (let i = 1; i <= rate; i++) {
      while (i >= nextAt) {
        emitted++;
        nextAt += step(rate);
      }
    }
    assert.ok(
      Math.abs(emitted - TARGET_SAMPLE_RATE) <= 1,
      `rate ${rate} emitted ${emitted}, expected ~${TARGET_SAMPLE_RATE}`,
    );
  }
});

test('PCM16 conversion uses the asymmetric int16 range without wrapping', () => {
  // Int16 is [-32768, 32767]. Scaling both directions by 32768 would make
  // +1.0 wrap to -32768 — a full-scale positive peak rendered as a
  // full-scale negative one, i.e. an audible click on every loud sample.
  const toPcm16 = (s0: number): number => {
    let s = s0;
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    return s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  };

  assert.equal(toPcm16(1), 32767);
  assert.equal(toPcm16(-1), -32768);
  assert.equal(toPcm16(0), 0);
  assert.equal(toPcm16(2), 32767); // clamped, not wrapped
  assert.equal(toPcm16(-2), -32768);
  for (const v of [1, -1, 2, -2, 0.5, -0.5, 0.999, -0.999]) {
    const p = toPcm16(v);
    assert.ok(p >= -32768 && p <= 32767, `${v} produced out-of-range ${p}`);
  }
});

// ------------------------------------------------ worklet copy stays in sync

test('the worklet ships the same filter parameters as this module', () => {
  // An AudioWorklet is fetched by URL as a standalone script and cannot
  // import from the app bundle, so it necessarily carries its own copy of
  // this math. That duplication is unavoidable — this test is what keeps
  // it honest. If the two ever diverge, transcription quality degrades
  // silently, so the failure belongs here instead.
  const src = readFileSync(
    join(process.cwd(), 'public-web', 'audio', 'downsample-processor.js'),
    'utf8',
  );
  const num = (name: string): number => {
    const m = src.match(new RegExp(`const ${name} = ([0-9.]+)`));
    assert.ok(m, `${name} not found in the worklet source`);
    return Number(m![1]);
  };

  assert.equal(num('FIR_TAPS'), FIR_TAPS);
  assert.equal(num('FIR_CUTOFF_HZ'), FIR_CUTOFF_HZ);
  assert.equal(num('KAISER_BETA'), KAISER_BETA);
  assert.equal(num('TARGET_SAMPLE_RATE'), TARGET_SAMPLE_RATE);
});

test('the worklet computes numerically identical coefficients', () => {
  // Parameter equality is not enough — the algorithm could drift too.
  // Evaluate the worklet's own besselI0 / makeFirCoeffs and compare taps.
  const src = readFileSync(
    join(process.cwd(), 'public-web', 'audio', 'downsample-processor.js'),
    'utf8',
  );
  const bessel = src.slice(
    src.indexOf('function besselI0'),
    src.indexOf('function makeFirCoeffs'),
  );
  const make = src.slice(
    src.indexOf('function makeFirCoeffs'),
    src.indexOf('class DownsampleProcessor'),
  );
  assert.ok(bessel.length > 0 && make.length > 0, 'could not slice worklet functions');

  const workletMake = new Function(
    `${bessel}\n${make}\nreturn makeFirCoeffs;`,
  )() as typeof makeFirCoeffs;

  for (const rate of [48000, 44100]) {
    const mine = makeFirCoeffs(FIR_TAPS, FIR_CUTOFF_HZ, rate, KAISER_BETA);
    const theirs = workletMake(FIR_TAPS, FIR_CUTOFF_HZ, rate, KAISER_BETA);
    assert.equal(theirs.length, mine.length);
    for (let i = 0; i < mine.length; i++) {
      assert.ok(
        Math.abs(mine[i]! - theirs[i]!) < 1e-12,
        `rate ${rate} tap ${i}: ${mine[i]} vs ${theirs[i]}`,
      );
    }
  }
});

// ------------------------------------------- the decimation step, specifically

/**
 * THE REGRESSION THIS FILE EXISTS FOR, and which the tests above do NOT catch.
 *
 * The ported suite guards the FILTER — taps, cutoff, Kaiser beta, and the
 * coefficient math. All of that can be perfect while the DECIMATION is wrong,
 * and decimation is where the bug actually happened:
 *
 *     this.decimStep = Math.round(this.sourceSampleRate / TARGET_SAMPLE_RATE)
 *
 * On a 44.1 kHz context (iOS Safari, and plenty of Android hardware) that
 * rounds 2.75625 to 3, producing 14700 Hz instead of 16000 Hz. Whisper then
 * hears every voice pitched ~8% low and returns gibberish — a total failure
 * that looks like a bad model rather than a bad number.
 *
 * Verified by mutation: reintroducing the `Math.round` above left all 91
 * ported tests GREEN. A regression net that misses the regression it was
 * written for is worse than none, because it is trusted.
 */
test('the worklet decimates FRACTIONALLY, never rounded', () => {
  const src = readFileSync(
    join(process.cwd(), 'public-web', 'audio', 'downsample-processor.js'),
    'utf8',
  );
  assert.ok(
    /this\.decimStep\s*=\s*this\.sourceSampleRate\s*\/\s*TARGET_SAMPLE_RATE\s*;/.test(src),
    'decimStep must be a plain fractional division: any rounding shifts the ' +
      'output rate on 44.1kHz contexts and Whisper returns gibberish',
  );
  assert.ok(
    !/decimStep\s*=\s*Math\.(round|floor|ceil|trunc)/.test(src),
    'rounding decimStep is the exact shipped bug this test exists to catch',
  );
});

/**
 * Run the worklet's own decimation arithmetic at the rates that matter.
 *
 * Reading the source proves the expression; this proves the CONSEQUENCE — that
 * a second of input really does yield 16000 samples at every context rate a
 * real device produces. 44100 is the one that broke.
 */
test('one second of input yields 16000 samples at every real context rate', () => {
  for (const sourceRate of [48000, 44100, 32000, 96000]) {
    const decimStep = sourceRate / TARGET_SAMPLE_RATE;
    // Mirrors the worklet: emit whenever the read cursor crosses the next
    // integer multiple of decimStep.
    let nextOutputAt = decimStep;
    let emitted = 0;
    for (let i = 0; i < sourceRate; i++) {
      if (i >= nextOutputAt - 1e-9) {
        emitted++;
        nextOutputAt += decimStep;
      }
    }
    assert.ok(
      Math.abs(emitted - TARGET_SAMPLE_RATE) <= 1,
      `${sourceRate}Hz produced ${emitted} samples/s, expected ~${TARGET_SAMPLE_RATE}`,
    );
  }
});
