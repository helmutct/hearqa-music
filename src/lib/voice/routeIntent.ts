/**
 * Where one understood utterance goes. Pure, so it can be TESTED.
 *
 * WHY THIS IS NOT JUST AN `if` INSIDE THE HOOK. It was, and the guards written
 * for it were source-text assertions — "the branch appears before the search
 * call". Mutation testing killed them: wrapping the condition in `false &&`,
 * and deleting the `return` so the ask ALSO fell through to the music search,
 * both left every guard green. A test that greps the code cannot see behaviour,
 * and the behaviour is the entire point: "what does my contract say?" reaching
 * `searchMusic` is the bug this exists to prevent.
 *
 * `useAmbient` has no test renderer in this repo (the suite is `node:test` over
 * plain modules), so the choice was to add a React testing dependency for one
 * branch, or to make the decision a value. A value is smaller and truer: the
 * routing rule is not React, and nothing about it needs a component to exist.
 */

import type { VoiceIntent } from '../api';

export type IntentRoute =
  /** Nothing was addressed to us — a pocket tap, a room, a television. */
  | { kind: 'not_heard' }
  /** An ask the six transport verbs cannot express. Goes to the tool loop. */
  | { kind: 'ask'; query: string }
  /** A bare transport verb: play, pause, next, previous, stop, favorite. */
  | { kind: 'transport'; verb: string }
  /** Music was named. Goes to the paid search. */
  | { kind: 'search'; query: string };

export function routeIntent(intent: VoiceIntent): IntentRoute {
  if (!intent.addressed) return { kind: 'not_heard' };

  const query = intent.query.trim();

  // THE ESCALATION COMES FIRST, and it is checked BEFORE the query branch.
  //
  // `other_request` is a separate field rather than a seventh verb: the verb
  // list is the transport vocabulary, and putting a non-verb in it invites the
  // model to return it for ordinary playback.
  //
  // `&& query` because the field says something was asked; with nothing in
  // `query` there is no ask to forward, and posting an empty string to a tool
  // loop spends a model call to be told nothing was said.
  if (intent.other_request && query) return { kind: 'ask', query };

  // A TRANSPORT VERB WITH NOTHING NAMED IS ZERO NETWORK.
  //
  // The guard is emptiness, not the verb: "play Pink Floyd" also arrives as
  // verb `play`, and resuming whatever was already loaded would silently
  // ignore the request. The model is told to return `search` when a name was
  // spoken, but relying on that alone would make one prompt wording the
  // difference between playing the right song and the wrong one.
  if (!query) return { kind: 'transport', verb: intent.verb };

  return { kind: 'search', query };
}
