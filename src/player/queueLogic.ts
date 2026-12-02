/**
 * Queue DECISIONS, as pure functions.
 *
 * WHY THIS MODULE EXISTS
 * ======================
 * `musicPlayerSingleton.ts` touches `document` and `localStorage` at import
 * time, so nothing inside it can be tested without a DOM harness. But the
 * decisions it makes — which track is next, what happens at the end of a
 * queue, whether an enqueue should start playback — never needed the DOM at
 * all. Only the EFFECTS do.
 *
 * Splitting them is not cosmetic. Both of the queue bugs handled this session
 * live in `endOfQueueOutcome`:
 *
 *   * the station stopped SILENTLY when a refill failed — the player set
 *     `playing: false` and returned, so the music ended mid-listen with no
 *     explanation, in an app where every other degradation path has honest
 *     copy;
 *   * fixing that, a first attempt returned early on any exhausted station and
 *     broke repeat-all — a looping station would stop with an error instead of
 *     looping. That regression was caught by re-reading the code, not by a
 *     test, because no test could reach it.
 *
 * Same shape as `packages/media-core`: a framework-free core with a thin
 * effectful shell around it, which is the pattern this repo already uses.
 */

import type { MediaEnvelope } from '../lib/types';
import type { RepeatMode } from './playerPrefs';

/** The subset of player state the queue decisions actually read. */
export interface QueueState {
  queue: MediaEnvelope[];
  /** Index of the playing track within `queue`, or -1 when playing outside one. */
  queueIndex: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  /** Whether a station is driving this queue (vs a finite user-built list). */
  hasStation: boolean;
}

/**
 * The index to play next, or `null` when the queue has run out.
 *
 * `null` is the interesting answer — it is what routes into
 * `endOfQueueOutcome`, and conflating it with 0 is how a finite queue would
 * silently loop forever.
 */
export function nextIndexFor(
  state: QueueState,
  /** Injected so shuffle is testable; defaults to real randomness. */
  random: () => number = Math.random,
  /**
   * Track ids played recently, newest last. Shuffle avoids these so a shuffled
   * queue does not replay a song the listener just heard.
   */
  recentIds: readonly string[] = [],
): number | null {
  const { queue, queueIndex, shuffle } = state;
  if (!queue.length) return null;

  if (shuffle && queue.length > 1) {
    // A SHUFFLE BAG, not an independent coin flip per press.
    //
    // This used to pick uniformly at random, excluding only the index already
    // playing. Over a 10-track queue that replays a song roughly every 10
    // presses and can play the same track twice within three — the "why do I
    // keep hearing this song" complaint. Independent draws have no memory, so
    // no amount of randomness quality fixes it; the fix is to remember.
    //
    // Prefer tracks that are neither playing nor recently heard. When the bag
    // empties — every remaining track has been heard lately, which a short
    // queue reaches quickly — fall back to "anything but the current track",
    // because repeating beats going silent.
    const recent = new Set(recentIds);
    const bag: number[] = [];
    for (let i = 0; i < queue.length; i += 1) {
      if (i === queueIndex) continue;
      if (recent.has(queue[i]?.id)) continue;
      bag.push(i);
    }
    if (bag.length) return bag[Math.floor(random() * bag.length)];

    // Everything was heard recently. Pick from all indexes EXCEPT the current
    // one, by construction rather than by re-rolling.
    //
    // The previous `while (pick === queueIndex) pick = random()` spun forever
    // whenever `random()` returned a constant — a real hang, not merely a test
    // artifact: it needs no adversary, just an unlucky RNG or a stubbed one,
    // and it would freeze the UI thread with no way out.
    // `queueIndex` is -1 when playing outside a queue, so normalise before the
    // modulo or the result would be negative.
    const from = queueIndex < 0 ? 0 : queueIndex;
    const offset = 1 + Math.floor(random() * (queue.length - 1));
    return (from + offset) % queue.length;
  }

  const next = queueIndex + 1;
  return next < queue.length ? next : null;
}

export type EndOfQueueOutcome =
  /** Repeat-all: go back to the top. A real continuation, not a failure. */
  | { kind: 'loop' }
  /** Nothing left to play, and the user deserves to know why. */
  | { kind: 'stop'; message: string | null; messageKey?: string };

/**
 * What to do when `nextIndexFor` returns `null`.
 *
 * `refillFailed` distinguishes "the connection dropped" from "this station has
 * nothing new" — the queue length alone cannot tell them apart, and only one
 * of them is worth an apology the user can act on.
 */
