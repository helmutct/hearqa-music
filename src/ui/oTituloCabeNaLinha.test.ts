/**
 * O título da faixa cabe ao lado da miniatura, em qualquer tamanho.
 *
 * O RELATO: *"na playlist o nome da musica nao cabe, entenda como quebrar
 * linha, e deixar bonito do lado do thumbnail para titulos de diferentes
 * tamanhos, e qual o espaco necessario"*.
 *
 * O ESPAÇO NECESSÁRIO, medido em 95 faixas reais na fonte da lista:
 *
 *     p25 252px · mediana 303px · p90 444px · máx 608px
 *
 * E a caixa do título tinha **189px**. Daí 7 de 95 caberem.
 *
 * ⚠️ E A SEGUNDA LINHA NÃO CUSTA ALTURA NENHUMA — é o achado que decidiu o
 * desenho. A linha já era mais alta que o texto: a CAPA (48px) manda, enquanto
 * título (20px) + artista (16px) usavam 36 — **12px de folga**. Com
 * `leading-[1.15]` duas linhas somam 46px, ainda dentro dos 48, então a linha
 * segue em 64px e a coluna segue mostrando 9 faixas.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const src = () =>
  stripComments(
    readFileSync(fileURLToPath(new URL('./TrackRow.tsx', import.meta.url)), 'utf8'),
  ).replace(/\s+/g, ' ');

test('O TÍTULO QUEBRA EM DUAS LINHAS, não é cortado numa', () => {
  const s = src();
  assert.match(
    s,
    /\[-webkit-line-clamp:2\]/,
    'o título voltou a uma linha só — medido, apenas 7 de 95 títulos reais cabem nela',
  );
  assert.ok(
    !/block truncate text-sm font-medium/.test(s),
    'o `truncate` voltou ao título: ele corta na PRIMEIRA linha, que é o defeito relatado',
  );
});

test('⚠️ E AS DUAS LINHAS CABEM NA ALTURA DA CAPA', () => {
  // Sem o `leading` apertado, duas linhas somam 40px + 16 do artista = 56,
  // passam dos 48px da capa, e a linha cresce de 64 para 84px — a coluna cai
  // de 9 faixas para 7. O aperto é o que torna a segunda linha gratuita.
  assert.match(
    src(),
    /leading-\[1\.15\]/,
    'o `leading` apertado saiu — as duas linhas passam a empurrar a linha para ' +
      '84px e a coluna perde duas faixas',
  );
});

test('o título mostrado é o LIMPO, não o bruto do YouTube', () => {
  // Medido: dos 94 parênteses num lote real, 88 eram proveniência. Limpar
  // baixa a mediana de 303px para 200px — é o que faz as duas linhas bastarem.
  assert.match(
    src(),
    /\{tituloDaFaixa\(envelope\.title\)\}/,
    'a lista voltou a mostrar o título bruto, com "(Official HD Video)" ocupando ' +
      'o espaço do nome da música',
  );
});

test('a MINIATURA e o texto ficam centrados um com o outro', () => {
  // "deixar bonito do lado do thumbnail": com alturas diferentes entre linhas
  // (uma ou duas), um alinhamento ao topo faria a capa flutuar. `items-center`
  // na linha resolve para qualquer altura — verificado na página: capa e bloco
  // de texto partilham o centro em 180.
  assert.match(
    src(),
    /group flex items-center gap-3/,
    'a linha deixou de centrar os seus filhos — a capa desalinha do texto ' +
      'assim que um título ocupa duas linhas',
  );
});
