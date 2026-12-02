/**
 * Where an utterance goes — asserted on BEHAVIOUR, not on the source text.
 *
 * The previous guards for this were `hook.indexOf(...)` checks. Mutation
 * testing killed them: disabling the branch (`false &&`) and deleting its
 * `return` so an ask ALSO ran the music search both left every guard green.
 * These call the real function and read the answer.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { routeIntent } from './routeIntent';
import type { VoiceIntent } from '../api';

function intent(over: Partial<VoiceIntent> = {}): VoiceIntent {
  return {
    addressed: true,
    verb: 'none',
    artist: '',
    title: '',
    query: '',
    spoken_language: '',
    confidence: 0.9,
    ...over,
  } as VoiceIntent;
}

test('THE BUG: an ask outside the six verbs must NOT reach the music search', () => {
  // "what does my contract say?" used to be routed to `searchMusic`, which
  // looked for those words on YouTube. This is the whole reason the escalation
  // and the `other_request` field exist.
  const route = routeIntent(
    intent({ other_request: true, query: 'what does my contract say?' }),
  );
  assert.equal(route.kind, 'ask');
  assert.notEqual(route.kind, 'search');
});

test('the ask carries the words the speaker actually used', () => {
  const route = routeIntent(intent({ other_request: true, query: "what's on TV tonight?" }));
  assert.deepEqual(route, { kind: 'ask', query: "what's on TV tonight?" });
});

test('naming music still goes to the search — the fast path is untouched', () => {
  // The escalation must not capture ordinary playback. If it did, every
  // "play Pink Floyd" would pay for a tool loop.
  assert.deepEqual(routeIntent(intent({ verb: 'search', query: 'Pink Floyd' })), {
    kind: 'search',
    query: 'Pink Floyd',
  });
});

test('a bare transport verb stays zero-network', () => {
  const verbs = ['play', 'pause', 'next', 'previous', 'stop', 'favorite'] as const;
  for (const verb of verbs) {
    assert.deepEqual(routeIntent(intent({ verb })), { kind: 'transport', verb });
  }
});

test('other_request wins over a transport verb', () => {
  // Should the model ever set both, the ASK is the honest reading: the field
  // means the speaker asked something the verb cannot carry. Routing to
  // transport would act on the wrong thing, loudly, across a room.
  const route = routeIntent(
    intent({ verb: 'play', other_request: true, query: 'who won the game?' }),
  );
  assert.equal(route.kind, 'ask');
});

test('other_request with nothing asked does NOT spend a tool call', () => {
  // The field says something was asked; an empty query means there is no ask
  // to forward. Posting "" to the loop pays a model call to be told nothing
  // was said.
  assert.deepEqual(routeIntent(intent({ other_request: true, query: '   ' })), {
    kind: 'transport',
    verb: 'none',
  });
});

test('unaddressed audio is discarded before anything else is considered', () => {
  // A television can say a whole sentence. `addressed=false` must win even
  // when every other field looks like a real request.
  assert.deepEqual(
    routeIntent(intent({ addressed: false, other_request: true, query: 'play something' })),
    { kind: 'not_heard' },
  );
});

test('whitespace around a real query is not a query of its own', () => {
  assert.deepEqual(routeIntent(intent({ verb: 'search', query: '  Raul Seixas  ' })), {
    kind: 'search',
    query: 'Raul Seixas',
  });
});
