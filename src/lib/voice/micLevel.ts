/**
 * Turning raw PCM into a number a person can see.
 *
 * WHY THIS IS NOT A DECORATIVE PULSE
 * ==================================
 * A pulse that animates on a timer proves nothing. It looks identical whether
 * the microphone is working, muted at the OS level, or held by another app —
 * which is precisely the failure being fixed: four attempts on a real phone
 * that produced no information at all. An indicator driven by REAL amplitude
 * is the only kind that can tell those apart, and it costs nothing here
 * because `AmbientClient.onPcm` already receives every frame.
 *
 * WHY LOGARITHMIC. Hearing is roughly logarithmic, and speech into a phone
 * sits around -30 dBFS while a quiet room sits near -60 dBFS. On a LINEAR
 * scale (RMS 0..1) that is 0.03 versus 0.001 — both indistinguishable from
 * zero, which is the classic homemade meter that "barely moves" when someone
 * talks. In dB the same span is most of the usable range.
 *
 * Everything here is pure: no AudioContext, no DOM, no timers. The ballistics
 * take an explicit frame duration so the tests state time directly instead of
 * sleeping.
 */

/** Speech is quieter than people expect; this is the floor of the display. */
export const FLOOR_DB = -60;
/** Above this we are at full scale. Normal speech peaks well below 0 dBFS. */
export const CEIL_DB = -20;

/**
 * Below this, the input is DIGITAL silence and the mic is almost certainly
 * muted or dead.
 *
 * WHY THIS IS -90 AND NOT -65
 * ===========================
 * The first version used -65 dBFS, reasoning that a quiet room still has fans
 * and mic self-noise. Measured against the documented range, that was cutting
 * it far too fine: **room tone runs -60 to -45 dBFS**, leaving barely 5 dB of
 * margin. A good microphone in a quiet room — or one behind an aggressive
 * noise suppressor, which `getUserMedia` enables by default — lands below -65
 * and would have been told "check your mic isn't muted" while working
 * perfectly. A false alarm here is worse than no alarm: it teaches the user to
 * distrust the one message that is supposed to explain a real failure.
 *
 * The real signal is sharper than "quiet". A muted or disabled track emits
 * samples that are EXACTLY zero — `MediaStreamTrack.enabled = false` is
 * specified to produce "audio frames in which every sample is 0" — so true
 * silence sits at the `SILENT_DB` sentinel, nowhere near room tone. -90 dBFS
 * is comfortably below anything a live microphone produces and comfortably
 * above the sentinel, so it catches dead capture without ever catching a
 * quiet room.
 *
 * WHY NOT `MediaStreamTrack.muted` INSTEAD: it is unreliable. MDN lists it as
 * "Limited availability", and on Firefox it is permanently `false` regardless
 * of OS mute state (Bugzilla 1739163, still open). Measuring the signal is the
 * only portable detector.
 */
export const SILENCE_DB = -90;

/**
 * How long of uninterrupted near-silence before we say we hear nothing.
 *
 * A natural pause between sentences is comfortably under two seconds, so this
 * must not fire mid-thought. Three seconds is long enough to be sure and short
 * enough to still be useful.
 */
export const NO_AUDIO_AFTER_MS = 3000;

/**
 * Asymmetric smoothing: fast to rise, slow to fall.
 *
 * Symmetric smoothing forces a choice between a meter that judders on every
 * syllable and one that lags visibly behind the voice. Meter ballistics have
 * solved this for decades — attack fast so the response feels immediate, and
 * release slowly so the level rides over the gaps BETWEEN syllables instead of
 * collapsing to zero inside every word.
 */
export const ATTACK_MS = 50;
export const RELEASE_MS = 250;

/**
 * The value returned for a digitally silent frame.
 *
 * MUST SIT BELOW `SILENCE_DB`, and this is not cosmetic. An earlier version
 * returned `FLOOR_DB` (-60) here, which is ABOVE the -65 silence gate — so a
 * completely dead microphone measured as "louder" than the threshold for
 * being dead, and the no-audio warning could never fire at all. The exact
 * class of bug this feature exists to report, reproduced inside the detector.
 *
 * `FLOOR_DB` is a DISPLAY bound; it has no business deciding measurements.
 */
