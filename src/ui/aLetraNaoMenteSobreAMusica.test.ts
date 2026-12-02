/**
 * "Não deu para buscar" não pode ser dito como "esta música não tem letra".
 *
 * O DEFEITO: o painel pintava os dois estados com o MESMO texto
 * (`player.lyricsEmpty`), então uma recusa temporária do LRCLIB lia como
 * ausência definitiva. Medido, faixas marcadas assim tinham **51 e 22 linhas**
 * sincronizadas — "Avôhai" e "Revelação" (`hearqa-ai/docs/decisoes-medidas.md
 * §4.70`). O servidor sempre mandou a diferença em `disponivel`; o cliente
 * não a usava.
 *
 * Importa o i18n REAL em vez de reimplementar a escolha: um teste que
 * reproduzisse a lógica passaria com o painel dizendo qualquer coisa, que é o
 * oposto do ponto. E não ancora em texto da fonte — `CLAUDE.md` registra que o
 * nome aparece no comentário antes de aparecer no código, e dois testes desta
 * base já falharam em código CORRETO por isso.
 *
 * ⚠️ E NÃO REPETE O QUE O PORTÃO JÁ FAZ: `scripts/check-i18n.mjs` já prova a
 * paridade entre locales e que toda chave usada em `t()` existe. Duplicar isso
 * aqui seria uma guarda que não guarda nada. O que só este teste vê é que as
 * duas chaves continuam SEPARADAS na decisão do painel.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

// A decisão REAL do painel, importada. Uma cópia local passaria com o painel
// dizendo qualquer coisa, que é exatamente o que este teste existe para pegar.
import { chaveDoVazio } from './LyricsPanel';

test('os dois estados nao podem usar a mesma chave', () => {
  const semLetra = chaveDoVazio(true); // o LRCLIB respondeu: não há
  const naoDeu = chaveDoVazio(false); // não deu para perguntar
  assert.notEqual(
    semLetra,
    naoDeu,
    'os dois estados voltaram a dizer a mesma coisa — uma música com 51 linhas ' +
      'de letra é anunciada como se não tivesse nenhuma',
  );
});

test('o estado AUSENTE conta como "respondeu que nao ha"', () => {
  // Um servidor antigo (ou uma resposta de cache) não manda o campo. Ausente
  // não pode virar "não deu para perguntar": isso convidaria a pessoa a
  // tentar de novo para sempre numa música que de fato não tem letra.
  assert.equal(chaveDoVazio(undefined), 'player.lyricsEmpty');
});
