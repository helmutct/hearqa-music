/**
 * Toda superfície que COBRE o player precisa levar o transporte junto.
 *
 * O BUG, relatado pelo fundador com a fila aberta no celular: "in the playlist
 * there are no buttons of next/prior musics". A `QueueSheet` é uma folha modal
 * sobre a `NowPlayingScreen` — ela esconde os controles que estavam ali e não
 * oferecia nenhum, então enquanto a lista estava aberta não havia como pausar,
 * voltar ou avançar.
 *
 * As outras duas superfícies que renderizam `QueuePanel` NÃO precisam disto, e
 * a diferença é exatamente "cobre ou não":
 *
 *   NowPlayingScreen  o transporte é dela, logo abaixo da lista
 *   QueueScreen       é uma ABA, com a `NowPlayingBar` visível por baixo
 *   QueueSheet        modal sobre tudo  <- a única que precisava
 *
 * O teste lê a FONTE porque este app não tem harness de DOM (`node --test`), e
 * o que importa aqui é estrutural: qual componente é montado por qual.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('a folha da fila oferece transporte, porque cobre o player', () => {
  const src = read('./QueueSheet.tsx');
  assert.match(src, /<TransportControls\b/,
    'a folha cobre o player e deixaria o ouvinte sem pausar/avançar');
  assert.match(src, /import \{ TransportControls \}/,
    'o import precisa existir para o componente montar');
});

test('a folha REUSA o transporte, nunca desenha um segundo conjunto', () => {
  const src = read('./QueueSheet.tsx');
  for (const icone of ['SkipBack', 'SkipForward', 'Pause', 'Play']) {
    assert.ok(!src.includes(`<${icone}`),
      `a folha desenhou seu próprio ${icone} — dois conjuntos de botões divergem`);
  }
});

test('a aba da fila NAO duplica: a mini-barra ja esta visivel por baixo', () => {
  const app = read('../App.tsx');
  // ⚠️ A REGEX DEIXOU DE EXIGIR A MESMA LINHA. Ela era
  // `/tab === 'queue' && <QueueScreen/` e ficou vermelha quando a `QueueScreen`
  // ganhou uma segunda prop e o JSX passou a várias linhas — uma mudança
  // CORRECTA. A invariante nunca foi a formatação: é que a fila continue a ser
  // uma ABA (e por isso tenha a mini-barra por baixo, com o transporte).
  assert.match(app, /tab === 'queue' &&[\s\S]{0,40}<QueueScreen/,
    'a QueueScreen deixou de ser uma aba — reveja se ainda tem transporte');
  assert.match(app, /<NowPlayingBar\b/,
    'sem a mini-barra, a aba da fila fica sem transporte nenhum');
});
