/**
 * When has a track been "loading" long enough to call it broken?
 *
 * THE GAP THIS FILLS
 * ==================
 * The native plugin already has a watchdog — `NativeAudioPlugin.kt` gives up
 * after 20s of STATE_BUFFERING and emits an error so JS can escalate. It was
 * carried over from the TV app, "where an unbounded buffering state was a real
 * defect".
 *
 * The YouTube adapter has none. And YouTube is what nearly every track plays
 * through, so the ONE path with no stall detection is the path everybody is
 * on: a track that never starts leaves the user on a spinner forever, with the
 * error→next-candidate ladder in `musicPlayerSingleton.handleError` sitting
 * right there, fully built, never told.
 *
 * WHY IT LIVES IN THE PLAYER, NOT THE ADAPTER
 * ===========================================
 * Putting it in the YouTube adapter would fix today's gap and leave the same
 * hole open in the next engine anyone adds. Every handle already reports
 * `onBufferingChange`, so keying off that covers YouTube, direct files and
 * native at once. The native 20s watchdog stays as a lower-level inner layer —
 * it fires first and more precisely, and defence in depth is not duplication.
 *
 * Pure, so the decision is testable without a network or a device. Same split
 * as `queueLogic` and `recovery`.
 */

/**
 * How long a track may sit buffering before it counts as failed.
 *
 * Longer than the native watchdog (20s) ON PURPOSE: when both are armed the
 * native one should win, because it knows more about why the stream stalled
 * and reports a specific cause. This is the backstop for engines that report
 * nothing at all.
 *
 * 25s is past any plausible slow first segment — `api.ts` already treats 15s
 * as a dead request — and far short of the minute a person spends deciding an
 * app is broken.
 */
export const BUFFER_STALL_MS = 25_000;

/**
 * Has this buffering run gone on too long?
 *
 * `bufferingSinceMs` is null when not buffering. `now` is passed in rather
 * than read so tests are deterministic — the same convention `ambientBudget`
 * uses.
 */
export function shouldEscalate(
  bufferingSinceMs: number | null,
  now: number,
  thresholdMs: number = BUFFER_STALL_MS,
): boolean {
  if (bufferingSinceMs === null) return false;
  // NO EXPLICIT GUARD for a backwards clock or a NaN `now`, deliberately:
  // `>=` is already false for a negative elapsed and false for NaN. An added
  // `Number.isFinite(...) || elapsed < 0` check was written here first and
  // MEASURED to be dead — removing it did not change a single test result,
  // because it could never change an answer. Defensive code that cannot fire
  // is worse than none: it implies a hazard that does not exist.
  return now - bufferingSinceMs >= thresholdMs;
}
