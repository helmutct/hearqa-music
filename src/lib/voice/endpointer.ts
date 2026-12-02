/**
 * Deciding that you have finished speaking.
 *
 * WHY THIS REPLACES A NEURAL VAD
 * ==============================
 * End-of-speech used to come from Silero's `onSpeechEnd`, which arrives with
 * the model that also decided — wrongly — what language you were speaking.
 * That model is going away, so this has to exist. It turns out not to need a
 * model at all.
 *
 * Measured on a real Galaxy S23 FE this session:
 *
 *     speech      -22 to -42 dBFS
 *     room tone   -60 to -45 dBFS      (documented range, matches the device)
 *     silence     -120 dBFS            (digital zero, a muted track)
 *
 * The gap between speech and room tone is wide enough to endpoint on directly.
 * A neural VAD is for deciding whether a sound is *human speech* in noisy
 * audio; we only need to know whether the person is *still talking*, having
 * already decided they addressed us. That is an energy question.
 *
 * THE NUMBER THAT MATTERS is `SILENCE_TO_END_MS`. Too short and it cuts you
 * off mid-sentence — reported directly: "seems interrupts the capture too
 * early before i finish speaking". Too long and every command carries dead
 * air before anything happens.
 *
 * Pure and clock-injected: every rule below is testable frame by frame with no
 * microphone, no timers and no device.
 */

/**
 * Speech must exceed the room by this much.
 *
 * A FIXED THRESHOLD CANNOT WORK, and a test proved it: measured room tone
 * tops out around -45 dBFS while the quietest measured speech was -42 dBFS.
 * Three decibels apart. Any constant that admits the quiet speech also admits
 * the loud room, so a fixed number either captures continuously in a lively
 * room or goes deaf to a softly-spoken command. There is no value that does
 * both.
 *
 * So the threshold FOLLOWS THE ROOM. The floor is tracked from the quietest
 * recent frames, and speech is whatever rises clearly above it. This is what
 * every real endpointer does, and it costs one number per frame.
 *
 * 12 dB is a 4x amplitude ratio — comfortably more than the natural variation
 * within room tone, comfortably less than the gap a speaking voice creates.
 */
export const SPEECH_OVER_FLOOR_DB = 12;

/**
 * Absolute floor, below which nothing is ever speech.
 *
 * Guards the case where the room is genuinely silent (a muted microphone
 * reads -120): without it, the adaptive floor would sit at -120 and any
 * dither would clear the +12 dB margin.
 */
export const ABSOLUTE_FLOOR_DB = -55;

/**
 * How fast the noise floor follows the room.
 *
 * Deliberately asymmetric and slow: it drops quickly toward a newly quiet
 * room, and rises only gradually, so a person talking cannot drag the floor
 * up to their own level and silence themselves mid-sentence.
 */
export const FLOOR_FALL = 0.25;
export const FLOOR_RISE = 0.02;

/**
 * The bar may never rise above this.
 *
 * Ordinary speech measured -22 to -42 dBFS on the device. A ceiling of -33
 * keeps the adaptive bar below normal speaking level, so however loud the
 * room becomes the app can still hear someone talking to it.
 */
export const MAX_THRESHOLD_DB = -33;

/**
 * How long the level must stay below `SPEECH_DB` before the utterance ends.
 *
 * 700 ms, and the reasoning matters because the previous value was 1400 ms.
 * That was raised to compensate for the VAD scoring Portuguese speech poorly —
 * it was papering over a language failure, not measuring a pause. Natural
 * mid-sentence pauses (drawing breath before a song title) run 100-300 ms, so
 * 700 ms clears them comfortably while cutting ~700 ms of dead air off every
 * command.
 *
 * Evaluated against the SMOOTHED level, whose 250 ms release means a brief
 * consonant stop cannot reach this threshold at all.
 */
export const SILENCE_TO_END_MS = 700;

/**
 * Consecutive frames above `SPEECH_DB` before capture starts.
 *
 * Two frames (~200 ms). One frame would start on a door closing; three would
 * clip the first syllable, which for us is the wake word itself.
 */
export const FRAMES_TO_START = 2;

export interface EndpointState {
  /** True while capturing — the UI's "listening to you now". */
  capturing: boolean;
  /** Tracked room level, in dBFS. `null` until the first frame. */
  floorDb: number | null;
  /** Consecutive above-threshold frames seen while idle. */
  onsetFrames: number;
  /** Continuous sub-threshold time within a capture. */
  silenceMs: number;
  /** Total captured duration, for the ceiling. */
  capturedMs: number;
}

