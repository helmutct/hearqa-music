/**
 * The don't-repeat ring — untested until now, and load-bearing for the one
 * property the product is judged on: a station must never feel repetitive.
 *
 * It feeds TWO consumers, which is why a quiet failure here is expensive:
 *   - the `exclude` list on every station refill, so the backend does not
 *     return something just heard;
 *   - the shuffle bag in `queueLogic.nextIndexFor`, so a shuffled queue does
 *     not replay a song from a minute ago.
 *
 * Every function swallows its exceptions (quota, private mode), which is
 * correct — a failed history write must never break playback — but it also
 * means a broken ring degrades SILENTLY into "repeats everything" with no
 * error anywhere. Only a test can tell the two apart.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// A localStorage stand-in, installed before the module under test is imported.
const store = new Map<string, string>();
const g = globalThis as unknown as { window?: unknown };
g.window ??= {};
(g.window as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const { recentTrackIds, pushRecentTrack, clearRecentTracks } = await import('./recentTracks');

function reset(): void {
  store.clear();
}

test('a pushed track is remembered', () => {
  reset();
  pushRecentTrack('a');
  assert.deepEqual(recentTrackIds(), ['a']);
});

test('most recent comes first', () => {
  reset();
  pushRecentTrack('a');
  pushRecentTrack('b');
  pushRecentTrack('c');
  assert.deepEqual(recentTrackIds(), ['c', 'b', 'a']);
});

test('re-hearing a track moves it to the front rather than duplicating it', () => {
  // Duplicates would waste the cap and shrink the effective window — the ring
  // would hold fewer DISTINCT songs than it appears to, so repeats return
  // sooner than the cap suggests.
  reset();
  pushRecentTrack('a');
  pushRecentTrack('b');
  pushRecentTrack('a');
  assert.deepEqual(recentTrackIds(), ['a', 'b']);
});

test('the ring is capped and drops the OLDEST first', () => {
  reset();
  for (let i = 0; i < 200; i += 1) pushRecentTrack(`t${i}`);

  const ids = recentTrackIds();
  assert.equal(ids.length, 150, 'the cap is what keeps the refill payload cheap');
  assert.equal(ids[0], 't199', 'the newest track must survive');
  assert.ok(!ids.includes('t0'), 'the oldest should have aged out');
  assert.ok(ids.includes('t50'), 't50 is inside a 150 window and must remain');
});

test('an empty id is ignored rather than poisoning the ring', () => {
  // An envelope with no id would otherwise occupy a slot and, worse, match
  // nothing on the exclude side — a wasted entry that silently shortens the
  // window.
  reset();
  pushRecentTrack('a');
  pushRecentTrack('');
  assert.deepEqual(recentTrackIds(), ['a']);
});

test('clearing empties the ring', () => {
  reset();
  pushRecentTrack('a');
  clearRecentTracks();
  assert.deepEqual(recentTrackIds(), []);
});

test('corrupt stored data reads as empty, never throws', () => {
  // The ring is read on every refill and every skip. Throwing here would take
  // the player down over a bad localStorage value.
  reset();
  store.set('hearqa-music-recents-v1', 'not json at all');
  assert.deepEqual(recentTrackIds(), []);

  store.set('hearqa-music-recents-v1', '{"not":"an array"}');
  assert.deepEqual(recentTrackIds(), []);
});

test('non-string entries are filtered out', () => {
  // These would be sent as `exclude` values the backend cannot match, and
  // would silently occupy cap slots.
  reset();
  store.set('hearqa-music-recents-v1', JSON.stringify(['a', 42, null, 'b']));
  assert.deepEqual(recentTrackIds(), ['a', 'b']);
});

test('a write failure degrades to no-history instead of breaking playback', () => {
  reset();
  const ls = (g.window as { localStorage: { setItem: unknown } }).localStorage;
  const original = ls.setItem;
  ls.setItem = () => {
    throw new Error('QuotaExceededError');
  };

  assert.doesNotThrow(() => pushRecentTrack('a'));

  ls.setItem = original;
});
