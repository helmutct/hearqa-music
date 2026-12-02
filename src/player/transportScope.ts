/**
 * Which transport controls make sense for what is currently playing.
 *
 * THE REPORT: "we have new buttons in the player like shuffle or repeat list.
 * but this only makes sense for playlists, not for searches, correct?"
 *
 * Correct, and the reason is what the queue actually contains. Tapping a
 * search result calls `playEnvelope` WITHOUT `keepQueue`, which sets
 * `queue: [envelope]` — a queue of ONE — and attaches a station behind it. In
 * that state:
 *
 *   shuffle      `nextIndexFor` guards on `queue.length > 1`, so pressing it
 *                does literally nothing.
 *   repeat-all   loops a single song forever.
 *   repeat-one   the only one of the three that means anything.
 *
 * Two of three controls are decorative — the same defect as the settings
 * toggles that were just deleted: a control that cannot do anything is worse
 * than an absent one, because the user assumes it worked.
 *
 * THE LINE IS NOT "PLAYLIST vs SEARCH", though that is where it shows. It is
 * FINITE LIST vs ENDLESS STATION. A queue the listener assembled — a playlist,
 * liked songs, "add to queue" — is a fixed set of songs where order and
 * looping are real choices. A station refills itself forever, so shuffling its
 * lookahead buffer reorders something the user never chose and repeat-all
 * fights the refill.
 *
 * Deliberately NOT hiding these on a one-track finite queue: "play this song,
 * then repeat it" is a real request, and repeat-one serves it. Only shuffle is
 * meaningless there, and it is meaningless for the honest reason that there is
 * nothing to shuffle.
 */

export interface TransportScope {
  /** Reordering a set the listener chose. Needs at least two of them. */
  showShuffle: boolean;
  /** Looping a finite set, or one track. */
  showRepeat: boolean;
}

export function transportScopeFor(state: {
  queueLength: number;
  hasStation: boolean;
}): TransportScope {
  // A station is endless by construction: its queue is a lookahead buffer that
  // refills, not a list. Neither control describes anything the user picked.
  if (state.hasStation) return { showShuffle: false, showRepeat: false };
  return {
    showShuffle: state.queueLength > 1,
    showRepeat: state.queueLength > 0,
  };
}
