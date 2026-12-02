/**
 * O player usa a tela que tem — e o telefone continua intocado.
 *
 * O RELATO, do fundador no computador: *"nao gosto do uso do espaco da pagina
 * player. dá pra usar melhor o espaco em todos devices... principalmente em
 * telas maiores"*.
 *
 * MEDIDO na tela dele, com música tocando:
 *
 *     1512x982   vídeo 554px   **958px de vazio lateral (63%)**   4 linhas
 *     1280x623   vídeo 498px   782px (61%)                        4 linhas
 *      420x900   vídeo 420px   **ZERO**                           5 linhas
 *
 * ⚠️ O TELEFONE ERA O ÚNICO QUE USAVA A TELA BEM. Nas grandes, o MESMO layout
 * era centrado e o que crescia era só o vazio.
 *
 * ⚠️ E O LAYOUT DE COLUNAS JÁ EXISTIA, DESLIGADO. `NowPlayingScreen` tinha a
 * árvore inteira, com desenho ASCII em `isLandscapePhone` — mas o switch era
 * `deitado`, que exige `viewportHeight < 600`. Um desktop a 1512x982 é deitado
 * e ALTO, caía no ramo retrato, e recebia o layout do telefone centrado.
 */

import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';

import { colunasDoPalco, isLandscapePhone } from './playerLayout';

const palco = (w: number, h: number) =>
  colunasDoPalco({ viewportWidth: w, viewportHeight: h });

describe('quantas colunas cabem', () => {
  it('⚠️ O TELEFONE EM PÉ FICA COMO ESTAVA — uma coluna', () => {
    // Medido: é o único aparelho que já usava a tela bem (zero vazio lateral).
    // Qualquer mudança aqui seria regressão, não melhoria.
    assert.equal(palco(420, 900), 1);
    assert.equal(palco(384, 832), 1);
  });

  it('o telefone DEITADO mantém as duas colunas que já tinha', () => {
    // 832x384 — o Galaxy S23 FE deitado, medido no aparelho. Ele já tem o
    // layout de duas colunas desenhado em `isLandscapePhone`.
    assert.equal(palco(832, 384), 2);
    assert.ok(isLandscapePhone({ viewportWidth: 832, viewportHeight: 384 }));
  });

  it('o tablet e o laptop estreito ganham DUAS', () => {
    assert.equal(palco(1024, 768), 2);
    assert.equal(palco(900, 700), 2);
  });

  it('o desktop ganha TRÊS — a tela do fundador', () => {
    assert.equal(palco(1512, 982), 3);
    assert.equal(palco(1280, 800), 3);
  });
});

describe('os cortes, e por que estão onde estão', () => {
  it('⚠️ 834px NÃO ganha coluna: o vídeo cresceria 30px', () => {
    // Calculado com a proporção 70/30 do Google:
    //   834 -> palco 584px, contra os 554 de hoje. 30px não paga uma coluna,
    //   e a coluna tira 250px da letra.
    assert.equal(palco(834, 1112), 1);
  });

  it('e 900px ganha: 630px contra 554, com 270 para a letra', () => {
    assert.equal(palco(900, 800), 2);
  });

  it('⚠️ UMA JANELA BAIXA E LARGA PARA EM DUAS, nunca chega a três', () => {
    // ESCREVI ESTA ASSERÇÃO ERRADA PRIMEIRO, pedindo UMA coluna — e o teste
    // vermelho mostrou que `isLandscapePhone` já responde `true` para
    // qualquer tela baixa e larga, não só para um telefone. Fui conferir, e o
    // comportamento é o CERTO: uma janela de 1400x500 tem largura de sobra e
    // altura de nada, que é exatamente a forma que o layout de duas colunas
    // existe para servir. O errado era o meu número.
    //
    // O que importa prender é o TETO: três colunas ali deixariam cada uma com
    // altura de nada, e o vídeo 16:9 — o elemento dominante — não teria onde
    // crescer.
    assert.equal(palco(1400, 500), 2);
    assert.equal(palco(1512, 560), 2);
  });
});

test('⚠️ A CONDIÇÃO É A FORMA E O ESPAÇO, NUNCA A LARGURA SOZINHA', () => {
  // A ARMADILHA QUE ESTE ARQUIVO JÁ DOCUMENTA, e que custou um defeito: um
  // telefone DEITADO tem 832px e cai em `medium` por LARGURA. Uma versão
  // anterior de `queueOpensSheet` devolvia `false` ali, o toque ia para um ramo
  // de coluna, **nada abria, e a letra sumia junto**.
  //
  // Esta asserção é o que impede a repetição: duas telas de MESMA largura e
  // alturas diferentes têm de receber respostas diferentes.
  const deitadoTelefone = palco(832, 384);
  const tabletEstreito = palco(832, 1112);
  assert.equal(
    deitadoTelefone,
    2,
    'o telefone deitado perdeu as duas colunas que já tinha',
  );
  assert.equal(
    tabletEstreito,
    1,
    'uma tela de 832px ALTA recebeu colunas que não cabem — o critério voltou ' +
      'a ser só a largura, que é a armadilha registrada em `playerLayout.ts`',
  );
});
