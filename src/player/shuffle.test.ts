/**
 * Shuffling a list must not lose, duplicate or mutate it.
 *
 * Cheap to get subtly wrong: `sort(() => Math.random() - 0.5)` is the common
 * one-liner and it is biased — a comparison sort assumes a consistent
 * comparator, so elements stay near where they started often enough to notice
 * on a 30-track playlist. Fisher–Yates is what this asserts.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shuffleOf } from './shuffle';

const seq = (n: number) => Array.from({ length: n }, (_, i) => i);

test('it is a permutation — nothing lost, nothing invented', () => {
  const input = seq(50);
  const out = shuffleOf(input);
  assert.equal(out.length, input.length);
  assert.deepEqual([...out].sort((a, b) => a - b), input);
});

test('THE INPUT IS NOT MUTATED', () => {
  // A caller shuffling the liked-songs array in place would reorder the list
  // the user is looking at, not just the queue.
  const input = seq(20);
  const before = [...input];
  shuffleOf(input);
  assert.deepEqual(input, before);
});

test('empty and single-item lists are handled', () => {
  assert.deepEqual(shuffleOf([]), []);
  assert.deepEqual(shuffleOf(['only']), ['only']);
});

test('it actually reorders', () => {
  // Deterministic via an injected rand, so this asserts an exact result rather
  // than "probably different" — which is how a shuffle test flakes.
  //
  // `() => 0.999` would NOT work and that is worth recording: it makes every
  // `j` equal `i`, so each element swaps with itself and the list comes back
  // untouched. Writing that first is how this test caught itself.
  const out = shuffleOf(seq(6), () => 0);
  assert.deepEqual(out, [1, 2, 3, 4, 5, 0], 'every element swaps to index 0 in turn');
  assert.deepEqual([...out].sort((a, b) => a - b), seq(6));
});

test('the first position is not biased toward the first item', () => {
  // The bias that `sort(random)` shows and Fisher-Yates does not. 600 runs of
  // a 6-item list: a fair shuffle leaves item 0 in front about 100 times.
  let stayed = 0;
  for (let i = 0; i < 600; i++) if (shuffleOf(seq(6))[0] === 0) stayed++;
  assert.ok(stayed < 220, `item 0 led ${stayed}/600 times — that is not a fair shuffle`);
});