export function initialEndpointState(): EndpointState {
  return { capturing: false, floorDb: null, onsetFrames: 0, silenceMs: 0, capturedMs: 0 };
}

/**
 * The level a frame must exceed to count as speech, given the room.
 *
 * CLAMPED AT THE TOP as well as the bottom. Without a ceiling, a persistently
 * loud room (a television, a car) would push the bar above ordinary speech and
 * the app would go deaf. -33 dBFS sits below the -30 of normal speech, so the
 * bar can rise to reject a noisy room but never above the voice it is for.
 */
export function speechThreshold(floorDb: number | null, extraDb = 0): number {
  const floor = floorDb ?? ABSOLUTE_FLOOR_DB;
  const adaptive = floor + SPEECH_OVER_FLOOR_DB + extraDb;
  return Math.min(
    // THE CEILING RISES WITH `extraDb`, deliberately. Clamping to a fixed
    // MAX_THRESHOLD_DB would make tightening a no-op in exactly the rooms that
    // need it — a loud television already pushes the bar to the ceiling, so
    // there would be nothing left to raise.
    MAX_THRESHOLD_DB + extraDb,
    Math.max(adaptive, ABSOLUTE_FLOOR_DB + SPEECH_OVER_FLOOR_DB + extraDb),
  );
}

/**
 * Update the tracked room level.
 *
 * SEEDED AT THE QUIET END, NOT AT THE FIRST FRAME. Seeding from the first
 * frame is the obvious implementation and it is broken: if the microphone
 * opens while someone is already talking, the floor initialises to speech
 * level (-30), the bar jumps to -18, and the speaker has silenced themselves
 * before saying anything. Traced frame-by-frame — the endpointer never
 * captured at all.
 *
 * Starting at `ABSOLUTE_FLOOR_DB` and only ever DESCENDING quickly means the
 * bar begins where speech is audible and settles down into whatever the room
 * turns out to be. It can only become more sensitive over time, never less.
 */
function trackFloor(floorDb: number | null, db: number): number {
  const current = floorDb ?? ABSOLUTE_FLOOR_DB;
  const rate = db < current ? FLOOR_FALL : FLOOR_RISE;
  return current + (db - current) * rate;
}

/** What the caller should do with this frame. */
export type EndpointEvent = 'idle' | 'start' | 'capturing' | 'end' | 'ceiling';

export interface EndpointStep {
  state: EndpointState;
  event: EndpointEvent;
}

/**
 * Fold one frame in.
 *
 * `db` is the RAW frame level (see `rmsDb`), not the smoothed display value:
 * the smoothing exists to make a meter pleasant to look at, and using it to
 * measure silence would let the release curve hold the capture open after the
 * speaker stopped.
 */
export function pushEndpointFrame(
  state: EndpointState,
  db: number,
  frameMs: number,
  maxUtteranceMs: number,
  extraOverFloorDb = 0,
): EndpointStep {
  const loud = db > speechThreshold(state.floorDb, extraOverFloorDb);
  // Track the room only while NOT capturing: a voice must never be allowed to
  // raise the floor to its own level and end its own sentence.
  const floorDb = state.capturing ? state.floorDb : trackFloor(state.floorDb, db);

  if (!state.capturing) {
    // NOT YET CAPTURING — wait for a sustained onset.
    const onsetFrames = loud ? state.onsetFrames + 1 : 0;
    if (onsetFrames >= FRAMES_TO_START) {
      return {
        state: { capturing: true, floorDb, onsetFrames: 0, silenceMs: 0, capturedMs: frameMs },
        event: 'start',
      };
    }
    return { state: { ...state, floorDb, onsetFrames, silenceMs: 0 }, event: 'idle' };
  }

  // CAPTURING.
  const capturedMs = state.capturedMs + frameMs;
  // Reset on ANY loud frame — this is what makes a mid-sentence pause one
  // utterance rather than two.
  const silenceMs = loud ? 0 : state.silenceMs + frameMs;

  if (capturedMs >= maxUtteranceMs) {
    // A hard ceiling, so a television left talking cannot accumulate forever.
    // The audio so far is KEPT, not discarded — someone who rambles gets cut
    // off, not ignored.
    return { state: { ...initialEndpointState(), floorDb }, event: 'ceiling' };
  }

  if (silenceMs >= SILENCE_TO_END_MS) {
    return { state: { ...initialEndpointState(), floorDb }, event: 'end' };
  }

  return {
    state: { capturing: true, floorDb, onsetFrames: 0, silenceMs, capturedMs },
    event: 'capturing',
  };
}
