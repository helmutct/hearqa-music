/**
 * More results, without spending the resource that cannot be bought.
 *
 * THE REPORT: "I searched raul seixas and I saw about 10 musics, but the one I
 * remembered was not there, so I want the app to try to load more."
 *
 * The founder also asked me not to take their word for it, and the measurement
 * changed the answer twice:
 *
 *   find_all("raul seixas", limit=12) -> 2 results
 *   find_all("raul seixas", limit=30) -> 2 results
 *
 * Asking for more does NOT return more. `_merged_lookup` answers before the
 * 30-candidate pool is consulted and caps at `song_store.MAX_CANDIDATES = 8`,
 * so for any query anyone has run before — every popular one — a bigger limit
 * buys nothing. A "Show more" that re-queried would give 30 for an obscure
 * artist and 8 for a famous one, while spending `search.list`: 100 CALLS PER
 * DAY for the whole product, unpurchasable at any price.
 *
 * So "Show more" reveals what the client already holds, and the deeper well is
 * the artist page — 25 banked Raul Seixas songs, zero YouTube quota.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const SRC = stripComments(
  readFileSync(fileURLToPath(new URL('./SearchScreen.tsx', import.meta.url)), 'utf8'),
);

test('SHOW MORE NEVER ISSUES A REQUEST', () => {
  // The quota-critical assertion. It must reveal held results, not fetch.
  const i = SRC.indexOf('search.showMore');
  assert.notEqual(i, -1, 'precondition: the button exists');
  const around = SRC.slice(Math.max(0, i - 500), i);
  assert.match(around, /setShown\(\(n\) => n \+ SEARCH_PAGE\)/);
  assert.ok(
    !/searchMusic\(/.test(around),
    'a second search would spend a call from a 100/day budget shared by every user',
  );
});

test('the button is absent when there is nothing left', () => {
  // "That's all" needs no server flag: the client holds the whole list, so the
  // control simply does not render.
  assert.match(SRC, /results\.length > shown && \(/);
});

test('a new search resets the page', () => {
  // Otherwise a second, shorter search inherits the first one's scroll depth
  // and shows everything at once.
  const i = SRC.indexOf('setResults(items)');
  assert.notEqual(i, -1);
  assert.match(SRC.slice(i, i + 120), /setShown\(SEARCH_PAGE\)/);
});

test('THE ARTIST CHIP LOOKS LIKE A DESTINATION', () => {
  // It was a plain row with grey right-aligned text — a caption, not a button,
  // and the founder had it on screen the whole time while reporting the song
  // was missing.
  //
  // ⚠️ IT SEARCHES THE NAME NOW instead of opening an artist page: that page
  // read `fetchArtist`, the engine's own bank, and there is no bank. The chip
  // still has to LOOK like somewhere you can go, which is what this pins.
  const i = SRC.indexOf('setQuery(artistOfResults)');
  assert.notEqual(i, -1);
  const row = SRC.slice(i, i + 700);
  assert.match(row, /<Artwork/, 'a destination row carries artwork');
  assert.match(row, /ChevronRight/, 'and the glyph that means "this goes somewhere"');
});
