/**
 * What to do when a track fails to play.
 *
 * WHY THIS IS ITS OWN MODULE
 * ==========================
 * The rules below decided the single most common failure in the app — tap a
 * search result, the video is deleted or region-blocked — and they lived
 * inside `handleError`, tangled with module-global state, a network call and
 * `setState`. 905 lines, zero tests, and the comments record that the copy
 * once promised a recovery the code never attempted.
 *
 * The DECISIONS are pure: given an error and what is around it, report the
 * dead id or not, advance the queue or re-resolve. Separating them from the
 * effects is what makes them testable at all — the same extraction that made
 * `autoAlign` real in the karaoke app, where its test had been asserting
 * against a copy-pasted reimplementation for months.
 *
 * `musicPlayerSingleton` keeps the effects; this file owns the choices.
 */

import type { PlaybackError } from './playbackError';

/** What the player should do next after a playback error. */
export type RecoveryAction =
  /** Nothing recoverable — leave the error on screen. */
  | { kind: 'stop' }
  /** Advance to the next track already in the queue. */
  | { kind: 'next' }
  /** Nothing to advance to; re-run the query that produced this track. */
  | { kind: 'retry-query'; query: string };

export interface RecoveryContext {
  /** How many tracks are in the queue, including the one that just died. */
  queueLength: number;
  /** The query this track came from, when it came from one. */
  fromQuery: string | null;
}

/**
 * Should the SERVER be told this video is dead?
 *
 * Only for failures that are permanent and global. A removed or private video,
 * or one whose owner disabled embedding, is unplayable for everyone forever —
 * and the resolution index has no TTL, so without this report the next person
 * asking the same thing gets the same corpse.
 *
 * Network and decode failures are deliberately excluded: they are about THIS
 * device right now. Reporting them would evict working videos from a permanent
 * index because one listener was on a bad connection — the index would decay
 * fastest for the users with the worst networks.
 */
export function shouldReportDead(
  err: PlaybackError,
  adapter: string | undefined,
  // Kept in the signature, deliberately unused: the caller has it and passing
  // it keeps the reporting call honest about WHERE the track came from, while
  // the DECISION no longer depends on it. Removing the parameter would make
  // the call site read as though a station track and a search result were
  // indistinguishable, which is the confusion that created this bug.
  _fromQuery: string | null,
): err is PlaybackError & { kind: 'unavailable' | 'embed_blocked' } {
  // NO QUERY IS STILL WORTH REPORTING. This used to `return false` when
  // `fromQuery` was null, and `fromQuery` is set only for SEARCH results — so
  // a dead track on a station was never reported at all. It was served,
  // silently skipped, and served again on the next visit, because neither side
  // could learn from it: the client stayed quiet, and the server's cleanup
  // keys on a query the station does not have.
  //
  // The videoId alone identifies the upload, which is what the server evicts.
  //
  // Only YouTube ids are in the index the server keeps — reporting an
  // archive.org URL would be a write it cannot act on.
  if (adapter !== 'youtube') return false;
  // `unavailable`/`embed_blocked` are properties of the UPLOAD; a network
  // error is a property of the moment. Reporting the latter would evict
  // working videos from every listener's catalogue on one flaky connection.
  return err.kind === 'unavailable' || err.kind === 'embed_blocked';
}

/**
 * The recovery ladder.
 *
 * A ONE-TRACK QUEUE IS THE COMMON CASE, NOT AN EDGE CASE. Playing a search
 * result sets `queue: [envelope]`, so the most frequent failure in the app
 * lands with nothing to advance to. Falling back to re-resolving the query is
 * what turns "— trying another version." from a lie into a behaviour; the
 * server excludes the id we just reported, so the same query genuinely returns
 * a different video.
 */
export function recoveryFor(err: PlaybackError, ctx: RecoveryContext): RecoveryAction {
  if (!err.recoverable) return { kind: 'stop' };
  if (ctx.queueLength > 1) return { kind: 'next' };
  if (ctx.fromQuery) return { kind: 'retry-query', query: ctx.fromQuery };
  return { kind: 'stop' };
}

/**
 * Which track to play instead, from a re-resolved search.
 *
 * Two rules, and both exist because of a specific way this goes wrong:
 *
 *   * `abstained` means the server DECLINED to pick — not that it found
 *     nothing. Auto-playing a candidate here would substitute a guess for the
 *     song the user asked for, on a surface where they cannot see what is
 *     about to play. The error stays up and the results stay tappable.
 *   * never re-play the id that just died. We reported it, but the server's
 *     eviction and this re-query race, so the dead id can still come back.
 */
export function replacementFor(
  res: {
    abstained?: boolean;
    envelope?: { src: string } | null;
    candidates?: Array<{ src: string }>;
  },
  deadSrc: string | undefined,
): { src: string } | null {
  if (res.abstained) return null;
  if (res.envelope && res.envelope.src !== deadSrc) return res.envelope;
  return res.candidates?.find((c) => c.src !== deadSrc) ?? null;
}

/**
 * Reorder results so background-capable ones come first.
 *
 * NOT A SETTING, and it should never have been one. It began as a toggle —
 * "Prefer background-friendly sources: narrows the catalogue, but lets music
 * keep playing with the screen off" — which was first COMPLETELY INERT
 * (rendered, persisted, read back by its own checkbox, consumed by nothing),
 * and then, once wired up, still the wrong shape.
 *
 * Two reasons it is a default now. Given two versions of one song, nobody
 * would knowingly choose the one that stops when the phone locks. And it was
 * measured to change nothing for real music: 6,762 of 6,762 stored candidates
 * are YouTube, and a live search across four queries returned ONE direct-audio
 * result in eight — for public-domain classical. The toggle asked the user to
 * decide something that almost never has two answers.
 *
 * `tierOf` carries the fact this needs: a `youtube` adapter is an `embed`
 * (YouTube's terms forbid background/audio-only playback, which is why
 * `selectAdapter` routes it to the IFrame API), while `direct`/native sources
 * are a `stream` and keep playing with the screen off.
 *
 * REORDER, NEVER FILTER. A hard filter turns a search with no streamable
 * version into "no results" — and a silent empty result for a song the app can
 * demonstrably play is worse than playing it in the foreground.
 */
export function preferBackgroundCapable<T extends { adapter?: string }>(
  items: readonly T[],
): T[] {
  const streams = items.filter((i) => i.adapter !== 'youtube');
  const embeds = items.filter((i) => i.adapter === 'youtube');
  return [...streams, ...embeds];
}
