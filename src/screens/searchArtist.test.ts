/**
 * Which artist a search should offer a page for.
 *
 * The row is a claim: "these results are about this person". Getting it wrong
 * in either direction is bad — offering nothing on a confident match wastes
 * the clearest case, and offering one artist for an ambiguous search sends
 * someone to the wrong page.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { artistToOffer } from './SearchScreen';
import type { MediaEnvelope } from '../lib/types';

function env(subtitle: string): MediaEnvelope {
  return { id: subtitle, kind: 'music', adapter: 'youtube', title: 't', src: 'x', subtitle } as MediaEnvelope;
}

test('a single confident match still offers its artist', () => {
  // THE CASE THE FIRST VERSION MISSED. Searching "bohemian rhapsody" returns
  // exactly ONE result, and a rule needing two agreeing ones gave it no row —
  // the clearest search in the app, with the least on offer.
  assert.equal(artistToOffer([env('Queen Official')]), 'Queen Official');
});

test('agreeing results offer the artist they agree on', () => {
  const out = artistToOffer([env('Marília Mendonça'), env('Marília Mendonça'), env('Marília Mendonça')]);
  assert.equal(out, 'Marília Mendonça');
});

test('a genuinely ambiguous search offers nobody', () => {
  // "hello" is Adele's song and Lionel Richie's. Picking one would send the
  // listener to a page they did not ask for.
  assert.equal(artistToOffer([env('Adele'), env('Lionel Richie')]), null);
});

test('no results offers nobody', () => {
  assert.equal(artistToOffer([]), null);
});

test('an unnamed upload does not become an artist', () => {
  // A blank subtitle would otherwise open a page for "".
  assert.equal(artistToOffer([env('')]), null);
});
