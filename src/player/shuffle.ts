/**
 * Shuffle a list without mutating it.
 *
 * Its own module because that is how logic gets tested here: a caller that
 * shuffles in place cannot be asserted against its own input, and a test
 * comparing a copy to a copy passes whatever the app does.
 *
 * Fisher–Yates, not `sort(() => Math.random() - 0.5)`. The sort trick is the
 * common one and it is genuinely biased — comparison sorts assume a consistent
 * comparator, and a random one leaves elements near their original positions
 * often enough to be visible on a 30-track playlist.
 *
 * `rand` is injectable so the ordering can be pinned in a test. Production
 * passes nothing and gets `Math.random`.
 */
export function shuffleOf<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
