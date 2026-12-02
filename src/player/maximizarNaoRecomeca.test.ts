/**
 * Maximizar uma faixa que está tocando CONTINUA de onde estava.
 *
 * O RELATO, do fundador: *"a musica estaava minimizada e cliquei em ampliar
 * pra tela de producao e comecou tudo de novo, precisa continuar, isso
 * funcionava"*. E na segunda vez: *"maximixei quando estava minimizada tocando
 * pra abrir o player e recomecou ao inves de continuar"*.
 *
 * ⚠️ ESTE DEFEITO JÁ FOI CONSERTADO DUAS VEZES, E OS DOIS CONSERTOS BRIGAM.
 * O histórico, por nome de commit:
 *
 *     bddb0c0f  "minimizar nao reinicia a musica"   -> parou de SOLTAR o palco
 *     1a6b80ee  "minimizar nao para nem pula"       -> voltou a SOLTAR
 *
 * O segundo tinha razão no que viu — sem soltar, o React removia o `<div>` com
 * o iframe dentro e o browsing context era DESTRUÍDO, o que é pior que
 * recarregar. Mas ao escolher "recarregar é o mal menor" aceitou de volta o
 * recomeço, e `videoStage.ts` ficou com um comentário a dizer que o componente
 * não solta enquanto o componente solta.
 *
 * A TERCEIRA CAUSA, medida no navegador e que nenhum dos dois viu:
 *
 *     mover o mount entre pais  ->  o iframe recarrega
 *     o player recarregado      ->  getCurrentTime()=0, getDuration()=236,
 *                                   getPlayerState()=5 (CUED)
 *
 * O poll vê `d > 0`, publica `t = 0`, e a barra salta para o início ANTES de
 * `retomar()` conseguir fazer o seek. A retomada funciona — medido, um seek e
 * a posição volta a 63,2s — mas perde a corrida contra o próprio poll, e o que
 * a pessoa vê é o zero.
 *
 * (`decisoes-medidas §4.82`.)
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const src = () =>
  stripComments(
    readFileSync(fileURLToPath(new URL('./adapters/YouTubeAdapter.ts', import.meta.url)), 'utf8'),
  ).replace(/\s+/g, ' ');

test('O POLL NÃO PUBLICA POSIÇÃO ENQUANTO A RETOMADA DECORRE', () => {
  // A asserção que corresponde ao relato. Sem a guarda, o `t = 0` do iframe
  // recarregado chega à tela e a barra — e a letra com ela — volta ao início.
  assert.match(
    src(),
    /if \(d > 0 && !retomando\) timeCb/,
    'o poll voltou a publicar sem olhar a retomada — um iframe recarregado ' +
      'reporta t=0 com d válido, e esse zero é o que a pessoa vê',
  );
});

test('a retomada MARCA que está a decorrer, e desmarca em todas as saídas', () => {
  // ⚠️ UMA SAÍDA SEM DESMARCAR CONGELA A BARRA PARA SEMPRE: o poll ficaria
  // calado o resto da faixa. São três saídas — desistência, já-está-lá, e o
  // seek — e as três têm de limpar.
  const s = src();
  assert.match(s, /retomando = true;/, 'a retomada não marca o seu início');

  // ⚠️ A CONTAGEM É EXATA, e um `>=` não serve. A minha primeira versão
  // afirmava `>= 3` com quatro saídas no código — o mutante que apagava uma
  // ficou VERDE. Uma guarda que tolera a sua própria violação não é guarda.
  //
  // As quatro: a declaração, a desistência por tentativas, o já-está-lá, e o
  // seek. Se o código ganhar uma saída nova, este número sobe junto — e é
  // melhor rever este teste do que descobrir a barra congelada em uso.
  const desmarca = (s.match(/retomando = false;/g) || []).length;
  assert.equal(
    desmarca,
    4,
    `${desmarca} saídas desmarcam a retomada, e são 4 — uma saída esquecida ` +
      'deixa o poll mudo e a barra congelada até a faixa acabar',
  );
});

test('⚠️ E MANDA TOCAR, porque um iframe recarregado fica CUED', () => {
  // MEDIDO: depois do reload o estado é 5 (CUED), não 1 (PLAYING). Um seek
  // sozinho recoloca a agulha no sítio certo e deixa o som parado — para quem
  // ouve, é a mesma falha noutra forma.
  assert.match(
    src(),
    /if \(deviaTocar\) player\.playVideo\(\);/,
    'a retomada faz o seek e não manda tocar — a posição fica certa e o som não volta',
  );
});

test('e NÃO toca o que a pessoa tinha pausado', () => {
  // A direção oposta, e a que torna a guarda honesta: `deviaTocar` segue o
  // estado real do player, então uma faixa pausada continua pausada.
  const s = src();
  assert.match(s, /PlayerState\.PLAYING\) \{ deviaTocar = true;/, 'PLAYING não marca');
  assert.match(s, /PlayerState\.PAUSED\) \{ deviaTocar = false;/, 'PAUSED não desmarca');
});
