/**
 * The level meter has to prove the microphone is alive.
 *
 * These tests exist because the alternative — a pulse on a timer — looks
 * exactly the same whether the mic works or not, and "looks fine, does
 * nothing" is the failure this whole effort is fixing.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ATTACK_MS,
  CEIL_DB,
  FLOOR_DB,
  NO_AUDIO_AFTER_MS,
  RELEASE_MS,
  SILENCE_DB,
  SILENT_DB,
  dbToLevel,
  initialLevelState,
  isNoAudio,
  levelBucket,
  pushFrame,
  rmsDb,
  smoothLevel,
} from './micLevel';

/** A frame of constant-amplitude PCM16, `amp` in 0..1 of full scale. */
function tone(amp: number, samples = 1600): Uint8Array {
  const pcm = new Int16Array(samples);
  // A square wave: every sample is at the peak, so RMS == amplitude exactly
  // and the expected dB is arithmetic rather than an approximation.
  for (let i = 0; i < samples; i++) pcm[i] = Math.round(amp * 32767) * (i % 2 ? -1 : 1);
  return new Uint8Array(pcm.buffer);
}

test('full scale is 0 dBFS and silence is finite', () => {
  assert.ok(Math.abs(rmsDb(tone(1))) < 0.01, 'full scale ≈ 0 dBFS');
  assert.equal(rmsDb(tone(0)), SILENT_DB, 'digital silence is finite, never -Infinity');
  assert.equal(rmsDb(new Uint8Array(0)), SILENT_DB, 'an empty frame must not produce NaN');
});

test('A DEAD MICROPHONE MEASURES AS SILENT', () => {
  // REGRESSION. `rmsDb` used to clamp digital silence to `FLOOR_DB` (-60),
  // which is ABOVE the -65 silence gate — so a completely dead mic measured as
  // louder than the threshold for being dead, and the no-audio warning could
  // never fire. The exact bug this feature exists to report, reproduced inside
  // the detector itself.
  //
  // `FLOOR_DB` is a DISPLAY bound and must never decide a measurement.
  assert.ok(
    SILENT_DB < SILENCE_DB,
    `silence (${SILENT_DB}) must read below the gate (${SILENCE_DB})`,
  );
  assert.ok(rmsDb(tone(0)) <= SILENCE_DB, 'a dead frame must trip the silence gate');
});

test('halving the amplitude costs about 6 dB', () => {
  // The sanity check on the whole dB conversion: 20*log10(0.5) = -6.02.
  const full = rmsDb(tone(1));
  const half = rmsDb(tone(0.5));
  assert.ok(Math.abs(full - half - 6.02) < 0.05, `expected ~6dB apart, got ${full - half}`);
});

test('a silent buffer never yields NaN or -Infinity', () => {
  // log10(0) is -Infinity, which would propagate through smoothing and put the
  // meter into a permanently broken state. This is the guard for that.
  const db = rmsDb(tone(0));
  assert.ok(Number.isFinite(db));
  assert.ok(Number.isFinite(dbToLevel(db)));
  assert.equal(dbToLevel(Number.NEGATIVE_INFINITY), 0);
  assert.equal(dbToLevel(Number.NaN), 0);
});

test('SPEECH IS VISIBLE — the reason the scale is logarithmic', () => {
  // The point of the whole file. Speech into a phone lands near -30 dBFS.
  // On a linear 0..1 RMS scale that is 0.03 — visually indistinguishable from
  // silence, the classic meter that "barely moves" when someone talks.
  const speechRms = Math.pow(10, -30 / 20); // ≈ 0.0316
  assert.ok(speechRms < 0.04, 'precondition: linear RMS for speech is tiny');

  const level = dbToLevel(-30);
  assert.ok(
    level > 0.5,
    `speech must drive the meter past halfway, got ${level.toFixed(2)}`,
  );
});

test('the display range clamps at both ends', () => {
  assert.equal(dbToLevel(FLOOR_DB), 0);
  assert.equal(dbToLevel(FLOOR_DB - 20), 0, 'below the floor stays at zero');
  assert.equal(dbToLevel(CEIL_DB), 1);
  assert.equal(dbToLevel(0), 1, 'full scale does not overshoot 1');
});

test('the meter rises faster than it falls', () => {
  // Asymmetric ballistics. Symmetric smoothing either judders on every
  // syllable or visibly lags the voice.
  const rise = smoothLevel(0, 1, 50);
  const fall = 1 - smoothLevel(1, 0, 50);
  assert.ok(rise > fall, `attack ${rise.toFixed(3)} must exceed release ${fall.toFixed(3)}`);
  assert.ok(ATTACK_MS < RELEASE_MS, 'the constants themselves must be asymmetric');
});

