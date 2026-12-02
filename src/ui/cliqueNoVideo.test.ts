/**
 * O que um clique na moldura do vídeo significa, por dispositivo.
 *
 * ⚠️ O DEFEITO: *"cliquei na tela com o mouse e nao pausou"*. Clicar no vídeo
 * nunca pausou — o toque já estava ocupado a mostrar/esconder os controlos, e
 * `VideoOrArtwork` não tinha `onClick` nenhum.
 *
 * ⚠️ E O CONSERTO NÃO PODE ATROPELAR O QUE LÁ ESTAVA, que é o cerne deste
 * ficheiro: no telemóvel não há rato para passar por cima, então esse toque é
 * a ÚNICA porta para os controlos. Pôr pausar por cima dele trocaria um
 * defeito por outro pior — controlos inalcançáveis.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import { accaoDoCliqueNoVideo } from './cliqueNoVideo';

const VIDRO = stripComments(
  readFileSync(fileURLToPath(new URL('./PlayerGlass.tsx', import.meta.url)), 'utf8'),
);

test('⚠️ COM RATO, UM CLIQUE PAUSA — o defeito relatado', () => {
  assert.equal(
    accaoDoCliqueNoVideo(1, 'mouse', true),
    'pausar',
    'clicar no vídeo com o rato voltou a não fazer nada — é o relato original',
  );
  assert.equal(accaoDoCliqueNoVideo(1, 'keyboard', true), 'pausar');
});

test('com rato, o duplo-clique expande', () => {
  assert.equal(accaoDoCliqueNoVideo(2, 'mouse', true), 'expandir');
});

test('⚠️ SEM HOVER, O PRIMEIRO TOQUE CHAMA OS CONTROLOS', () => {
  // ⚠️ ESTA É A DIRECÇÃO QUE O CONSERTO PODIA ESTRAGAR. Num telemóvel não há
  // `pointermove` que acorde o vidro: se o toque passasse a pausar, os
  // controlos ficariam sem porta de entrada e o ouvinte sem forma de saltar
  // faixa, ver o tempo, ou abrir a fila.
  for (const modo of ['touch', 'remote'] as const) {
    assert.equal(
      accaoDoCliqueNoVideo(1, modo, true),
      'controlos',
      `em '${modo}' o primeiro toque deixou de chamar os controlos — sem hover `
        + 'não há outra forma de os trazer de volta',
    );
    assert.equal(accaoDoCliqueNoVideo(2, modo, true), 'pausar');
  }
});

test('⚠️ UM CLIQUE NUM BOTÃO SOBRE O VÍDEO NÃO É UM CLIQUE NO VÍDEO', () => {
  // A lição que `propsDoQuadro` já carregava, paga por um defeito no
  // `hearqa-tv`: um toque num BOTÃO da barra borbulha até à moldura. Sem esta
  // guarda, cada carregar em "seguinte" pausaria a música.
  for (const modo of ['mouse', 'touch', 'remote', 'keyboard'] as const) {
    for (const cliques of [1, 2, 3]) {
      assert.equal(
        accaoDoCliqueNoVideo(cliques, modo, false),
        null,
        `em '${modo}' um clique num botão sobre o vídeo disparou a acção da `
          + 'moldura — cada botão da barra passa a pausar ou a esconder-se',
      );
    }
  }
});

test('o triplo-clique não inventa uma terceira acção', () => {
  // `detail` cresce indefinidamente; a tabela tem de saturar em vez de cair
  // num ramo não previsto.
  assert.equal(accaoDoCliqueNoVideo(3, 'mouse', true), 'expandir');
  assert.equal(accaoDoCliqueNoVideo(7, 'touch', true), 'pausar');
});

test('⚠️ AS DUAS TABELAS SÃO MESMO DIFERENTES', () => {
  // Se um refactor colapsar as duas em uma, este teste é o que avisa — e a
  // diferença é o ponto inteiro do ficheiro, não um detalhe.
  assert.notEqual(
    accaoDoCliqueNoVideo(1, 'mouse', true),
    accaoDoCliqueNoVideo(1, 'touch', true),
    'rato e toque voltaram a ter o mesmo gesto — ou o telemóvel perde os '
      + 'controlos, ou o desktop volta a não pausar',
  );
});

test('⚠️ CALCULAR NÃO É USAR: o vidro tem de EXECUTAR as três acções', () => {
  // ⚠️ ESTA ASSERÇÃO NASCEU DE UM MUTANTE SOBREVIVENTE. Apagar
  // `player.toggle()` do `onClick` deixava os 789 testes verdes: a tabela
  // continuava a devolver `'pausar'` e ninguém verificava que alguém agia
  // sobre essa resposta. O clique voltava a não fazer nada — o defeito
  // original, com a decisão certa por trás.
  assert.match(
    VIDRO,
    /accao === 'pausar'\) player\.toggle\(\)/,
    'o vidro deixou de PAUSAR quando a decisão diz pausar — clicar no vídeo '
      + 'volta a não fazer nada, que é o relato original',
  );
  assert.match(
    VIDRO,
    /accao === 'controlos'\) alternar\(\)/,
    'o vidro deixou de chamar os controlos — no telemóvel ficam sem porta',
  );
  assert.match(
    VIDRO,
    /=== 'expandir'\) aoExpandir\?\.\(\)/,
    'o duplo-clique deixou de expandir',
  );
  // E a decisão tem de vir da tabela, não de um `if` escrito à mão no vidro.
  assert.match(
    VIDRO,
    /accaoDoCliqueNoVideo\(e\.detail, modo,/,
    'o vidro deixou de consultar a tabela — as duas regras por dispositivo '
      + 'passam a viver em dois sítios',
  );
});
