/**
 * Every screen must survive a reload and be sendable to a friend.
 *
 * The founder's report was three symptoms of one cause: refreshing dropped you
 * on Home, Back left the app, and no screen had a URL to share. These tests
 * pin the encode/decode contract that fixes all three.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fromPath, toPath, type Route } from './routes';

const ROUNDTRIP: Route[] = [
  { kind: 'tab', tab: 'queue' },
  { kind: 'tab', tab: 'library' },
  { kind: 'tab', tab: 'settings' },
  { kind: 'search' },
  { kind: 'search', q: 'raul seixas' },
  { kind: 'playlist', id: 'pl_01H8XYZ' },
  { kind: 'player' },
];

test('every route survives a round trip through its URL', () => {
  // This IS "refresh keeps you where you were": the app writes a path, the
  // browser hands it back on reload, and it must parse to the same screen.
  for (const route of ROUNDTRIP) {
    assert.deepEqual(fromPath(toPath(route)), route, `broke on ${toPath(route)}`);
  }
});

test('a query with punctuation and non-ASCII survives', () => {
  // A shared link is worthless if it breaks on what it was shared for. These
  // are real names people search: a slash, an ampersand, accents, and a
  // non-Latin script. (This moved off the artist route, which left with the
  // engine, onto the search term — the field that still carries free text.)
  for (const q of ['AC/DC', 'Simon & Garfunkel', 'Beyoncé', '米津玄師', 'Chitãozinho & Xororó']) {
    const path = toPath({ kind: 'search', q });
    assert.ok(!path.includes(' '), `unencoded space in ${path}`);
    assert.deepEqual(fromPath(path), { kind: 'search', q });
  }
});

test('a search query is shareable and survives reload', () => {
  const path = toPath({ kind: 'search', q: 'bohemian rhapsody' });
  assert.equal(path, '/search?q=bohemian%20rhapsody');
  assert.deepEqual(fromPath(path), { kind: 'search', q: 'bohemian rhapsody' });
});

test('an empty query does not leave a dangling ?q=', () => {
  // A bare `?q=` is noise in a link someone pastes into a chat.
  assert.equal(toPath({ kind: 'search', q: '   ' }), '/search');
  assert.equal(toPath({ kind: 'search' }), '/search');
});

test('an unknown path opens a working app, not a blank screen', () => {
  // A stale link from an older build, or a typo in a shared URL, must still
  // land somewhere usable.
  // `/artist/Queen` and `/artist/` are STALE LINKS now — the artist page left
  // with the engine — so they must land on the queue like any other unknown
  // path, never on a blank screen.
  for (const p of ['/nope', '/artist/', '/artist/Queen', '/deep/unknown/path', '']) {
    assert.deepEqual(fromPath(p), { kind: 'tab', tab: 'queue' }, `broke on "${p}"`);
  }
});

test('a pasted full URL parses like a path', () => {
  // What a friend actually sends is an https:// link, not a pathname.
  assert.deepEqual(fromPath('https://music.hearqa.com/search?q=jazz'), {
    kind: 'search',
    q: 'jazz',
  });
});

test('trailing slashes and missing leading slashes are tolerated', () => {
  assert.deepEqual(fromPath('/library/'), { kind: 'tab', tab: 'library' });
  assert.deepEqual(fromPath('library'), { kind: 'tab', tab: 'library' });
  assert.deepEqual(fromPath('/'), { kind: 'tab', tab: 'queue' });
});

test('q is ignored on tabs that have no query', () => {
  // `/library?q=x` is not a search; carrying the query would make the route
  // compare unequal to itself after a round trip.
  assert.deepEqual(fromPath('/library?q=x'), { kind: 'tab', tab: 'library' });
});

// ─────────────────────────────────────────────────────────── playlists

test('a playlist link is shareable and survives reload', () => {
  assert.equal(toPath({ kind: 'playlist', id: 'abc123' }), '/playlist/abc123');
  assert.deepEqual(fromPath('/playlist/abc123'), { kind: 'playlist', id: 'abc123' });
});

test('a truncated playlist link lands on the LIBRARY, not the queue', () => {
  // The nearest sensible parent: your lists live in the library, so a broken
  // link should leave you one tap from what you were looking for.
  assert.deepEqual(fromPath('/playlist/'), { kind: 'tab', tab: 'library' });
  assert.deepEqual(fromPath('/playlist'), { kind: 'tab', tab: 'library' });
});

test('an id with punctuation survives encoding', () => {
  const id = 'a/b c#d';
  assert.deepEqual(fromPath(toPath({ kind: 'playlist', id })), { kind: 'playlist', id });
});