export const SILENT_DB = -120;

/** Root-mean-square of a little-endian PCM16 buffer, as dBFS. */
export function rmsDb(pcm16: Uint8Array): number {
  const samples = pcm16.byteLength >> 1;
  if (samples === 0) return SILENT_DB;

  const view = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  let sum = 0;
  for (let i = 0; i < samples; i++) {
    // 32768 so that full-scale negative maps to exactly -1.
    const s = view.getInt16(i * 2, true) / 32768;
    sum += s * s;
  }
  const rms = Math.sqrt(sum / samples);

  // log10(0) is -Infinity. A digitally silent buffer is a real case — a muted
  // track produces exactly this — and it must return a finite value below the
  // silence gate, not the display floor (see `SILENT_DB`) and not -Infinity,
  // which would poison every downstream number with NaN.
  if (rms <= 0) return SILENT_DB;
  return 20 * Math.log10(rms);
}

/** Map dBFS onto 0..1 for display, clamped at both ends. */
export function dbToLevel(db: number): number {
  if (!Number.isFinite(db)) return 0;
  if (db <= FLOOR_DB) return 0;
  if (db >= CEIL_DB) return 1;
  return (db - FLOOR_DB) / (CEIL_DB - FLOOR_DB);
}

/**
 * One-pole smoothing step with separate attack and release constants.
 *
 * `tau` is the time to cover ~63% of the distance, so the response is frame
 * -rate independent: the same behaviour at 100 ms chunks as at 10 ms ones.
 */
export function smoothLevel(
  previous: number,
  target: number,
  frameMs: number,
  attackMs: number = ATTACK_MS,
  releaseMs: number = RELEASE_MS,
): number {
  const tau = target > previous ? attackMs : releaseMs;
  if (tau <= 0) return target;
  const alpha = 1 - Math.exp(-frameMs / tau);
  return previous + (target - previous) * alpha;
}

export interface LevelState {
  /** Smoothed 0..1, for display. */
  level: number;
  /** Accumulated milliseconds of continuous near-silence. */
  silentMs: number;
  /** True once any frame has been seen — the warming gate. */
  gotAudio: boolean;
}

export function initialLevelState(): LevelState {
  return { level: 0, silentMs: 0, gotAudio: false };
}

/**
 * Fold one frame into the level state.
 *
 * `gotAudio` is what closes the warm-up gap. The stream takes a few hundred
 * milliseconds to open, and flipping the UI to "listening" on the TAP means
 * the user starts talking into a pipeline that is not running yet and loses
 * the first word — the most common bug in voice input. The UI waits for this
 * flag, so "listening" means audio is genuinely arriving.
 */
export function pushFrame(state: LevelState, pcm16: Uint8Array, frameMs: number): LevelState {
  const db = rmsDb(pcm16);
  const level = smoothLevel(state.level, dbToLevel(db), frameMs);
  // Silence accumulates on the RAW reading, never the smoothed one: the
  // release curve keeps the display alive for a while after a real sound, and
  // measuring silence against it would restart the timer on the decay.
  const silentMs = db <= SILENCE_DB ? state.silentMs + frameMs : 0;
  return { level, silentMs, gotAudio: true };
}

/** Have we heard nothing for long enough to tell the user? */
export function isNoAudio(state: LevelState): boolean {
  return state.gotAudio && state.silentMs >= NO_AUDIO_AFTER_MS;
}

/**
 * Coarse buckets for anything that must not update at frame rate.
 *
 * A screen reader announcing a continuous 0..1 number is unusable, and so is a
 * class name that changes 10 times a second. Announce and restyle on
 * CATEGORY changes only.
 */
export type LevelBucket = 'silent' | 'quiet' | 'speech';

export function levelBucket(level: number): LevelBucket {
  if (level < 0.08) return 'silent';
  if (level < 0.35) return 'quiet';
  return 'speech';
}
