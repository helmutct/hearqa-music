/**
 * A tagged diagnostic channel, readable from `adb logcat`.
 *
 * WHY THIS EXISTS
 * ===============
 * The voice path had ZERO logging. Every failure on a real device arrived as
 * one sentence — "voice didn't start" — and every diagnosis I made from it was
 * a guess. Three of those guesses shipped, and one was provably a no-op. The
 * user did the testing, three times, because the app could not say what went
 * wrong.
 *
 * Android's WebView forwards `console.*` to logcat as `chromium:`, so anything
 * written here is visible with:
 *
 *     adb logcat -s chromium:I | grep HEARQA
 *
 * Deliberately NOT gated behind a debug build. These lines are rare (a handful
 * per voice session), carry no user content, and their absence is exactly what
 * made the last three rounds so expensive. The `HEARQA` prefix keeps them
 * greppable in the noise a WebView produces.
 */

const TAG = 'HEARQA';

/** Milliseconds since page load — makes ordering and stalls obvious. */
function stamp(): string {
  return `+${Math.round(performance.now())}ms`;
}

/**
 * One diagnostic line.
 *
 * `area` groups related steps (`voice`, `oauth`, …) so a single grep follows
 * one flow end to end.
 */
export function diag(area: string, event: string, detail?: Record<string, unknown>): void {
  const extra = detail
    ? ' ' +
      Object.entries(detail)
        .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
        .join(' ')
    : '';
  console.log(`${TAG} ${area}:${event} ${stamp()}${extra}`);
}

/**
 * A failure, with the error's real shape rather than its stringification.
 *
 * `String(err)` on a DOMException yields the message and DROPS the `name` —
 * and the name is the only reliable discriminator between "blocked", "no
 * device" and "in use". That exact loss is why several failures were
 * indistinguishable in earlier rounds.
 */
export function diagError(area: string, event: string, err: unknown): void {
  const name = err instanceof DOMException || err instanceof Error ? err.name : typeof err;
  const message = err instanceof Error ? err.message : String(err);
  console.error(`${TAG} ${area}:${event} ${stamp()} name=${name} message=${JSON.stringify(message)}`);
}
