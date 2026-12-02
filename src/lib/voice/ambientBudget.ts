/**
 * What stops a tablet in a noisy kitchen from spending money all day.
 *
 * BOUND REQUESTS, NOT SECONDS. The instinct is to cap audio duration, and it
 * is the wrong ceiling: Groq bills a **10-second minimum per request**. A room
 * full of short noise bursts is therefore the worst case by a wide margin —
 * 100 fires of 0.4 s each is 40 seconds of audio and **1000 seconds billed**.
 * Every guard below exists to reduce the number of REQUESTS.
 *
 * (That same 10 s floor is what killed the website's interim-caption feature,
 * recorded in `hearqa-asr-cf/wrangler.toml`. This is the second time it has
 * shaped a design; it should not be rediscovered a third time.)
 *
 * PURE AND SYNCHRONOUS on purpose. Every decision here is a function of the
 * utterance and the recent history, so it is fully unit-testable without a
 * microphone, a socket, or a clock — and `now` is passed in rather than read,
 * so the tests are deterministic.
 *
 * NOT A SECURITY CONTROL. A modified client can ignore all of this. The
 * server-side ambient session cap is what actually bounds spend; these guards
 * make the honest client cheap.
 */

/** Shorter than this cannot be "Adi" plus anything. A door, a cough, a chair. */
export const MIN_UTTERANCE_MS = 400;

/**
 * Longer than this is not a command.
 *
 * A television left on, or a conversation the VAD never sees a gap in, would
 * otherwise accumulate an unbounded buffer and then bill for all of it. 12 s
 * is generous for "Adi, play that song by Chitãozinho and Xororó".
 */
export const MAX_UTTERANCE_MS = 12_000;

/**
 * Silence after a final before another utterance may start.
 *
 * Silero's redemption boundary can flutter at the end of a sentence, producing
 * two finals for one thing said. Without this the tail of every command is a
 * second billed request.
 */
export const POST_FINAL_COOLDOWN_MS = 700;

/** Sliding-window ceiling. ~1 request/minute sustained is far above real use. */
export const MAX_REQUESTS_PER_HOUR = 60;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Consecutive non-wake finals before the gate tightens.
 *
 * THE MOST VALUABLE GUARD HERE. A tablet in a quiet room fires rarely and
 * stays sensitive; a tablet next to a television fires constantly and none of
 * it is addressed to us. Adapting to the room beats any fixed threshold,
 * because the right threshold is a property of the room and we cannot know it
 * in advance.
 */
export const MISSES_BEFORE_TIGHTENING = 8;

/**
 * How much extra headroom to demand of a room that keeps producing non-commands.
 *
 * REPLACES A SILERO PROBABILITY PAIR. This used to be `positiveSpeechThreshold`
 * / `minSpeechMs`, expressed in the VAD's own units. The VAD is gone, and those
 * numbers mean nothing to an energy endpointer — so `decideThresholds` sat dead
 * for the whole rewrite, unreferenced, while its own comment called it "THE
 * MOST VALUABLE GUARD HERE".
 *
 * That mattered: it is the only thing defending the 60/hour budget against a
 * television. Without it a lively room burns the cap on speech nobody addressed
 * to us, and the user's real command is then refused for up to an hour.
 *
 * Expressed now in dB over the tracked noise floor, which is the unit the
 * endpointer actually thinks in. Added to `SPEECH_OVER_FLOOR_DB`.
 */
export interface VoiceSensitivity {
  /** Extra dB a frame must clear, on top of the usual margin. */
  extraOverFloorDb: number;
}

