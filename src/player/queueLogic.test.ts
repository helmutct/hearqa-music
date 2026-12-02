/**
 * Queue decisions — the two bugs handled this session both live here.
 *
 *   1. A failed station refill stopped the music SILENTLY. `playing: false`
 *      and nothing else, in an app where every other degradation path has
 *      honest copy.
 *   2. The first fix for (1) broke repeat-all: a looping station stopped with
 *      an error instead of looping. Caught by re-reading the code, not by a
 *      test — because until this module existed, no test could reach it.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  dedupeIntoQueue,
  endOfQueueOutcome,
  continuationFor,
  enqueueOutcome,
  nextIndexFor,
  type QueueState,
} from './queueLogic';
import type { MediaEnvelope } from '../lib/types';

function env(id: string): MediaEnvelope {
  return { id, kind: 'music', adapter: 'youtube', title: id, src: id } as MediaEnvelope;
}

function state(over: Partial<QueueState> = {}): QueueState {
  return {
    queue: [env('a'), env('b'), env('c')],
    queueIndex: 0,
    shuffle: false,
    repeatMode: 'off',
    hasStation: false,
    ...over,
  };
}

// --- nextIndexFor ----------------------------------------------------------

test('plays the following track in order', () => {
  assert.equal(nextIndexFor(state({ queueIndex: 0 })), 1);
  assert.equal(nextIndexFor(state({ queueIndex: 1 })), 2);
});

test('returns null at the end rather than wrapping silently', () => {
  // null is what routes into endOfQueueOutcome. Returning 0 here would make a
  // finite user-built queue loop forever with no way to stop.
  assert.equal(nextIndexFor(state({ queueIndex: 2 })), null);
});

test('an empty queue has no next track', () => {
  assert.equal(nextIndexFor(state({ queue: [], queueIndex: -1 })), null);
});

test('shuffle never hands back the track already playing', () => {
  // A "next" that replays the current song reads as a broken button. The
  // generator below returns the current index first, so a naive implementation
  // would hand it straight back.
  const picks = [0, 0, 0, 2];
  let i = 0;
  const rigged = () => picks[Math.min(i++, picks.length - 1)] / 3;

  assert.notEqual(nextIndexFor(state({ queueIndex: 0, shuffle: true }), rigged), 0);
});

test('shuffle on a single-track queue does not spin forever', () => {
  // With one track the "not the current index" rule is unsatisfiable — it must
  // fall through to the sequential path instead of looping.
  assert.equal(nextIndexFor(state({ queue: [env('a')], queueIndex: 0, shuffle: true })), null);
});

// --- endOfQueueOutcome -----------------------------------------------------

test('O FIM DE UMA ESTAÇÃO É UM FIM, NÃO UM PEDIDO DE REFIL', () => {
  // ⚠️ ESTE TESTE PRENDIA O CONTRÁRIO, e estava certo enquanto o motor
  // existia: uma estação pedia mais faixas antes de desistir.
  //
  // Com o refil removido, `refill` virou um fim de fila MUDO. O chamador passa
  // `refillAttempted: false` (não há mais tentativa a relatar), então toda
  // fila com estação — ou seja, toda busca — caía num ramo `else` que só fazia
  // `setState({ playing: false })`. A música parava e nada explicava.
  //
  // A playlist inteira chega numa chamada agora, então o fim é o fim e a
  // pessoa merece ouvir isso.
  const out = endOfQueueOutcome(
    state({ hasStation: true }),
    { refillAttempted: false, refillFailed: false },
  );
  assert.equal(out.kind, 'stop');
  assert.ok('messageKey' in out && out.messageKey,
    'um fim de estação sem mensagem é a música parando em silêncio');
});

test('REGRESSION: repeat-all loops instead of stopping with an error', () => {
  // The bug this test exists for. A first fix returned early on any exhausted
  // station, so a looping station stopped and showed an error the user had no
  // reason to see.
  const out = endOfQueueOutcome(
    state({ hasStation: true, repeatMode: 'all' }),
    { refillAttempted: true, refillFailed: true },
  );
  assert.equal(out.kind, 'loop');
});

test('repeat-all with an empty queue has nothing to loop', () => {
  const out = endOfQueueOutcome(
    state({ queue: [], repeatMode: 'all' }),
    { refillAttempted: true, refillFailed: false },
  );
  assert.equal(out.kind, 'stop');
});

test('REGRESSION: a failed refill explains itself instead of going quiet', () => {
  const out = endOfQueueOutcome(
    state({ hasStation: true }),
    { refillAttempted: true, refillFailed: true },
  );
  assert.equal(out.kind, 'stop');
  assert.ok(out.kind === 'stop' && out.message, 'the music stopped with no explanation');
  assert.match(out.kind === 'stop' ? out.message! : '', /connection/i);
});

test('an exhausted station says so, and differently from a dropped connection', () => {
  const dry = endOfQueueOutcome(
    state({ hasStation: true }),
    { refillAttempted: true, refillFailed: false },
  );
  const broken = endOfQueueOutcome(
    state({ hasStation: true }),
    { refillAttempted: true, refillFailed: true },
  );

  assert.ok(dry.kind === 'stop' && dry.message);
  assert.ok(broken.kind === 'stop' && broken.message);
  assert.notEqual(
    dry.kind === 'stop' ? dry.message : '',
    broken.kind === 'stop' ? broken.message : '',
    'a dry station and a dead connection must not read the same',
  );
});

test('the end of a user-built queue is not an error, and not silent either', () => {
  // Reaching the end of a list you assembled yourself is the expected outcome.
  // Apologising for it would be the app apologising for doing as it was told.
  //
  // BUT `message: null` MEANT SILENCE, and silence reads as a bug even when
  // the behaviour is right — the music simply stopped with nothing on screen.
  // This test used to assert the null; it now asserts the INTENTION it stood
  // for, which is what it always meant: say what happened, do not apologise.
  const out = endOfQueueOutcome(
    state({ hasStation: false }),
    { refillAttempted: false, refillFailed: false },
  );
  assert.equal(out.kind, 'stop');
  const msg = out.kind === 'stop' ? (out.message ?? '') : '';
  assert.notEqual(msg, '', 'the end of a list must not be silent');
  for (const apology of ['sorry', 'error', 'failed', 'could not', "couldn't"]) {
    assert.ok(
      !msg.toLowerCase().includes(apology),
      `apologising for doing what was asked: ${msg}`,
    );
  }
});

test('every station stop message is plain English', () => {
  for (const failed of [true, false]) {
    const out = endOfQueueOutcome(
      state({ hasStation: true }),
      { refillAttempted: true, refillFailed: failed },
    );
    const msg = out.kind === 'stop' ? (out.message ?? '') : '';
    assert.doesNotMatch(msg, /\b\d{3}\b|HTTP|error \d/i, `leaks a code: ${msg}`);
  }
});

// --- enqueueOutcome --------------------------------------------------------

test('enqueueing into a silent player starts playback', () => {
  // Otherwise the track queues behind nothing and the user hears silence
  // after pressing a button labelled "play".
  assert.equal(enqueueOutcome(null).kind, 'play-now');
});

test('enqueueing while something plays appends', () => {
  assert.equal(enqueueOutcome(env('a')).kind, 'append');
});

// --- dedupeIntoQueue -------------------------------------------------------

test('a refill never re-adds what the queue already holds', () => {
  const fresh = dedupeIntoQueue([env('a'), env('b')], [env('b'), env('c')]);
  assert.deepEqual(fresh.map((e) => e.id), ['c']);
});

test('duplicates WITHIN one batch are collapsed too', () => {
  // The backend can return the same song under two ids across the pool and the
  // live fan-out; appending both is the "same song twice" complaint.
  const fresh = dedupeIntoQueue([], [env('a'), env('a'), env('b')]);
  assert.deepEqual(fresh.map((e) => e.id), ['a', 'b']);
});

test('a fully-duplicate batch adds nothing rather than erroring', () => {
  assert.deepEqual(dedupeIntoQueue([env('a')], [env('a')]), []);
});

// --- shuffle must not replay what was just heard ---------------------------
//
// Shuffle used to draw uniformly at random, excluding only the index already
// playing. Independent draws have no memory: over a 10-track queue that
// replays a song roughly every 10 presses and can repeat one within three —
// the "why do I keep hearing this song" complaint. No improvement to the
// randomness fixes that; the fix is to REMEMBER, so this is a shuffle bag.

test('shuffle never picks a track heard recently', () => {
  const queue = ['a', 'b', 'c', 'd', 'e'].map(env);
  const recent = ['b', 'c', 'd'];
  const s = state({ queue, queueIndex: 0, shuffle: true });

  // Sweep the whole random range: every draw must avoid the recent set AND
  // the current index, leaving 'e' as the only legal answer.
  for (let i = 0; i < 100; i += 1) {
    const r = i / 100;
    const pick = nextIndexFor(s, () => r, recent);
    assert.equal(queue[pick!].id, 'e', `random()=${r.toFixed(2)} picked a recent track`);
  }
});

test('shuffle still advances when EVERY track was heard recently', () => {
  // The bag is empty here. Repeating beats going silent, so it must still
  // return something playable — just never the track already playing.
  const queue = ['a', 'b', 'c'].map(env);
  const recent = ['a', 'b', 'c'];
  const s = state({ queue, queueIndex: 1, shuffle: true });

  for (let i = 0; i < 20; i += 1) {
    const r = i / 20;
    const pick = nextIndexFor(s, () => r, recent);
    assert.notEqual(pick, null, 'shuffle went silent instead of repeating');
    assert.notEqual(pick, 1, 'shuffle handed back the track already playing');
  }
});

test('shuffle spreads across the queue rather than favouring one index', () => {
  // Pins that the bag is indexed by the RANDOM draw, not collapsed to a
  // constant: a bag implementation that always returned bag[0] would pass the
  // "avoids recent" test above but replay one song forever.
  const queue = ['a', 'b', 'c', 'd'].map(env);
  const s = state({ queue, queueIndex: 0, shuffle: true });
  const seen = new Set<string>();
  for (let i = 0; i < 20; i += 1) seen.add(queue[nextIndexFor(s, () => i / 20, [])!].id);

  assert.ok(seen.size >= 3, `shuffle only ever reached ${[...seen].join(',')}`);
  assert.ok(!seen.has('a'), 'shuffle replayed the current track');
});

test('shuffle with no history behaves as before', () => {
  // The default argument keeps every existing caller working.
  const queue = ['a', 'b', 'c'].map(env);
  const s = state({ queue, queueIndex: 0, shuffle: true });
  const pick = nextIndexFor(s, () => 0.5);
  assert.notEqual(pick, null);
  assert.notEqual(pick, 0);
});

test('a constant random() cannot hang the picker', () => {
  // The fallback used to re-roll until it differed from the current index, so
  // a constant RNG spun forever and froze the UI thread. Every constant must
  // return promptly.
  const queue = ['a', 'b', 'c'].map(env);
  const recent = ['a', 'b', 'c'];
  for (const c of [0, 0.25, 0.5, 0.75, 0.999999]) {
    const pick = nextIndexFor(state({ queue, queueIndex: 2, shuffle: true }), () => c, recent);
    assert.notEqual(pick, 2, `random()=${c} handed back the current track`);
    assert.ok(pick !== null && pick >= 0 && pick < queue.length);
  }
});

test('shuffle from outside a queue (queueIndex -1) stays in range', () => {
  const queue = ['a', 'b', 'c'].map(env);
  for (const c of [0, 0.5, 0.999999]) {
    const pick = nextIndexFor(state({ queue, queueIndex: -1, shuffle: true }), () => c, ['a', 'b', 'c']);
    assert.ok(pick !== null && pick >= 0 && pick < queue.length, `got ${pick}`);
  }
});

// ── Continuation ──────────────────────────────────────────────────────────
//
// Measured on the live app: `startStation` had ONE caller (the home shelf), so
// searching a song, saying "Adi, play X", or tapping a liked song each played
// exactly one track and then went silent — no message, no continuation. Six of
// the eight ways to start music ended that way.

test('a searched song is followed by more music', () => {
  const out = continuationFor('picked', 'Queen');
  assert.deepEqual(out, { kind: 'continue', seed: 'Queen' });
});

test('the continuation is seeded from the ARTIST, not the song', () => {
  // Seeding the title would search that phrase; seeding the artist reaches the
  // backend's artist engine (catalogue-first, fame-ordered, similar artists) —
  // which nothing in the app could reach before.
  const out = continuationFor('picked', 'Marília Mendonça');
  assert.equal(out.kind === 'continue' && out.seed, 'Marília Mendonça');
});

test('a queue the user built themselves still ends in silence', () => {
  // enqueue / play-next are an explicit finite list. Turning those into an
  // endless station would be the app overriding what was asked for.
  assert.deepEqual(continuationFor('queued', 'Queen'), { kind: 'finite' });
});

test('a track already inside a station does not start a second one', () => {
  assert.deepEqual(continuationFor('station', 'Queen'), { kind: 'finite' });
});

test('an unknown artist ends honestly rather than seeding an empty station', () => {
  // A station on "" searches nothing and returns nothing, which reads to the
  // user as broken. Stopping is the better answer.
  for (const artist of ['', '   ']) {
    assert.deepEqual(continuationFor('picked', artist), { kind: 'finite' });
  }
});
