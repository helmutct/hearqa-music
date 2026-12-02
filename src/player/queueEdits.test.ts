/**
 * Editing the queue while a song is playing.
 *
 * `removeFromQueue` kept `queueIndex` in sync with ARITHMETIC on the removed
 * position, which is wrong in two ways that a user hits routinely:
 *
 *   removing the PLAYING track   the old rule left the index untouched, so it
 *                                then pointed at what used to be the NEXT
 *                                song — and the following `next()` skipped one.
 *   duplicates                   `filter` removes EVERY entry with that id
 *                                while `idx` is only the first match, and
 *                                nothing dedupes `enqueue`, so a song added
 *                                twice put the index off by two.
 *
 * The fix re-derives the index from the playing envelope, which is the
 * DEFINITION of what `queueIndex` means, so it cannot drift.
 *
 * These test the rule in isolation — the singleton's own state is module
 * global and not reachable from a test runner.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// THE SHIPPED FUNCTION, imported. Re-implementing it here would make these
// tests pass whatever the app actually does — the exact flaw that let
// `autoAlign` drift from its test for months.
import { indexOfPlaying, moveWithin } from './queueEdits';

function indexAfterRemoval(
  queue: Array<{ id: string }>,
  removeId: string,
  playingId: string | undefined,
): { queue: Array<{ id: string }>; queueIndex: number } {
  const next = queue.filter((e) => e.id !== removeId);
  return { queue: next, queueIndex: indexOfPlaying(next, playingId) };
}

const q = (...ids: string[]) => ids.map((id) => ({ id }));

describe('removing a song from the queue', () => {
  it('keeps the index on the playing track when an EARLIER song goes', () => {
    const r = indexAfterRemoval(q('a', 'b', 'c'), 'a', 'b');
    assert.deepEqual(r.queue.map((e) => e.id), ['b', 'c']);
    assert.equal(r.queueIndex, 0);
  });

  it('keeps the index on the playing track when a LATER song goes', () => {
    const r = indexAfterRemoval(q('a', 'b', 'c'), 'c', 'b');
    assert.equal(r.queueIndex, 1);
  });

  it('reports -1 when the PLAYING track itself is removed', () => {
    // The old arithmetic left the index pointing at the next song while
    // `envelope` still held the removed one — so `next()` skipped a track.
    // -1 means "playing outside the queue", which `nextIndexFor` already
    // normalises (queueLogic.ts:93).
    const r = indexAfterRemoval(q('a', 'b', 'c'), 'b', 'b');
    assert.deepEqual(r.queue.map((e) => e.id), ['a', 'c']);
    assert.equal(r.queueIndex, -1);
  });

  it('survives duplicates, which the old arithmetic could not', () => {
    // `enqueue` does not dedupe, so the same song can genuinely appear twice.
    // `filter` drops BOTH; an index derived from the first match would be off
    // by two.
    const r = indexAfterRemoval(q('a', 'dup', 'b', 'dup', 'c'), 'dup', 'c');
    assert.deepEqual(r.queue.map((e) => e.id), ['a', 'b', 'c']);
    assert.equal(r.queueIndex, 2);
  });

  it('reports -1 when nothing is playing', () => {
    assert.equal(indexAfterRemoval(q('a', 'b'), 'a', undefined).queueIndex, -1);
  });
});

// ───────────────────────────────────────────── reordering the visible queue

describe('moveWithin', () => {
  // `QueuePanel` renders `queue.slice(queueIndex + 1)`, so screen row 0 is
  // queue index `queueIndex + 1`. Getting that offset wrong moves the WRONG
  // song — and silently, because the list still looks plausible afterwards.
  const OFFSET = 3; // queueIndex 2, so upcoming starts at 3

  it('a middle row moves by one, in absolute indices', () => {
    assert.deepEqual(moveWithin(5, OFFSET, 1, 1), { from: 4, to: 5 });
    assert.deepEqual(moveWithin(5, OFFSET, 1, -1), { from: 4, to: 3 });
  });

  it('THE ENDS CANNOT MOVE PAST THEMSELVES', () => {
    // Returned as null rather than clamped, so the button can be disabled by
    // the same rule that performs the move — a separately-derived disabled
    // state eventually disagrees with the mutation.
    assert.equal(moveWithin(5, OFFSET, 0, -1), null, 'the first row cannot move up');
    assert.equal(moveWithin(5, OFFSET, 4, 1), null, 'the last row cannot move down');
  });

  it('a single-row queue can move in neither direction', () => {
    assert.equal(moveWithin(1, OFFSET, 0, -1), null);
    assert.equal(moveWithin(1, OFFSET, 0, 1), null);
  });

  it('an out-of-range row is refused, not clamped', () => {
    assert.equal(moveWithin(3, OFFSET, 7, -1), null);
    assert.equal(moveWithin(3, OFFSET, -1, 1), null);
  });

  it('with nothing playing the offset is still respected', () => {
    // `queueIndex` is -1 when playing outside a queue, so the offset is 0 and
    // the visible list IS the queue.
    assert.deepEqual(moveWithin(4, 0, 0, 1), { from: 0, to: 1 });
  });
});
