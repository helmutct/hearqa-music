/**
 * Playlists must be reachable, creatable and safe to delete.
 *
 * WHAT THIS FEATURE WAS BEFORE: five backend routes, ordered-track storage
 * (`PLAYLIST#{id}#TRACK#{seq:05d}`), a 1000-track cap, and a create endpoint
 * whose own docstring says "optionally seeded with tracks (e.g. 'save this
 * queue')" — with **no client entry point at all**. `library.playlists`
 * ("Playlists") had been translated into all 8 locales for a section nobody
 * built. The client bound one of the five routes, and read the wrong field.
 *
 * So these assert the WIRING, which is the part that was missing.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import { fromPath, toPath } from '../lib/nav/routes';

const dir = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const read = (path: string) => readFileSync(path, 'utf8');
// `stripComments`, NOT a local regex: a LINE comment in `App.tsx` contains
// "`/v1/home/*`", whose `/*` made the naive block-comment pass swallow 80 lines
// of real code — including the popstate handler this file asserts on.
const strip = stripComments;

const API = strip(read(dir('../lib/api.ts')));
const APP = strip(read(dir('../App.tsx')));
const SHEET = strip(read(dir('./AddToPlaylistSheet.tsx')));
const DETAIL = strip(read(dir('../screens/PlaylistScreen.tsx')));
const QUEUE = strip(read(dir('./QueuePanel.tsx')));
const MENU = strip(read(dir('./PlaylistMenu.tsx')));
const LIBRARY = strip(read(dir('../screens/LibraryScreen.tsx')));

test('UMA PLAYLIST É EDITÁVEL, não só criável e apagável', () => {
  // Four of the five had no client binding at all, which is why a complete
  // feature looked unbuilt.
  //
  // ⚠️ E TRÊS FALTAVAM DE VERDADE — renomear, remover faixa e reordenar. A
  // edição estava INVERTIDA: a fila (efémera) sabia reordenar e remover; a
  // playlist (permanente) não sabia nenhuma das duas. O que se guarda para
  // sempre era o que não se podia arrumar.
  //
  // O nome do teste mudou com a lista: "ALL FIVE" descrevia a contagem, e a
  // contagem não é a invariante — a invariante é que nada fica meio
  // construído.
  for (const fn of [
    'fetchPlaylists',
    'createPlaylist',
    'fetchPlaylist',
    'addToPlaylist',
    'deletePlaylist',
    'renamePlaylist',
    'removeFromPlaylist',
    'reorderPlaylist',
  ]) {
    assert.match(API, new RegExp(`function ${fn}\\b`), `${fn} must exist`);
  }
});

test('⚠️ A TELA DA PLAYLIST SABE RENOMEAR, REMOVER E REORDENAR', () => {
  // ⚠️ A EDIÇÃO ESTAVA INVERTIDA, e é por isso que estas três são UMA
  // asserção. Medido antes:
  //
  //     a FILA (efémera)        reordenar ✓  remover faixa ✓  limpar ✓
  //     a PLAYLIST (permanente) reordenar ✗  remover faixa ✗  renomear ✗
  //
  // O que se guarda para sempre era o que não se podia arrumar — dentro de uma
  // playlist só havia *tocar* e *apagar tudo*.
  for (const [chamada, porque] of [
    ['renamePlaylist', 'a playlist volta a nascer com um nome que ninguém pode corrigir'],
    ['removeFromPlaylist', 'tirar uma faixa volta a exigir apagar a lista inteira'],
    ['reorderPlaylist', 'a ordem volta a ser a ordem em que se adicionou, para sempre'],
  ] as const) {
    assert.match(DETAIL, new RegExp(`${chamada}\\(`), porque);
  }
});

test('⚠️ RENOMEAR RECUSA O NOME VAZIO no cliente', () => {
  // ⚠️ ESTA ASSERÇÃO NASCEU DE UM MUTANTE SOBREVIVENTE: apagar o `!limpo` da
  // condição deixava os 772 testes verdes.
  //
  // `library.renameList` tem um fallback `|| 'Playlist'` para nunca gravar
  // string vazia — e é exactamente ESSE fallback que uma recusa no cliente
  // existe para não accionar: a pessoa apaga o nome, confirma, e a lista passa
  // a chamar-se "Playlist" sem ninguém ter escrito isso. É o mesmo `if
  // (!trimmed || busy) return` que `AddToPlaylistSheet` já faz ao criar.
  assert.match(
    DETAIL,
    /if \(!limpo(\s|\|)/,
    'renomear deixou de recusar o nome vazio — o fallback \'Playlist\' da camada '
      + 'de baixo volta a escolher o nome da lista da pessoa',
  );
});

test('⚠️ REMOVER UMA FAIXA É POR POSIÇÃO, NUNCA POR ID', () => {
  // ⚠️ TAMBÉM NASCEU DE UM MUTANTE SOBREVIVENTE: trocar o filtro por índice
  // por `filter(e => e.id !== alvo.id)` não ficava vermelho em nada.
  //
  // E é a diferença entre as duas listas: `player.removeFromQueue` filtra por
  // id de propósito (uma fila não deve ter a mesma música duas vezes), mas uma
  // playlist PODE ter — e aí tirar uma linha tiraria as duas. A posição é o
  // que identifica uma linha; o id identifica uma música.
  assert.match(
    DETAIL,
    /filter\(\(_, i\) => i !== pos\)/,
    'remover voltou a filtrar por id — numa playlist com a mesma música duas '
      + 'vezes de propósito, tirar uma tira as duas',
  );
  assert.match(
    DETAIL,
    /removeFromPlaylist\(id, pos\)/,
    'a gravação deixou de levar a POSIÇÃO — o store renumera `pos` e precisa '
      + 'de saber qual linha, não qual música',
  );
});

test('⚠️ RENOMEAR E APAGAR ESTÃO ONDE AS LISTAS SE VEEM', () => {
  // ⚠️ O DEFEITO, apontado pelo fundador: *"só dá para apagar de dentro da
  // playlist"*. A Biblioteca é o ecrã que mostra TODAS as listas, e as linhas
  // dela eram botões de abrir e mais nada: para apagar uma era preciso entrar,
  // carregar no caixote, confirmar, e ser devolvido à Home.
  assert.match(
    LIBRARY,
    /<PlaylistMenu\b/,
    'a Biblioteca voltou a listar playlists sem forma de as arrumar — '
      + 'renomear e apagar voltam a exigir entrar em cada uma',
  );
});

// ⚠️ A MESMA DECISÃO EM DOIS LUGARES, e esta é a forma de a prender.
//
// `PlaylistScreen` e `PlaylistMenu` renomeiam e apagam os dois, e NÃO podem
// partilhar a interface: lá o título é um `<h1>` editado no sítio, aqui não há
// título e o campo vem na folha. O que não pode divergir são as REGRAS — e
// este bloco corre sobre os dois ficheiros, então um terceiro ecrã que copie o
// padrão entra aqui com uma linha.
for (const [onde, src] of [
  ['PlaylistScreen', () => DETAIL],
  ['PlaylistMenu', () => MENU],
] as const) {
  test(`⚠️ ${onde}: nome vazio recusado, apagar pergunta, a tela acompanha`, () => {
    const SRC = src();
    // 1. O nome vazio. `library.renameList` tem um fallback `|| 'Playlist'`, e
    //    é esse fallback que a recusa no cliente existe para não accionar: a
    //    pessoa apaga o nome, confirma, e a lista passa a chamar-se "Playlist"
    //    sem ninguém ter escrito isso.
    assert.match(
      SRC,
      /!limpo(\s|\)|\|)/,
      `${onde} deixou de recusar o nome vazio — o fallback 'Playlist' da camada `
        + 'de baixo volta a escolher o nome da lista da pessoa',
    );
    // 2. Apagar pergunta antes. Leva a lista E as faixas, e não há desfazer.
    assert.match(
      SRC,
      /playlist\.deleteConfirm/,
      `${onde} apaga sem perguntar — a lista e as faixas vão-se, sem desfazer`,
    );
    // 3. ⚠️ CALCULAR NÃO É USAR: gravar no IndexedDB não actualiza a MEMÓRIA
    //    de onde as telas leem. É o defeito que `apagarAtualizaATela.test.ts`
    //    regista (*"deletei uma playlist, mas ela nao desapareceu"*).
    //
    //    ⚠️ CONTA AS CHAMADAS, NÃO PROCURA UMA — e isto apanhou um mutante
    //    sobrevivente. Renomear e apagar são DOIS caminhos que mudam o store,
    //    e cada um precisa do seu refresco; com `assert.match` bastava que UM
    //    deles ainda chamasse para o teste passar com o outro partido.
    const refrescos = (SRC.match(/refreshPlaylists\(\)/g) ?? []).length;
    assert.ok(
      refrescos >= 2,
      `${onde} tem ${refrescos} refrescos para DOIS caminhos que mudam o store `
        + '(renomear e apagar) — um deles muda o store e não a tela, e volta o '
        + '"tive que dar refresh na pagina"',
    );
  });
}

test('a track can be added to a playlist from every list screen', () => {
  // The same promise-shaped test as the heart: assert the capability across
  // whatever screens exist, not a checklist that goes stale.
  const renderers: string[] = [];
  for (const rel of ['../screens', '.']) {
    for (const name of readdirSync(dir(rel))) {
      if (!name.endsWith('.tsx')) continue;
      const src = strip(read(`${dir(rel)}/${name}`));
      if (/<TrackRow\b/.test(src) && !/onAddToPlaylist/.test(src)) renderers.push(name);
    }
  }
  assert.deepEqual(renderers, [], 'these list tracks with no way to save one to a playlist');
});

test('creating seeds the tracks in ONE call', () => {
  // `createPlaylist(name, tracks)` rather than create-then-append: nothing can
  // be lost between a successful create and a failed add, and it is the shape
  // the backend was written for.
  //
  // ⚠️ A ASSERÇÃO DIZIA `[envelope]` — uma faixa, entre parênteses rectos. A
  // folha passou a aceitar VÁRIAS porque guardar a FILA é a mesma operação com
  // mais faixas, e era isso que faltava para o botão de guardar poder perguntar
  // o nome. A invariante — uma chamada só — não mudou.
  assert.match(SHEET, /createPlaylist\(trimmed, envelopes\)/);
});

test('an empty playlist name is not sent', () => {
  // The server defaults it to "My playlist", but sending blank input is the
  // client shrugging rather than deciding.
  assert.match(SHEET, /if \(!trimmed \|\| busy\) return/);
});

test('DELETING ASKS FIRST', () => {
  // Irreversible: the server removes the meta AND every track row. The button
  // sits next to Back on a phone, so a one-tap delete is a mis-tap away.
  assert.match(DETAIL, /confirmDelete/);
  assert.match(DETAIL, /playlist\.deleteConfirm/);
  const confirmIdx = DETAIL.indexOf('setConfirmDelete(true)');
  const removeIdx = DETAIL.indexOf('void remove()');
  assert.ok(confirmIdx !== -1 && removeIdx !== -1 && confirmIdx < removeIdx);
});

test('⚠️ GUARDAR A FILA PERGUNTA O NOME, e guarda-a INTEIRA', () => {
  // ⚠️ ESTA ASSERÇÃO MUDOU DE MECANISMO E MANTEVE A INVARIANTE, e o defeito
  // que a motivou vale escrever: o botão fazia
  // `createPlaylist(t('playlist.saveQueue'), queue)` — a playlist ficava com o
  // nome do PRÓPRIO BOTÃO. Guardar três filas dava três linhas na Biblioteca
  // todas chamadas *"Save queue as playlist"*, e não havia renomear.
  //
  // Agora abre a mesma folha que já sabe pedir um nome, pré-preenchida com a
  // semente da estação.
  assert.match(
    QUEUE,
    /envelopes=\{queue\}/,
    'guardar deixou de levar a fila INTEIRA — o `upcoming` exclui a faixa que ' +
      'está a tocar, e "guardar esta fila" significa o conjunto que se ouve',
  );
  assert.match(
    QUEUE,
    /nomeSugerido=\{nomeSugerido\}/,
    'o nome deixou de ser sugerido — volta-se a nomear tudo igual',
  );
  // E o nome sugerido não pode voltar a ser o rótulo do botão.
  assert.ok(
    !/createPlaylist\(t\('playlist\.saveQueue'\)/.test(QUEUE),
    'a playlist voltou a ser nomeada com o rótulo do botão',
  );
});

test('THE PLAYLIST ROUTE IS WIRED INTO BACK', () => {
  // A route added to `routes.ts` but not to the popstate subscriber is a Back
  // button that silently does nothing — the exact defect `routes.ts` exists to
  // prevent, reintroduced one route at a time.
  assert.match(APP, /setPlaylistId\(r\.kind === 'playlist' \? r\.id : null\)/);
});

test('A BOOTED PLAYLIST URL IS THE SCREEN THAT OPENS', () => {
  // ⚠️ THIS RUNS THE ROUTER instead of grepping for the line that calls it.
  // The grep version pinned `if (r.kind === 'playlist') setPlaylistId(r.id)`
  // and went red when the read MOVED to initialisation — which was itself the
  // fix for a real bug: reading in an effect let a second effect mirror the
  // first render's default path over the URL, so `/library` opened the queue.
  // A test that fails on a correct change is a test measuring the wrong thing.
  assert.deepEqual(fromPath('/playlist/abc123'), { kind: 'playlist', id: 'abc123' });
  assert.deepEqual(fromPath('/library'), { kind: 'tab', tab: 'library' });
  // And the round trip, which is what "reload keeps you where you were" means.
  for (const r of [
    { kind: 'playlist', id: 'abc123' },
    { kind: 'tab', tab: 'library' },
  ] as const) {
    assert.deepEqual(fromPath(toPath(r)), r);
  }
});

test('switching tabs closes a pushed screen', () => {
  // Artist and playlist are both pushed OVER a tab. Every nav site used to
  // clear `artist` by hand; adding a second pushed screen meant remembering
  // five places, and forgetting one leaves a tab tap showing the old screen.
  assert.match(APP, /const goToTab = useCallback/);
  const body = APP.slice(APP.indexOf('const goToTab'), APP.indexOf('}, []);', APP.indexOf('const goToTab')));
  assert.match(body, /setPlaylistId\(null\)/);
  assert.match(body, /setPlaylistId\(null\)/);
  assert.ok(!/onChange=\{\(next\) => \{ setPlaylistId/.test(APP), 'nav sites must use the helper');
});

// ─────────────────────────────────────────────────────── the queue panel

test('QUEUE ROWS CAN BE REORDERED', () => {
  // `reorderQueue(from, to)` shipped in the player with ZERO callers — the
  // rule existed, the affordance did not.
  assert.match(QUEUE, /player\.reorderQueue\(move\.from, move\.to\)/);
  assert.match(QUEUE, /moveWithin\(/, 'the index conversion must come from the shared helper');
  assert.match(QUEUE, /disabled=\{!move\}/, 'the ends must be visibly unmovable');
});

test('reorder does not add a drag dependency', () => {
  // Deliberate: no drag library is installed, and this panel sits inside a
  // surface that already has swipe-down-to-collapse. A third gesture there is
  // how "the player closes when I try to move a song" happens.
  const pkg = JSON.parse(read(dir('../../package.json'))) as {
    dependencies?: Record<string, string>;
  };
  const drag = Object.keys(pkg.dependencies ?? {}).filter((d) => /dnd|drag|sortable/i.test(d));
  assert.deepEqual(drag, [], 'reorder must not cost a dependency');
});

test('CLEARING THE WHOLE QUEUE ASKS FIRST', () => {
  // No undo, and it sits directly under a column of per-row Remove buttons —
  // the panel's own comment records that it once shared their label, so a
  // destructive wipe read as one more "Remove".
  assert.match(QUEUE, /confirmClear/);
  assert.match(QUEUE, /player\.clearQueueConfirm|player\.clearQueue/);
  const idx = QUEUE.indexOf('player.clearQueue()');
  const guard = QUEUE.lastIndexOf('if (confirmClear)', idx);
  assert.ok(guard !== -1 && idx - guard < 200, 'the wipe must be behind a confirmation');
});

test('the playing track uses the shared index rule', () => {
  // `reorderQueue` re-derived `queueIndex` with an inline findIndex, which
  // returned -1 for a missing envelope only because findIndex happens not to
  // match `undefined` — luck, not rule.
  const player = stripComments(read(dir('../player/musicPlayerSingleton.ts')));
  const body = player.slice(player.indexOf('export function reorderQueue'));
  assert.match(body.slice(0, body.indexOf('\n}')), /indexOfPlaying\(queue, G\.state\.envelope\?\.id\)/);
});
