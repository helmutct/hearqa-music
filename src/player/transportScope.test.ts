/**
 * Shuffle and repeat must describe something the listener actually chose.
 *
 * THE REPORT: "we have new buttons in the player like shuffle or repeat list.
 * but this only makes sense for playlists, not for searches, correct?"
 *
 * Correct, and worse than it sounds. Tapping a search result calls
 * `playEnvelope` without `keepQueue`, which sets `queue: [envelope]` — a queue
 * of ONE — then attaches a station behind it. `nextIndexFor` guards shuffle on
 * `queue.length > 1`, so the button did literally nothing, and repeat-all
 * looped a single song forever.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import {
  DEFAULT_PANEL,
  layoutFor,
  lyricsWorthShowing,
  showsLyricStrip,
} from '../screens/playerLayout';
import { transportScopeFor } from './transportScope';

test('A PLAYLIST GETS BOTH — it is a list the user assembled', () => {
  const s = transportScopeFor({ queueLength: 12, hasStation: false });
  assert.deepEqual(s, { showShuffle: true, showRepeat: true });
});

test('a station gets NEITHER, however long its buffer looks', () => {
  // The queue here is a refilling lookahead, not a set. Shuffling it reorders
  // something nobody picked; repeat-all fights the refill.
  assert.deepEqual(transportScopeFor({ queueLength: 30, hasStation: true }), {
    showShuffle: false,
    showRepeat: false,
  });
});

test('THE SEARCH CASE: one track with a station behind it', () => {
  // Exactly what `playEnvelope` leaves behind for a tapped search result.
  assert.deepEqual(transportScopeFor({ queueLength: 1, hasStation: true }), {
    showShuffle: false,
    showRepeat: false,
  });
});

test('one finite track keeps repeat but not shuffle', () => {
  // "Play this song, then keep repeating it" is a real request and repeat-one
  // serves it. Shuffle is meaningless because there is nothing to shuffle —
  // which is the honest reason, not a policy.
  assert.deepEqual(transportScopeFor({ queueLength: 1, hasStation: false }), {
    showShuffle: false,
    showRepeat: true,
  });
});

test('an empty player offers nothing', () => {
  assert.deepEqual(transportScopeFor({ queueLength: 0, hasStation: false }), {
    showShuffle: false,
    showRepeat: false,
  });
});

// ───────────────────────────────────────────────── the wiring, not the rule

test('the toolbar uses the rule instead of `size` alone', () => {
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('../ui/TransportControls.tsx', import.meta.url)), 'utf8'),
  );
  assert.match(src, /transportScopeFor\(\{[\s\S]{0,120}hasStation/);
  assert.match(src, /\{showShuffle && \(/, 'shuffle must be gated by the rule');
  assert.match(src, /\{showRepeat && \(/, 'repeat must be gated by the rule');
});

test('THE ROVING INDEX COUNTS WHAT ACTUALLY RENDERS', () => {
  // The count was `size === 'full' ? 5 : 3`. Making two of those five
  // conditional without changing it points the toolbar's single tab stop at a
  // button that is not there — which is the exact failure the component's own
  // comment warns about ("a fixed count would leave the roving index pointing
  // at a button that does not exist"), reintroduced by this change.
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('../ui/TransportControls.tsx', import.meta.url)), 'utf8'),
  );
  assert.match(
    src,
    /useRovingRow\(3 \+ \(showShuffle \? 1 : 0\) \+ \(showRepeat \? 1 : 0\)\)/,
    'the tab-stop count must be derived from the rendered buttons',
  );
  assert.ok(
    !/useRovingRow\(size === 'full' \? 5 : 3\)/.test(src),
    'a fixed count is stale the moment a button becomes conditional',
  );
});

test('lyrics open by default, and close themselves on a track with none', () => {
  // ASSERTED AGAINST THE RULES, NOT THE SOURCE TEXT. This used to match
  // /useState<Panel>\('lyrics'\)/ against the component, which broke the moment
  // the type was renamed while the behaviour was unchanged — and, worse, would
  // have passed just as happily if the default had been correct in a component
  // that never rendered it. Both facts now live in `playerLayout.ts`.
  assert.equal(DEFAULT_PANEL, 'lyrics', 'the karaoke strip is the default view');
  assert.equal(
    showsLyricStrip(layoutFor(390), DEFAULT_PANEL),
    true,
    'the default must actually put the strip on a phone',
  );
  assert.equal(
    lyricsWorthShowing(false),
    false,
    'a track with no words must not open on "No lyrics for this one"',
  );
  assert.equal(
    lyricsWorthShowing(null),
    true,
    'an unsettled lookup keeps the strip up rather than flashing it in after',
  );

  // The one part that is genuinely about the component: a new track has to
  // re-ask, or one silent song suppresses the lyrics of the next.
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('../screens/NowPlayingScreen.tsx', import.meta.url)), 'utf8'),
  );
  assert.match(
    src,
    /useEffect\(\(\) => setHasLyrics\(null\), \[envelope\?\.id\]\)/,
    'a new track is a new question — otherwise one silent song suppresses the next',
  );
});

// ────────────────────────────────── the state that feeds the rule

test('A STATION SAYS IT IS A STATION', () => {
  // `transportScopeFor` is only as good as `hasStation`: a queue the listener
  // did not assemble must not offer shuffle and repeat, which are meaningless
  // on it. The input used to be wrong — `attachContinuation` appended a
  // refilling queue while leaving `state.station` at null.
  //
  // ⚠️ `attachContinuation` IS GONE, along with the whole refill. What was
  // true about it is still true about `startStation`, which is now the only
  // thing that puts a station on screen.
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8'),
  );
  const i = src.indexOf('export async function startStation');
  assert.notEqual(i, -1, 'startStation must exist');
  const body = src.slice(i, src.indexOf('\n}', i));
  assert.match(
    body,
    /station: \{ seed: params\.seed, genre: params\.genre \}/,
    'a station must report itself as one, or the transport offers the wrong controls',
  );
});

test('the player no longer narrates its own tier', () => {
  // "Plays while the app is open / The screen stays on so the music keeps
  // playing" rendered whenever `tierOf(envelope) === 'embed'` — which is
  // `adapter === 'youtube'`, i.e. 6,762 of 6,762 stored candidates. A banner
  // that is always on carries no information; it is permanent chrome over the
  // thing the user opened the screen to see.
  const screen = stripComments(
    readFileSync(fileURLToPath(new URL('../screens/NowPlayingScreen.tsx', import.meta.url)), 'utf8'),
  );
  assert.ok(!/tier\.foregroundOnly/.test(screen));
  assert.ok(!/tier\.screenStaysOn/.test(screen));
});