test('smoothing is frame-rate independent', () => {
  // One 100ms step must land in the same place as ten 10ms steps, or the
  // meter behaves differently on a device with a different buffer size.
  const oneBig = smoothLevel(0, 1, 100);
  let many = 0;
  for (let i = 0; i < 10; i++) many = smoothLevel(many, 1, 10);
  assert.ok(Math.abs(oneBig - many) < 0.01, `${oneBig} vs ${many}`);
});

test('one time constant covers ~63% of the distance', () => {
  // Pins the exponential to its definition; a linear lerp would give 100%.
  const after = smoothLevel(0, 1, ATTACK_MS, ATTACK_MS, RELEASE_MS);
  assert.ok(Math.abs(after - 0.632) < 0.01, `expected ~0.632, got ${after.toFixed(3)}`);
});

test('WARMING: no frame means no audio yet', () => {
  // The gate that stops the UI claiming to listen while the stream is still
  // opening — the window in which the first word gets eaten.
  const s = initialLevelState();
  assert.equal(s.gotAudio, false);
  assert.equal(pushFrame(s, tone(0), 100).gotAudio, true, 'even a SILENT frame counts');
});

test('NO ROOM IS EVER CALLED A BROKEN MICROPHONE', () => {
  // The false-positive that would destroy trust in the warning. Documented
  // room tone runs -60 to -45 dBFS, so the whole band is swept — plus -70 and
  // -80, which a good mic in a treated room or an aggressive noise suppressor
  // genuinely produces.
  //
  // This caught a real bug: the gate was -65 dBFS, leaving 5 dB of margin
  // against the documented band, so a quiet room would have been told to check
  // whether the mic was muted while it was working perfectly.
  for (const roomDb of [-45, -50, -55, -60, -65, -70, -80]) {
    const roomTone = tone(Math.pow(10, roomDb / 20));
    let s = initialLevelState();
    for (let i = 0; i < 60; i++) s = pushFrame(s, roomTone, 100); // 6 seconds
    assert.equal(
      isNoAudio(s),
      false,
      `a room at ${roomDb} dBFS is alive and must never be reported as deaf`,
    );
  }
});

test('the gate sits well clear of any live microphone', () => {
  // Stated as an invariant so a future tweak cannot quietly walk the gate back
  // up into the room-tone band.
  assert.ok(
    SILENCE_DB < -85,
    `the silence gate (${SILENCE_DB}) must sit far below room tone (-60..-45)`,
  );
});

test('a dead microphone is reported after about three seconds', () => {
  const dead = tone(0);
  let s = initialLevelState();
  for (let i = 0; i < NO_AUDIO_AFTER_MS / 100 - 1; i++) s = pushFrame(s, dead, 100);
  assert.equal(isNoAudio(s), false, 'must not fire early — pauses between sentences');

  s = pushFrame(s, dead, 100);
  assert.equal(isNoAudio(s), true);
});

test('one real sound resets the silence timer', () => {
  // Otherwise the warning appears mid-conversation, after the user has
  // already proved the mic works.
  let s = initialLevelState();
  for (let i = 0; i < 25; i++) s = pushFrame(s, tone(0), 100);
  s = pushFrame(s, tone(0.3), 100);
  assert.equal(s.silentMs, 0);
  assert.equal(isNoAudio(s), false);
});

test('silence is measured on the raw level, not the smoothed one', () => {
  // The release curve keeps the DISPLAY alive for a while after a real sound.
  // Measuring silence against it would restart the timer on the decay, so a
  // mic that died mid-sentence would never be reported.
  let s = initialLevelState();
  s = pushFrame(s, tone(0.5), 100);
  assert.ok(s.level > 0.5, 'precondition: the display is lit');

  for (let i = 0; i < NO_AUDIO_AFTER_MS / 100; i++) s = pushFrame(s, tone(0), 100);
  assert.equal(isNoAudio(s), true, 'the timer ran despite the decaying display');
});

test('buckets are stable so nothing updates at frame rate', () => {
  assert.equal(levelBucket(0), 'silent');
  assert.equal(levelBucket(0.2), 'quiet');
  assert.equal(levelBucket(0.9), 'speech');
  // Speech at -30 dBFS must land in the loudest bucket, or "hearing you"
  // never renders differently from "listening" — the state collapse that made
  // a dead mic look identical to a working one.
  assert.equal(levelBucket(dbToLevel(-30)), 'speech');
});