export function endOfQueueOutcome(
  state: QueueState,
  opts: { refillAttempted: boolean; refillFailed: boolean },
): EndOfQueueOutcome {
  const { queue, repeatMode, hasStation } = state;

  // ⚠️ NÃO EXISTE MAIS `refill`, E DEIXÁ-LO AQUI ERA UM FIM DE FILA MUDO.
  //
  // Isto abria com `if (hasStation && !opts.refillAttempted) return { kind:
  // 'refill' }` — e o chamador, que já não implementa refil, passa
  // `refillAttempted: false` sempre. Toda busca cria uma estação, então TODA
  // fila que chegava ao fim caía num ramo `else` que só fazia
  // `setState({ playing: false })`: a música parava e nada explicava.
  //
  // O comentário daquele ramo afirmava *"'refill' cannot reach here — one
  // always has been [attempted] by this point"*. Era verdade enquanto o motor
  // existia; virou falso quando o refil saiu, e o comentário sobreviveu ao
  // fato. Medido: `endOfQueueOutcome({hasStation: true}, {refillAttempted:
  // false})` devolvia `refill`.
  //
  // A playlist inteira chega numa chamada, então o fim é o fim — e a resposta
  // abaixo já é a certa para uma estação esgotada.

  // Repeat-all is a genuine continuation and must win over any message: a user
  // who asked for looping has no reason to see an error. THIS is the branch a
  // first fix broke by returning early on every exhausted station.
  if (repeatMode === 'all' && queue.length) return { kind: 'loop' };

  if (hasStation) {
    // Key + English fallback, for the same reason as `PlaybackError`: this
    // module runs outside React and cannot call `t()`.
    return opts.refillFailed
      ? {
          kind: 'stop',
          messageKey: 'error.station.refillFailed',
          message: 'Lost the connection, so the station stopped. Tap play to pick it back up.',
        }
      : {
          kind: 'stop',
          messageKey: 'error.station.exhausted',
          message: "That's everything on this station for now — try another.",
        };
  }

  // A finite queue the user built themselves. Reaching its end is the expected
  // outcome, not a failure — an error here would be the app apologising for
  // doing exactly what was asked.
  //
  // BUT IT MUST NOT BE SILENT. `message: null` meant the music simply stopped
  // with nothing on screen, which reads as a bug even when the behaviour is
  // right. The founder's rule is that queues do not end: reaching the end
  // looks for more. For a list somebody hand-picked, "more" is an OFFER
  // rather than an assertion — appending 19 strangers to a playlist of 6 is
  // the opposite failure, and this branch's own comment is why.
  //
  // So: say the list finished, and let them continue from it. `seed` is the
  // dominant artist, so the continuation is about what they were listening to
  // rather than a station they never started.
  return {
    kind: 'stop',
    messageKey: 'queue.finished',
    message: "That's the end of the list.",
  };
}

/** How a track came to be played, which decides whether music continues after it. */
export type PlaySource =
  /** A search result, a voice ask, a shelf card, a liked song — ONE thing chosen. */
  | 'picked'
  /** A queue the user built themselves with enqueue / play-next. */
  | 'queued'
  /** Already inside a running station. */
  | 'station';

/**
 * WHERE THE UP-NEXT LIST CAME FROM. Required by `playEnvelope`, on purpose.
 *
 * THE BUG THIS TYPE ENDS. Every queue used to be assembled here, on the
 * client, and four of the five play call-sites simply never passed what that
 * needed — `ArtistScreen`, both `LibraryScreen` rows and `PlaylistScreen` all
 * called `playEnvelope(env)` bare. Forgetting was not a type error and broke
 * no test; it produced a queue of one and silence after the first track. So
 * the same bug was reported and fixed repeatedly, and every new screen
 * re-opened it.
 *
 * Making this parameter REQUIRED (no `?`, no default) turns that omission into
 * a compile error. A future screen cannot forget, because it cannot build.
 */
export type QueueSource =
  /**
   * The server sent it. `/v1/home/play` now returns `queue` + `queueSeed`,
   * built by the station engine — judged, fame-ordered, band-shuffled, half
   * the artist asked for and half neighbours. Prefer this always: it is the
   * only source that can be all of those things.
   */
  | { kind: 'server'; queue: MediaEnvelope[]; seed: string; genre: boolean }
  /**
   * The listener built this list themselves — a playlist, their liked songs,
   * an explicit enqueue. Finite BY REQUEST: appending strangers to a list
   * somebody hand-picked is the opposite failure, and `endOfQueueOutcome`
   * offers to continue rather than asserting it.
   */
  | { kind: 'user-list'; queue: MediaEnvelope[]; startIndex: number }
  /**
   * No server queue — an older server, a timed-out lookup, or a play that did
   * not come from `/play` at all (an artist page, a browse list). The player
   * fetches a station from `seed`, which is the pre-existing behaviour kept as
   * a SAFETY NET rather than as the primary path.
   *
   * `visible` is what the listener was LOOKING AT when they tapped — the other
   * rows on the artist page, the rest of the search results. It plays first,
   * and the fetched station extends past it. Without it, tapping the third of
   * twelve rows threw the other eleven away and left a queue of one until the
   * network answered.
   *
   * Deliberately not an escape hatch for lazy call-sites: it still produces a
   * full queue, it just pays a round trip to extend it.
   */
  | { kind: 'derive'; seed: string; genre: boolean; visible?: MediaEnvelope[] };

export type ContinuationOutcome =
  /** Start a station from this track's artist once it finishes. */
  | { kind: 'continue'; seed: string }
  /** Play only this. Reaching the end is the expected outcome. */
  | { kind: 'finite' };