/**
 * LOWERED FROM 0.6 AFTER A DEVICE MEASUREMENT.
 *
 * On a Galaxy S23 FE, "Adi, toca Raul Seixas" produced `voice:speech_start`
 * and then `voice:vad_misfire` 1.2 s later — the library discards an utterance
 * when fewer than `minSpeechFrames` frames score ABOVE this threshold. At 0.6
 * with `minSpeechMs: 300` that is 9 frames of the ~37 in a 1.2 s phrase, and a
 * phone held at arm's length did not clear it.
 *
 * The audio itself is deliberately un-normalised — `captureStreams.ts` keeps
 * AGC and noise suppression OFF because both measurably hurt Whisper. So the
 * sensitivity has to come from the threshold, which is free: it changes only
 * what the gate counts as speech, never the audio sent for transcription.
 *
 * 0.4 is Silero's own default and the value `@ricky0123/vad-web` ships with.
 * `minSpeechMs: 250` (~7 frames) keeps a cough from opening a session while
 * giving a short wake phrase room.
 */
export const RELAXED: VoiceSensitivity = { extraOverFloorDb: 0 };
/**
 * Raised only after repeated unaddressed utterances — see `decideThresholds`.
 *
 * +6 dB is a doubling of amplitude: enough that a television across the room
 * stops triggering, while someone deliberately speaking to the device still
 * clears it comfortably. Deliberately modest — the failure mode of tightening
 * too far is an app that ignores you, which is worse than one that costs a
 * little more.
 */
export const TIGHTENED: VoiceSensitivity = { extraOverFloorDb: 6 };

export interface BudgetState {
  /** Epoch-ms of each request sent, oldest first. Trimmed to the window. */
  sentAt: number[];
  /** Consecutive finals that did NOT contain the wake word. */
  consecutiveMisses: number;
  /** Epoch-ms of the last final received, or 0. */
  lastFinalAt: number;
}

export function emptyBudget(): BudgetState {
  return { sentAt: [], consecutiveMisses: 0, lastFinalAt: 0 };
}

export type SendDecision =
  | { send: true }
  | { send: false; reason: 'too_short' | 'cooling_down' | 'hourly_cap' };

/**
 * May this utterance be sent for transcription?
 *
 * `durationMs` is the buffered speech; `now` is epoch-ms, injected so tests do
 * not depend on the clock.
 *
 * Note there is no `too_long` verdict: an over-length utterance is TRUNCATED by
 * the caller at `MAX_UTTERANCE_MS` rather than dropped. Someone who rambles
 * before saying what they want should still be heard — dropping it entirely
 * would make the app feel deaf in exactly the moment it was being talked to.
 */
export function shouldSend(
  state: BudgetState,
  durationMs: number,
  now: number,
): SendDecision {
  if (durationMs < MIN_UTTERANCE_MS) return { send: false, reason: 'too_short' };
  if (state.lastFinalAt && now - state.lastFinalAt < POST_FINAL_COOLDOWN_MS) {
    return { send: false, reason: 'cooling_down' };
  }
  const recent = state.sentAt.filter((t) => now - t < HOUR_MS);
  if (recent.length >= MAX_REQUESTS_PER_HOUR) return { send: false, reason: 'hourly_cap' };
  return { send: true };
}

/** Record a send. Returns a NEW state; the input is untouched. */
export function recordSend(state: BudgetState, now: number): BudgetState {
  return {
    ...state,
    // Trim on write so the array cannot grow without bound over a long evening.
    sentAt: [...state.sentAt.filter((t) => now - t < HOUR_MS), now],
  };
}

/**
 * Record a transcription result.
 *
 * `woken` is whether the wake phrase matched. A wake RESETS the miss counter:
 * the room just proved it is being used, so re-tightening on the next stray
 * noise would punish the person who is actually talking to it.
 */
export function recordFinal(state: BudgetState, woken: boolean, now: number): BudgetState {
  return {
    ...state,
    lastFinalAt: now,
    consecutiveMisses: woken ? 0 : state.consecutiveMisses + 1,
  };
}

/** Which sensitivity the current miss streak calls for. */
export function decideThresholds(state: BudgetState): VoiceSensitivity {
  return state.consecutiveMisses >= MISSES_BEFORE_TIGHTENING ? TIGHTENED : RELAXED;
}

/** Requests used in the trailing hour — for the UI, and for tests. */
export function requestsThisHour(state: BudgetState, now: number): number {
  return state.sentAt.filter((t) => now - t < HOUR_MS).length;
}
