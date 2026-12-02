/**
 * What happens when a song will not play — the most common failure in the app.
 *
 * WHY THESE TESTS DID NOT EXIST
 * =============================
 * The rules lived inside `handleError` in `musicPlayerSingleton.ts` — 905
 * lines of module-global state, network calls and `setState`. Nothing about
 * them could be reached from a test, so the single most frequent thing a user
 * hits (tap a search result, the video is deleted or region-blocked) shipped
 * with no coverage at all. The file's own comments record the consequence: the
 * UI once said "— trying another version." and then nothing was tried.
 *
 * Extracting the decisions into `./recovery` is what makes them assertable.
 * The singleton still owns the effects; these are the choices.
 *
 * EACH TEST BELOW IS A FAILURE MODE, NOT A LINE OF CODE
 * ====================================================
 * The point is not coverage percentage. Every case here corresponds to
 * something a listener would experience: silence where a next track was owed,
 * a wrong song substituted for the one they asked for, a dead video played
 * twice, or a permanently-broken id left in a TTL-free index for the next
 * person to hit.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { preferBackgroundCapable, recoveryFor, replacementFor, shouldReportDead } from './recovery';
import type { PlaybackError } from './playbackError';

const err = (kind: PlaybackError['kind'], recoverable: boolean): PlaybackError =>
  ({ kind, recoverable, message: '' }) as PlaybackError;

describe('telling the server a video is dead', () => {
  it('reports a removed or private video', () => {
    // These are permanent AND global — unplayable for everyone, forever. The
    // resolution index has no TTL, so without the report the next person
    // asking the same thing gets the same corpse.
    assert.equal(shouldReportDead(err('unavailable', true), 'youtube', 'creep'), true);
  });

  it('reports a video whose owner blocked embedding', () => {
    assert.equal(shouldReportDead(err('embed_blocked', true), 'youtube', 'creep'), true);
  });

  it('does NOT report a network failure', () => {
    // This is about THIS device right now. Reporting it would evict working
    // videos from a permanent index because one listener was on a bad
    // connection — the index would decay fastest for the users with the worst
    // networks, which is exactly backwards.
    assert.equal(shouldReportDead(err('network', true), 'youtube', 'creep'), false);
  });

  it('does NOT report a decode failure', () => {
    assert.equal(shouldReportDead(err('decode', true), 'youtube', 'creep'), false);
  });

  it('DOES report a track that came from no query', () => {
    // This used to assert `false`, and the reasoning was sound at the time:
    // without a query the server had no key to look up, so a report was a
    // guess. But the consequence was that STATION tracks — which never carry a
    // query — could not be reported at all, and the station pool has no TTL.
    // A video that died after being pooled was served, silently skipped, and
    // served again on every visit, to every listener, indefinitely.
    //
    // The server now takes the station SEED instead, which names the pool to
    // clean (`station_pool.forget`). The videoId identifies the upload; the
    // seed identifies where it is stored. Nothing is guessed.
    assert.equal(shouldReportDead(err('unavailable', true), 'youtube', null), true);
  });

  it('does not report a non-YouTube source', () => {
    // Only YouTube ids live in the index this report feeds.
    assert.equal(shouldReportDead(err('unavailable', true), 'direct', 'creep'), false);
  });
});

describe('the recovery ladder', () => {
  it('stops on an unrecoverable error', () => {
    assert.deepEqual(
      recoveryFor(err('decode', false), { queueLength: 5, fromQuery: 'creep' }),
      { kind: 'stop' },
    );
  });

  it('advances when there is a queue to advance into', () => {
    assert.deepEqual(
      recoveryFor(err('unavailable', true), { queueLength: 5, fromQuery: 'creep' }),
      { kind: 'next' },
    );
  });

  it('RE-RESOLVES when the queue holds only the dead track', () => {
    // THE case this ladder exists for. Playing a search result sets
    // `queue: [envelope]`, so the most frequent failure in the app lands here
    // with nothing to advance to. Before this rung existed the user was told
    // another version was being tried, and none was.
    assert.deepEqual(
      recoveryFor(err('unavailable', true), { queueLength: 1, fromQuery: 'creep' }),
      { kind: 'retry-query', query: 'creep' },
    );
  });

  it('stops when there is neither a queue nor a query', () => {
    // A station track that died with nothing behind it. There is genuinely
    // nothing to try, and inventing something would be a guess.
    assert.deepEqual(
      recoveryFor(err('unavailable', true), { queueLength: 1, fromQuery: null }),
      { kind: 'stop' },
    );
  });

  it('prefers the queue over a re-query', () => {
    // Re-querying costs a round trip and can return something the listener did
    // not queue. If they built a queue, the next thing in it is the answer.
    const action = recoveryFor(err('unavailable', true), {
      queueLength: 2,
      fromQuery: 'creep',
    });
    assert.equal(action.kind, 'next');
  });
});

describe('choosing the replacement track', () => {
  it('never substitutes a guess when the server abstained', () => {
    // `abstained` means the server DECLINED to pick, not that it found
    // nothing. Auto-playing a candidate substitutes a different song for the
    // one that was asked for — and on a hands-free surface the listener
    // cannot see what is about to play.
    assert.equal(
      replacementFor(
        { abstained: true, envelope: { src: 'other' }, candidates: [{ src: 'x' }] },
        'dead',
      ),
      null,
    );
  });

  it('takes the winner when it is not the dead track', () => {
    assert.deepEqual(
      replacementFor({ envelope: { src: 'fresh' }, candidates: [] }, 'dead'),
      { src: 'fresh' },
    );
  });

  it('SKIPS the id that just died even when the server returns it again', () => {
    // We reported it dead, but the server's eviction and this re-query race —
    // so the corpse can come straight back. Playing it again would loop the
    // exact failure the retry exists to escape.
    assert.deepEqual(
      replacementFor(
        { envelope: { src: 'dead' }, candidates: [{ src: 'dead' }, { src: 'alive' }] },
        'dead',
      ),
      { src: 'alive' },
    );
  });

  it('returns nothing when every option is the dead track', () => {
    assert.equal(
      replacementFor({ envelope: { src: 'dead' }, candidates: [{ src: 'dead' }] }, 'dead'),
      null,
    );
  });

  it('handles a response with no candidates at all', () => {
    assert.equal(replacementFor({ envelope: null }, 'dead'), null);
  });
});

describe('preferBackgroundCapable — no longer a setting at all', () => {
  const yt = { adapter: 'youtube', id: 'y1' };
  const yt2 = { adapter: 'youtube', id: 'y2' };
  const direct = { adapter: 'direct', id: 'd1' };

  it('ALWAYS puts background-capable sources first', () => {
    // `tierOf` says a `youtube` adapter is an `embed` (their terms forbid
    // background/audio-only), while direct/native is a `stream` that keeps
    // playing with the screen off.
    //
    // Unconditional now. The old `enabled` parameter came from a user toggle,
    // and there was never a sensible reason to pass `false`: given two
    // versions of one song, nobody knowingly picks the one that stops when the
    // phone locks.
    const out = preferBackgroundCapable([yt, direct, yt2]);
    assert.deepEqual(out.map((i) => i.id), ['d1', 'y1', 'y2']);
  });

  it('REORDERS, never filters', () => {
    // "Narrows the catalogue" is the copy, but a hard filter turns a song with
    // no streamable version into "no results" — silently losing a song the app
    // can demonstrably play is worse than playing it in the foreground.
    const out = preferBackgroundCapable([yt, yt2]);
    assert.equal(out.length, 2, 'a filter would have emptied this');
  });

  it('does not mutate the input', () => {
    const items = [yt, direct];
    preferBackgroundCapable(items);
    assert.deepEqual(items.map((i) => i.id), ['y1', 'd1']);
  });

  it('is stable within each group', () => {
    // Relevance order still decides among equally-capable results; this only
    // moves whole groups.
    const a = { adapter: 'direct', id: 'a' };
    const b = { adapter: 'direct', id: 'b' };
    assert.deepEqual(
      preferBackgroundCapable([a, yt, b]).map((i) => i.id),
      ['a', 'b', 'y1'],
    );
  });
});

describe('a dead track on a STATION', () => {
  // THE GAP THIS CLOSES. `shouldReportDead` required `fromQuery`, which is set
  // only for search results — so a video that died after being pooled was
  // served, silently skipped, and served again on the next visit. Neither side
  // could learn from it: the client never reported it, and the server's
  // cleanup keys on a query the station does not have.

  it('is reported even with no search query', () => {
    assert.equal(shouldReportDead(err('unavailable', true), 'youtube', null), true);
  });

  it('is still reported when it DID come from a search', () => {
    assert.equal(shouldReportDead(err('embed_blocked', true), 'youtube', 'queen'), true);
  });

  it('is not reported for a non-YouTube track', () => {
    // The server's index holds YouTube ids only; reporting an archive.org URL
    // would be a write it cannot act on.
    assert.equal(shouldReportDead(err('unavailable', true), 'direct', null), false);
  });

  it('is not reported for a network drop', () => {
    // `unavailable`/`embed_blocked` are properties of the UPLOAD; a network
    // error is a property of the moment. Reporting the latter would evict
    // working videos from everyone's catalogue over one flaky connection.
    assert.equal(shouldReportDead(err('network', true), 'youtube', null), false);
  });
});

describe('the two settings that were deleted', () => {
  // WHY THEY WENT, reported as "2 options that i don't understand, and they
  // are hard to find, are hidden by non intuitive scrolling".
  //
  // DATA SAVER did exactly one thing: `player.setPlaybackQuality('small')`.
  // Google's IFrame API docs say that call "will be no-op functions, meaning
  // they will not actually have any impact on the viewer's playback
  // experience". So the toggle promised to save data and saved none — worse
  // than absent, because someone on a metered connection would trust it.
  //
  // PREFER BACKGROUND-FRIENDLY SOURCES became automatic instead. Nobody would
  // knowingly choose the version that stops when the phone locks, and it was
  // measured to change nothing for real music anyway.
  const read = (rel: string) =>
    readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

  it('NO SETTING RESURRECTS THE NO-OP QUALITY CALL', () => {
    const adapter = read('./adapters/YouTubeAdapter.ts');
    assert.ok(
      !/setPlaybackQuality/.test(adapter),
      'setPlaybackQuality is a documented no-op — calling it cannot save data',
    );
  });

  it('neither preference is stored any more', () => {
    const prefs = read('./playerPrefs.ts');
    assert.ok(!/dataSaver/.test(prefs));
    assert.ok(!/preferBackgroundCapable/.test(prefs));
  });

  it('background-capable ordering is unconditional', () => {
    // Asserted on the SOURCE, not on `Function.length`: a default parameter
    // (`enabled = true`) does not count toward `length`, so the arity check
    // passed with the toggle reinstated. Measured — that mutation survived.
    const src = read('./recovery.ts');
    const sig = src.slice(
      src.indexOf('export function preferBackgroundCapable'),
      src.indexOf('): T[] {', src.indexOf('export function preferBackgroundCapable')),
    );
    assert.ok(!/enabled/.test(sig), 'a second parameter means the toggle came back');
    const body = src.slice(src.indexOf('): T[] {', src.indexOf('export function preferBackgroundCapable')));
    assert.ok(
      !/if \(!enabled\)/.test(body.slice(0, body.indexOf('\n}'))),
      'an early return on a flag is the toggle in disguise',
    );
  });
});
