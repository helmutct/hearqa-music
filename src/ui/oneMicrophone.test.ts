/**
 * ONE microphone, and a spoken search lands where a typed one does.
 *
 * THE REPORT: "there is a search page ... this search page has a microphone
 * button, this button is completly different implementation", followed by the
 * sharper question — "why audio and text are different? and why do we need to
 * searches results differents?"
 *
 * Both were right, and the second is the real defect. The search screen had
 * its OWN mic (browser recogniser, fills the box) while the header mic
 * (uploads audio, returns structured intent) sat 190px above it on the same
 * page. Two controls, different sizes, no basis for a user to choose.
 *
 * Worse, the two paths ENDED differently. `searchMusic` returns candidates
 * when the server declines to pick a winner; the search screen renders them
 * with "Did you mean one of these?", and the voice path counted them for
 * telemetry and then said it could not tell. Same query, same backend, a
 * chooser when typed and a dead end when spoken.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
/** Comments explain what was REMOVED and necessarily name it — an assertion
 *  over raw source matches that prose and passes whatever the code does. */
const strip = stripComments;

const SEARCH = strip(read('../screens/SearchScreen.tsx'));
const AMBIENT = strip(read('../lib/voice/useAmbient.ts'));
const APP = strip(read('../App.tsx'));

test('⚠️ OS DOIS MICROS NUNCA ESTÃO NO ECRÃ AO MESMO TEMPO', () => {
  // ⚠️ HÁ DOIS `<AmbientMicButton>` NO APP, e isso é correcto: o cabeçalho
  // não é montado no player (`if (expanded)` devolve só o `NowPlayingScreen`),
  // então o player precisa do seu. `navigationShape.test.ts` prende isso por
  // nome — *"VOICE IS REACHABLE WHILE LISTENING"*.
  //
  // O QUE ESTE TESTE PRENDE é a razão de os dois não serem "dois microfones":
  // os ramos são exclusivos. Se alguém passar a montar o cabeçalho no player,
  // os dois aparecem juntos e a regra deste ficheiro quebra em silêncio —
  // `oneMicrophone` enumera superfícies À MÃO e o player nunca entrou na lista.
  assert.match(
    APP,
    /if \(expanded\) \{/,
    'o ramo exclusivo do player sumiu — o cabeçalho pode passar a montar ao ' +
      'lado do player e os dois microfones ficam no ecrã juntos',
  );
});

test('THE SEARCH SCREEN HAS NO MICROPHONE OF ITS OWN', () => {
  // The header mic renders on every screen, so any mic here is the second one.
  assert.ok(!/<Mic\b/.test(SEARCH), 'a second microphone on the search page');
  assert.ok(!/startVoice/.test(SEARCH), 'the second capture path must be gone');
  assert.ok(
    !/captureUtterance|UtteranceHandle|isVoiceInputSupported/.test(SEARCH),
    'the search screen must not drive a recogniser directly',
  );
});

test('the typed search box survives', () => {
  // Deleting the mic must not cost typing. It is the RECOVERY path when voice
  // fails — a foreign band name, a noisy room, a denied permission — and the
  // one place a user can correct what was heard.
  assert.match(SEARCH, /<input/, 'typing is how a user recovers from bad voice');
  assert.match(SEARCH, /search\.placeholder/);
});

test('A SPOKEN SEARCH REACHES THE SAME PICKER AS A TYPED ONE', () => {
  // The invariant behind "why do we need two different search results".
  assert.match(
    AMBIENT,
    /if \(onSearch && res\.candidates\?\.length\) \{[\s\S]{0,80}onSearch\(query\)/,
    'an abstention with candidates must route to the search screen, not apologise',
  );
});

test('the app actually wires the route', () => {
  // `onSearch` unwired is the same dead end with extra code.
  assert.match(APP, /onSearch=\{/, 'App must pass the route to the mic');
  // `openSearch`, not a tab change. Search left the tab bar — it and the mic
  // are both header ACTIONS now, because typing and speaking are the same
  // intent and were 500px apart in different chrome. The helper also clears the
  // artist/playlist pushes, which a bare `setSearchOpen` would leave mounted
  // underneath.
  assert.match(APP, /openSearch\(q\)/, 'a spoken search must open the search screen');
});

test('no orphaned voice module is left behind', () => {
  // `speechLocale.ts` had exactly one caller — the deleted button.
  let orphan = false;
  try {
    readFileSync(fileURLToPath(new URL('../lib/speechLocale.ts', import.meta.url)));
    orphan = true;
  } catch {
    /* deleted, as intended */
  }
  assert.ok(!orphan, 'speechLocale.ts lost its only caller and must be deleted');
});
