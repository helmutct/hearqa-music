/**
 * THE LIBRARY MUST BE FILLABLE.
 *
 * The empty state promises, in all 8 locales:
 *
 *     "Nothing saved yet. Tap the heart on a song."
 *
 * There was no such heart. `TrackRow` renders one only when it is given an
 * `onToggleLike` callback, and exactly ONE caller passed it — `LibraryScreen`,
 * where the handler was named `unlike` and removed the row. Search, Home,
 * Artist, the queue and the player passed nothing, so no heart existed on any
 * of them. `ArtistScreen` even computed `liked={likedIds.has(env.id)}` and
 * omitted the callback, so it calculated a state it could not display.
 *
 * Net effect: there was no path, anywhere in the app, to add a song to your
 * library. Only to remove one.
 *
 * So these tests assert the PROMISE the copy makes, rather than keeping a
 * per-screen checklist that goes stale the moment someone adds a screen.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const dir = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const read = (path: string) => readFileSync(path, 'utf8');
const strip = stripComments;

/** Every source file that renders a TrackRow, whatever it is called. */
function trackRowRenderers(): { file: string; src: string }[] {
  const out: { file: string; src: string }[] = [];
  for (const rel of ['../screens', '../ui']) {
    for (const name of readdirSync(dir(rel))) {
      if (!name.endsWith('.tsx')) continue;
      const src = strip(read(`${dir(rel)}/${name}`));
      if (/<TrackRow\b/.test(src)) out.push({ file: name, src });
    }
  }
  return out;
}

test('EVERY screen that lists tracks can like them', () => {
  const renderers = trackRowRenderers();
  // ⚠️ A FLOOR, NOT A COUNT — and it used to be 4, from when Home, Artist and
  // Playlist all listed tracks. Home and Artist left with the engine. What
  // this test is actually for is the NEXT list screen somebody adds without a
  // heart, so it only has to prove the sweep found something to sweep.
  assert.ok(renderers.length >= 2, `expected several list screens, found ${renderers.length}`);

  const mute = renderers.filter((r) => !/onToggleLike/.test(r.src)).map((r) => r.file);
  assert.deepEqual(
    mute,
    [],
    'these render tracks with no way to like them, so the library cannot be ' +
      'filled from them — and the empty state tells the user to do exactly that',
  );
});

test('the player itself can save what is playing', () => {
  // The single most important heart, and the one that was missing: the song
  // playing is the one a listener most wants to keep. `NowPlayingScreen` does
  // not use TrackRow, so the sweep above cannot see it.
  const src = strip(read(dir('../screens/NowPlayingScreen.tsx')));
  assert.match(src, /toggleLike\(envelope\)/, 'the player must be able to like the current track');
  assert.match(src, /likedIds\.has\(envelope\.id\)/, 'and must show whether it already is');
});

test('THE ACTION LIVES IN ONE PLACE', () => {
  // Optimistic flip + write + revert, retyped per screen, is how a heart ends
  // up disagreeing with the thing it toggles. `TrackRow`'s docstring records
  // that exact bug: "the heart on the now-playing screen kept its own separate
  // state that was lost on unmount".
  const store = strip(read(dir('../lib/sessionStore.ts')));
  assert.match(store, /export async function toggleLike/);
  assert.match(
    store,
    /markLiked\(env, next\)[\s\S]{0,400}catch[\s\S]{0,200}markLiked\(env, !next\)/,
    'an optimistic like must revert when the write fails',
  );

  // No screen may reimplement it by calling the raw API directly.
  const offenders = trackRowRenderers()
    .filter((r) => /toggleLiked\(/.test(r.src))
    .map((r) => r.file);
  assert.deepEqual(offenders, [], 'screens must use the shared toggleLike, not the raw API');
});
