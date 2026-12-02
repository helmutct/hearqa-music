/**
 * Uma busca TOCA e MOSTRA a lista — e voltar para a tela não re-toca.
 *
 * O DEFEITO: `station` vem preenchido em toda busca, então o ramo que toca era
 * o único que rodava — e ele fazia `setResults([])`. As ~155 linhas de lista
 * desta tela, com curtir, enfileirar, tocar-a-seguir e adicionar-a-lista,
 * eram INALCANÇÁVEIS.
 *
 * ⚠️ E TOCAR CONTINUA SENDO O PRIMEIRO ATO, porque a voz é o produto. O
 * Spotify deixou de autoplay na busca de propósito — lá a barra serve para
 * achar UMA música — mas aqui "Adi, toca forró" devolvendo uma lista
 * silenciosa é o oposto do que "toca" significa, e a pesquisa mede 12s contra
 * 25-35s como a diferença entre usar e desistir.
 *
 * ⚠️ O LAÇO QUE ISTO ABRIU, achado no navegador: o efeito de montagem refaz a
 * busca de `?q=`, e ele roda DE NOVO toda vez que a tela remonta. Minimizar o
 * player desmontava `NowPlayingScreen`, remontava esta, que rebuscava e
 * REABRIA o player. A URL piscava entre `/search` e `/player` e a tela nunca
 * minimizava. Abrir o player é do GESTO, não da busca.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const SRC = stripComments(
  readFileSync(fileURLToPath(new URL('./SearchScreen.tsx', import.meta.url)), 'utf8'),
);

test('A LISTA SOBREVIVE AO PLAY', () => {
  // O ramo da estação é o único que roda; se ele limpar os resultados, a lista
  // inteira volta a ser código morto.
  const i = SRC.indexOf('if (res.station)');
  assert.notEqual(i, -1, 'precondição: o ramo da estação existe');
  const ramo = SRC.slice(i, SRC.indexOf('return;', i));
  assert.ok(
    !/setResults\(\[\]\)/.test(ramo),
    'a busca voltou a apagar os resultados — a lista com curtir/enfileirar/'
      + 'add-à-lista fica inalcançável de novo',
  );
  assert.match(ramo, /setResults\(/, 'o ramo precisa POPULAR a lista');
});

test('e a busca continua TOCANDO na hora', () => {
  const i = SRC.indexOf('if (res.station)');
  const ramo = SRC.slice(i, SRC.indexOf('return;', i));
  assert.match(
    ramo, /startStation\(/,
    'a busca deixou de tocar — uma busca falada que devolve silêncio é o '
      + 'oposto do que "toca" significa',
  );
});

test('VOLTAR À TELA NÃO REABRE O PLAYER', () => {
  // O laço: minimizar remonta esta tela, que rebusca `?q=` e reabre o player.
  const i = SRC.indexOf('if (q) void run(q');
  assert.notEqual(i, -1, 'precondição: o efeito de montagem refaz a busca');
  const chamada = SRC.slice(i, i + 120);
  assert.match(
    chamada, /abrirOPlayer:\s*false/,
    'a busca de montagem voltou a abrir o player — minimizar entra em laço e '
      + 'a tela nunca minimiza',
  );
});

test('mas uma busca DIGITADA abre', () => {
  // A outra metade: quem acabou de pedir quer ver o que está tocando.
  const i = SRC.indexOf('if (res.station)');
  const ramo = SRC.slice(i, SRC.indexOf('return;', i));
  assert.match(ramo, /opts\.abrirOPlayer.*onOpenNowPlaying\(\)/s,
    'o gesto deixou de abrir o player');
});
