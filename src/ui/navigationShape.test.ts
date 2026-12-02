/**
 * One rule per region: the header holds ACTIONS, the tab bar holds PLACES.
 *
 * THE REPORT: "search page is a tab bar, but microphone (which is a search, but
 * with auto-play) is not — 2 ways/places for very similar features."
 *
 * Right, and the split was arbitrary. Typing a song name and saying it are the
 * same intent; they differed only in input modality and whether the result
 * auto-plays. Putting them in different chrome regions asked the user to
 * classify their own intent before they could act.
 *
 * The freed slot went to the QUEUE rather than shrinking the bar to three,
 * because Settings — account, language, markets — does not deserve a quarter of
 * the primary navigation, and the queue had no reliable route on a phone at all.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import { fromPath, toPath } from '../lib/nav/routes';

const read = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

const APP = read('../App.tsx');
const TABBAR = read('./TabBar.tsx');
const HEADER = read('./AppHeader.tsx');
const PLAYER = read('../screens/NowPlayingScreen.tsx');

test('THE TAB BAR HOLDS PLACES, NOT ACTIONS', () => {
  assert.ok(!/id: 'search'/.test(TABBAR), 'search is an action — it belongs in the header');
  assert.match(TABBAR, /id: 'queue'/, 'the queue is a place and had no route on a phone');
});

test('search and the mic sit together in the header', () => {
  const i = APP.indexOf('<AppHeader>');
  assert.notEqual(i, -1);
  const header = APP.slice(i, i + 1200);
  assert.match(header, /openSearch\(\)/, 'search must be reachable from the header');
  assert.match(header, /<AmbientMicButton/, 'beside the mic');
});

test('two adjacent round buttons are not a mis-tap', () => {
  // 8px between two 44px targets under a thumb is not enough.
  assert.match(HEADER, /ml-auto flex items-center gap-3/);
});

test('⚠️ A MARCA ANCORA O CANTO: o cabeçalho atravessa, a barra desce', () => {
  // ⚠️ O DEFEITO, relatado pelo fundador: *"o logo do header do app nao fica a
  // esquerda, fica depois do menu, é estranho"*.
  //
  // MEDIDO antes: barra lateral em `x=0` com 224px, cabeçalho a começar em
  // `x=224`. O logo nunca podia chegar ao canto porque o CABEÇALHO nunca
  // chegava — ele vivia dentro do `md:pl-[var(--music-sidenav-w)]` que empurra
  // tudo para lá da barra. Depois: logo em `x=16`.
  //
  // O padrão é o de Spotify/YouTube/Gmail: a marca ancora o canto e a
  // navegação fica sob ela.
  const i = APP.indexOf('<AppHeader>');
  const j = APP.indexOf('md:pl-[var(--music-sidenav-w');
  assert.notEqual(i, -1, 'o cabeçalho sumiu do shell');
  assert.notEqual(j, -1, 'o conteúdo deixou de recuar para lá da barra');
  assert.ok(
    i < j,
    'o cabeçalho voltou para DENTRO do recuo da barra lateral — o logo recua ' +
      'para os 224px e deixa de ancorar o canto',
  );

  // ⚠️ E A BARRA LÊ A ALTURA DO CABEÇALHO, não a adivinha. É a regra que
  // `bottomChrome.test.ts` já aplica ao resto do cromo.
  const nav = read('./SideNav.tsx');
  assert.match(
    nav,
    /top-\[var\(--music-header-h/,
    'a barra lateral deixou de começar abaixo do cabeçalho — volta a cobrir o ' +
      'canto onde a marca vive',
  );
  assert.ok(
    !/\binset-y-0\b/.test(nav),
    '`inset-y-0` voltou: a barra estica de y=0 e o cabeçalho é empurrado outra vez',
  );
});

test('VOICE IS REACHABLE WHILE LISTENING', () => {
  // The expanded player renders without the app header, so the mic was
  // unreachable at exactly the moment a hands-busy listener wants it.
  //
  // ⚠️ A ASSERÇÃO ERA `/<AmbientMicButton \/>/` — a forma SEM PROPS — e ficou
  // vermelha sobre um conserto. Ela prendia o micro E, sem querer, prendia que
  // ele não recebesse `onSearch`. Com isso, uma pergunta falada que o servidor
  // não resolve morria numa frase em vez de abrir a busca editável
  // (`useAmbient.ts`, o ramo das `candidates`). O invariante é "a voz é
  // alcançável", não "o micro não tem props".
  assert.match(PLAYER, /<AmbientMicButton\b/, 'o micro sumiu do player');
});

test('⚠️ E AS DUAS FORMAS DE PEDIR ANDAM JUNTAS, também no player', () => {
  // ⚠️ RELATADO PELO FUNDADOR: *"a busca por texto nao aparece no player"*.
  //
  // O `App.tsx` escreve a regra, com a medição atrás: *"Typing and speaking
  // are the same intent ... they used to be 500px apart in different chrome,
  // so the user had to classify their own intent before they could act."* O
  // player tinha METADE do par, sob um comentário que dizia o contrário
  // (*"Search is deliberately NOT here"*) — uma desculpa, não uma decisão.
  assert.match(
    PLAYER,
    /t\('nav\.search'\)/,
    'a busca por texto saiu do player — a pessoa volta a ter de classificar a ' +
      'própria intenção antes de poder pedir',
  );
  // ⚠️ E O MICRO TEM DE RECEBER A MESMA ROTA. Sem `onSearch` a resposta que o
  // servidor não resolve não tem para onde ir.
  assert.match(
    PLAYER,
    /<AmbientMicButton onSearch=\{onSearch\} \/>/,
    'o micro do player voltou a ficar sem rota de busca — a pergunta falada ' +
      'que o servidor não resolve morre numa frase',
  );
});

test('a shared /search?q= link still opens a search', () => {
  // Search stopped being a tab but kept its URL — a link a friend was sent
  // before this change must not break.
  assert.deepEqual(fromPath('/search?q=raul%20seixas'), { kind: 'search', q: 'raul seixas' });
  assert.equal(toPath({ kind: 'search', q: 'raul seixas' }), '/search?q=raul%20seixas');
});

test('the queue has a URL of its own', () => {
  assert.deepEqual(fromPath('/queue'), { kind: 'tab', tab: 'queue' });
});

test('THE QUERY SURVIVES LEAVING THE SCREEN', () => {
  // `searchQuery` used to be cleared on any navigation away, which contradicts
  // what a header search promises: reopening it shows what you last looked for.
  assert.ok(
    !/setSearchQuery\(r\.tab === 'search' \? \(r\.q \?\? ''\) : ''\)/.test(APP),
    'navigating away must not wipe the last search',
  );
});

test('opening search closes the other pushed screens', () => {
  // Artist and playlist are pushed over the tabs too. Leaving one mounted
  // underneath makes Back land somewhere the user never chose.
  const i = APP.indexOf('const openSearch = useCallback');
  assert.notEqual(i, -1);
  const body = APP.slice(i, APP.indexOf('}, []);', i));
  assert.match(body, /setPlaylistId\(null\)/);
  assert.match(body, /setPlaylistId\(null\)/);
});