/**
 * Whether playing one track should turn into an endless station.
 *
 * THE BIGGEST GAP IN THE APP, and it was invisible because it looked
 * deliberate. `startStation` had exactly ONE caller — the home shelf — so
 * search, voice, the library and every artist link went through `playEnvelope`,
 * which cleared the station handle. The queue was then length 1, the refill
 * gate was closed, and `endOfQueueOutcome` fell through to `stop` with a null
 * message. A person searched a song, heard it, and got SILENCE with no
 * explanation.
 *
 * The silence is right for a queue the user BUILT — the comment on that branch
 * says an error there would be "the app apologising for doing exactly what was
 * asked", which is true of `enqueue` and `play-next`. It is not true of a
 * search: nobody who types a song name is asking for one song and then quiet.
 *
 * SEEDED FROM THE ARTIST, not the title. The backend's artist branch is the
 * better engine — catalogue-first, fame-ordered, real similar-artist expansion
 * — and it was unreachable because every station the app could start was a
 * genre. Seeding "Bohemian Rhapsody" would search that phrase; seeding "Queen"
 * starts a station.
 *
 * Returns `finite` when there is no artist to seed from rather than guessing:
 * a station built on an empty seed is worse than an honest ending.
 */
export function continuationFor(
  source: PlaySource,
  artist: string,
): ContinuationOutcome {
  if (source !== 'picked') return { kind: 'finite' };
  const seed = (artist || '').trim();
  return seed ? { kind: 'continue', seed } : { kind: 'finite' };
}

/** What `playEnvelope` should commit for a given source. */
export interface QueuePlan {
  /** The list to commit, with the played track at `index`. */
  queue: MediaEnvelope[];
  index: number;
  /** Seed to hand `attachContinuation`, or "" to skip the round trip. */
  fetchSeed: string;
  fetchGenre: boolean;
  /** True for a list the listener built — see `QueueSource`. */
  finite: boolean;
}

/**
 * Turn a `QueueSource` into what the player commits. Pure, so the decision is
 * testable and the singleton keeps only the effects.
 *
 * THE POINT OF THE 'server' BRANCH is that it fetches NOTHING. The queue is
 * already in hand, so the un-awaited round trip that used to leave the queue
 * at length 1 for its whole duration — and log its failure to diagnostics
 * while telling the user nothing — simply does not happen.
 */
export function planQueue(
  envelope: MediaEnvelope,
  source: QueueSource,
): QueuePlan {
  if (source.kind === 'server') {
    // The played track leads its own queue. The server already excluded it
    // from `queue`, so prepending is what puts `queueIndex` at 0 without
    // risking the duplicate that exclusion exists to prevent.
    const queue = [envelope, ...source.queue.filter((e) => e.id !== envelope.id)];
    return {
      queue,
      index: 0,
      // Nothing to fetch — but keep the seed so a later REFILL knows what
      // station it is on. That is what `queueSeed` is for.
      fetchSeed: '',
      fetchGenre: source.genre,
      finite: false,
    };
  }
  if (source.kind === 'user-list') {
    const at = source.queue.findIndex((e) => e.id === envelope.id);
    return {
      queue: source.queue.length ? source.queue : [envelope],
      index: at >= 0 ? at : Math.max(0, source.startIndex),
      fetchSeed: '',
      fetchGenre: false,
      finite: true,
    };
  }
  // What the listener was looking at plays first; the fetched station extends
  // past it. The played track keeps its position, so "next" means what the
  // list on screen shows.
  const visible = source.visible?.length ? source.visible : [envelope];
  const at = visible.findIndex((e) => e.id === envelope.id);
  return {
    queue: visible,
    index: at >= 0 ? at : 0,
    fetchSeed: source.seed.trim(),
    fetchGenre: source.genre,
    finite: false,
  };
}

export type EnqueueOutcome =
  /** Nothing is playing — start this immediately rather than queueing behind silence. */
  | { kind: 'play-now' }
  | { kind: 'append' };

export function enqueueOutcome(nowPlaying: MediaEnvelope | null): EnqueueOutcome {
  return nowPlaying ? { kind: 'append' } : { kind: 'play-now' };
}

/**
 * Merge a refill batch into a queue, dropping anything already present.
 *
 * A station refill legitimately returns tracks the queue already holds (the
 * backend excludes by id, but the pool and the live fan-out can overlap).
 * Appending them blind puts the same song in the queue twice, which is the
 * "same song again" complaint the ranker's own dedup exists to prevent.
 */
export function dedupeIntoQueue(
  queue: MediaEnvelope[],
  incoming: MediaEnvelope[],
): MediaEnvelope[] {
  const known = new Set(queue.map((e) => e.id));
  const fresh: MediaEnvelope[] = [];
  for (const env of incoming) {
    if (!env || known.has(env.id)) continue;
    known.add(env.id); // guards duplicates WITHIN the incoming batch too
    fresh.push(env);
  }
  return fresh;
}
