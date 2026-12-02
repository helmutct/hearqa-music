/**
 * Uma estação sem faixas não pode culpar a rede.
 *
 * O RELATO, do fundador, ao pedir "anos 80": *"mostrou um spiner e rapidamente
 * um out of quota ou algo assim, mas tudo junto como se fosse i18n nao tratado,
 * e foi muito rápido pra ler"*.
 *
 * Reproduzido no navegador, e eram TRÊS defeitos no mesmo evento:
 *
 *   1. `startStation` com lote vazio publicava `networkError()` — a tela dizia
 *      **"Lost the connection. Check your network and try again."** com a rede
 *      perfeitamente boa. O que tinha acabado era a cota de buscas do dia.
 *   2. `SearchScreen` mostrava sempre `search.empty` ("tente escrever de outro
 *      jeito"), ignorando o motivo que o servidor mandava.
 *   3. `VoiceOverlay` imprimia o `notice` CRU, então a chave `search.outOfBudget`
 *      aparecia como texto — a letra que o fundador viu passar.
 *
 * E a frase sumia depressa porque a busca de um GÊNERO navega para o player:
 * a mensagem era posta na tela de busca que ia ser desmontada.
 *
 * ⚠️ MANDAR CONFERIR A REDE COM A REDE BOA É PIOR QUE NÃO DIZER NADA: a pessoa
 * mexe no wi-fi, reinicia o app, tenta de novo — e tudo falha igual, porque o
 * problema é outro e ninguém o nomeou.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import { stationEmptyError } from './playbackError';

test('UMA FILA VAZIA NUNCA DIZ QUE A REDE CAIU', () => {
  for (const semOrcamento of [true, false]) {
    const err = stationEmptyError(semOrcamento);
    assert.notEqual(
      err.kind,
      'network',
      'a fila vazia voltou a ser um erro de rede — manda conferir a conexão ' +
        'com a conexão boa, e a pessoa tenta até desistir',
    );
    assert.ok(
      !/network|connection|conex|rede/i.test(err.message),
      `a frase culpa a rede: "${err.message}"`,
    );
  }
});

test('e DIZ QUAL DOS DOIS é, porque a ação da pessoa muda', () => {
  // "não achei nada" pede outra busca; "a cota acabou" pede amanhã. Dizer um
  // quando é o outro faz a pessoa tentar o que não pode funcionar.
  const semCota = stationEmptyError(true);
  const semResultado = stationEmptyError(false);
  assert.notEqual(
    semCota.messageKey,
    semResultado.messageKey,
    'os dois motivos voltaram a dar a mesma frase',
  );
  assert.match(semCota.messageKey, /outOfBudget/);
  assert.match(semResultado.messageKey, /nothingFound/);
});

test('⚠️ e NÃO se oferece "tentar de novo" num balde vazio', () => {
  // `recoverable: true` faz o player tentar a próxima candidata — e aqui não
  // há próxima: a fila está vazia porque não veio nada, não porque uma fonte
  // falhou. Prometer uma recuperação que não existe é a mesma classe de
  // mentira que culpar a rede.
  for (const semOrcamento of [true, false]) {
    assert.equal(
      stationEmptyError(semOrcamento).recoverable,
      false,
      'a fila vazia ficou "recuperável" — o player vai tentar uma próxima ' +
        'faixa que não existe',
    );
  }
});

test('AS DUAS CHAVES EXISTEM NOS TRÊS LOCALES, e não só têm cara de chave', () => {
  // ⚠️ O DEFEITO Nº 3 DO RELATO era exatamente uma chave que não virava frase.
  // `check-i18n` cobre as chamadas escritas com literal; estas viajam em
  // `error.messageKey`, então valem uma asserção própria — e ela tem de LER o
  // dicionário, porque conferir só o FORMATO da chave passaria com a chave
  // inexistente, que é precisamente o defeito.
  const dicionario = readFileSync(
    fileURLToPath(new URL('../lib/i18n.ts', import.meta.url)),
    'utf8',
  );
  for (const k of [stationEmptyError(true).messageKey, stationEmptyError(false).messageKey]) {
    const vezes = dicionario.split(`'${k}'`).length - 1;
    assert.equal(
      vezes,
      3,
      `\`${k}\` aparece ${vezes}x no i18n e tem de aparecer 3 (en, pt, es) — ` +
        'uma chave sem tradução é impressa crua na tela, que é o defeito relatado',
    );
  }
});

// ── Os dois sítios que IMPRIMIAM a chave crua ────────────────────────────────

const fonte = (caminho: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(caminho, import.meta.url)), 'utf8'))
    .replace(/\s+/g, ' ');

test('A BUSCA USA A FRASE DO SERVIDOR, não um literal seu', () => {
  // Isto dizia sempre "Nada encontrado, tente escrever de outro jeito" — mesmo
  // quando a resposta era "a cota do dia acabou". Reescrever o pedido não pode
  // ajudar quando o balde está vazio, então a pessoa tenta até desistir.
  const src = fonte('../screens/SearchScreen.tsx');
  assert.match(
    src,
    /setMessage\(t\(res\.message \|\| 'search\.empty'\)\)/,
    'a tela de busca voltou a ignorar o motivo que o servidor manda',
  );
});

test('E O MOTIVO DO VAZIO CHEGA AO PLAYER, não só a fila vazia', () => {
  // Sem isto `startStation` não sabe distinguir "não achei" de "acabou a
  // cota", e volta a escolher uma frase ao acaso.
  assert.match(
    fonte('../screens/SearchScreen.tsx'),
    /semOrcamento: Boolean\(res\.semOrcamento\)/,
    'o motivo do vazio deixou de viajar até o player',
  );
  assert.match(
    fonte('../lib/api.ts'),
    /semOrcamento: r\.temOrcamento === false/,
    'a api deixou de expor o fato ao lado da frase',
  );
});

test('⚠️ O VOICE OVERLAY TRADUZ O AVISO, em vez de o imprimir cru', () => {
  // A letra que o fundador viu passar. `VoiceStatus` já traduzia e até carrega
  // o aviso sobre isto; `VoiceOverlay` foi esquecido — que é como um defeito
  // consertado volta pela porta do lado.
  const src = fonte('../ui/VoiceOverlay.tsx');
  assert.ok(
    !/\{notice \|\|/.test(src),
    'o `notice` voltou a ser impresso cru — uma chave como `search.outOfBudget` ' +
      'aparece como texto na tela',
  );
  assert.match(src, /notice \? t\(notice\) : null/, 'o aviso não passa por tradução');
});
