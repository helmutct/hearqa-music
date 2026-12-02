/**
 * Where the playing track sits after the queue is edited.
 *
 * `queueIndex` used to be maintained by ARITHMETIC on the removed position —
 * `idx < queueIndex ? queueIndex - 1 : queueIndex` — which is wrong in two
 * ways a user hits routinely:
 *
 *   removing the PLAYING track   the rule left the index untouched, so it then
 *                                pointed at what used to be the NEXT song, and
 *                                the following `next()` skipped one.
 *   duplicates                   `filter` removes EVERY entry with that id
 *                                while `idx` is only the first match. Nothing
 *                                dedupes `enqueue`/`playNext`, so the same
 *                                song added twice put the index off by two.
 *
 * Re-deriving from the playing envelope cannot drift, because that is the
 * DEFINITION of what the index means. -1 ("playing outside a queue") is
 * already normalised by `nextIndexFor`.
 *
 * A module, not an inline expression, so its test can import the shipped rule
 * instead of re-implementing it — a test asserting against a copy is a test
 * that passes whatever the app does.
 */

/** The index of `playingId` in `queue`, or -1 when it is not there. */
export function indexOfPlaying(
  queue: ReadonlyArray<{ id: string }>,
  playingId: string | undefined,
): number {
  if (!playingId) return -1;
  return queue.findIndex((e) => e.id === playingId);
}

/**
 * Convert a move within the VISIBLE list into absolute queue indices.
 *
 * `QueuePanel` renders `queue.slice(queueIndex + 1)` — upcoming only — so row 0
 * on screen is `queueIndex + 1` in the queue. Doing that arithmetic at the call
 * site is exactly the drift this module exists to prevent: `removeFromQueue`
 * once kept the index in sync by hand and was wrong for the playing track and
 * for duplicates.
 *
 * Returns `null` when the move is impossible (the first row cannot move up, the
 * last cannot move down), so the buttons can be DISABLED by the same rule that
 * performs the mutation. A disabled state derived separately is a disabled
 * state that eventually disagrees.
 */
export function moveWithin(
  visibleCount: number,
  offset: number,
  from: number,
  direction: -1 | 1,
): { from: number; to: number } | null {
  const to = from + direction;
  if (from < 0 || from >= visibleCount) return null;
  if (to < 0 || to >= visibleCount) return null;
  return { from: offset + from, to: offset + to };
}

/**
 * The same move, but ARBITRARY DISTANCE — what a drag expresses.
 *
 * `moveWithin` takes `direction: -1 | 1`, so a drag from row 0 to row 7 cannot
 * be spelled with it at all (it does not typecheck, let alone work), and
 * looping it seven times would fire seven state updates and seven re-renders
 * for one gesture.
 *
 * Same contract as its sibling, deliberately: visible-row space in, absolute
 * queue space out, `null` when the move is impossible. A drag that ends where
 * it started returns `null` too — it is not a mutation, and reordering the
 * queue for a stray tap is how a list jumps under a thumb.
 */
export function moveTo(
  visibleCount: number,
  offset: number,
  from: number,
  to: number,
): { from: number; to: number } | null {
  if (from < 0 || from >= visibleCount) return null;
  if (to < 0 || to >= visibleCount) return null;
  if (from === to) return null;
  return { from: offset + from, to: offset + to };
}
