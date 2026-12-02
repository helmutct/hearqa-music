/**
 * What the full-screen player should show when there is no track yet.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * `NowPlayingScreen` branched on `!envelope` alone. `startStation` clears the
 * queue and sets `buffering: true` BEFORE the first batch arrives — correct,
 * since the previous station's tracks are not what was asked for — so for the
 * whole round trip a listener who tapped a category read "Nothing queued yet."
 *
 * The app looked broken at the exact moment it was working. That is the
 * founder's report verbatim: "when i click a category show no music in the
 * queue while is loading, what makes the user to believe the app doesn't work."
 *
 * Extracted as a pure function because this app's tests are `node --test` with
 * no DOM harness — the decision is testable, the JSX is not.
 */

export type EmptyPlayerView =
  | { kind: 'track' }
  | { kind: 'starting'; stationName: string | null }
  | { kind: 'empty' };

export function emptyPlayerView(state: {
  hasEnvelope: boolean;
  buffering: boolean;
  stationSeed?: string | null;
}): EmptyPlayerView {
  if (state.hasEnvelope) return { kind: 'track' };
  // BUFFERING WINS over the empty message. A station that is on its way is not
  // an empty queue, and telling the listener it is empty is the whole defect.
  if (state.buffering) {
    return { kind: 'starting', stationName: state.stationSeed?.trim() || null };
  }
  return { kind: 'empty' };
}
