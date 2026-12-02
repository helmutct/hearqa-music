/**
 * A faixa que toca não se enfileira a si mesma.
 *
 * ⚠️ O DEFEITO, relatado pelo fundador: *"no player tem alguns controles
 * redundates, por exemplo no ... no header dele tem proxima musica"*.
 *
 * MEDIDO no navegador, com 50 faixas na fila: "Tocar a seguir" sobre a música
 * que JÁ estava a tocar punha-a em `queueIndex + 1`. A fila ia a **51** e a
 * mesma faixa aparecia **duas vezes seguidas**. "Adicionar à fila" fazia o
 * mesmo no fim.
 *
 * ⚠️ E O ERRO NÃO TINHA VOLTA PELA INTERFACE: `removeFromQueue` filtra por id
 * (`filter(e => e.id !== id)`), então remover a cópia removeria TAMBÉM a que
 * está a tocar.
 *
 * A REGRA JÁ ESTAVA ESCRITA nesta base, no comentário da linha fixada que o
 * `QueuePanel` tinha: *"Não há remover nem reordenar aqui, de propósito: ela
 * não é parte do 'o que vem depois', é o que a lista segue."* Este ficheiro
 * estende-a a enfileirar, e prende-a nas duas superfícies.
 *
 * ⚠️ E `playlist.addTo` FICA: guardar numa lista é sobre a MÚSICA, não sobre a
 * ordem da fila — e é o que alguém mais quer fazer com o que está no ar.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const ler = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'))
    .replace(/\s+/g, ' ');

const PLAYER = ler('../screens/NowPlayingScreen.tsx');
const FILA = ler('./QueuePanel.tsx');

test('⚠️ O PLAYER NÃO OFERECE ENFILEIRAR A PRÓPRIA FAIXA', () => {
  // ⚠️ ESTA ASSERÇÃO MUDOU DE MECANISMO E MANTEVE A INVARIANTE. Ela lia
  // `PLAYER.indexOf('<TrackMenu')` e inspeccionava as props — e ficou vermelha
  // quando o ⋮ SAIU do player. A saída foi o fundador a notar que *"no player
  // o dots só tem uma opcao, entao nao precisa de dots"*: um menu de um item
  // é um botão.
  //
  // A invariante nunca foi "existe um menu". É **o que a faixa corrente deixa
  // fazer a si mesma** — e sem menu ela cumpre-se ainda melhor. Mas tem de
  // continuar presa, porque o defeito que a motivou é real e silencioso: com
  // 50 faixas na fila, "Tocar a seguir" sobre a que toca punha-a em
  // `queueIndex + 1`, a fila ia a 51, e a cópia não se removia sem remover a
  // original.
  //
  // Agora a asserção é sobre O ECRÃ INTEIRO em vez de uma fatia de 320
  // caracteres a seguir a um componente — o que também a torna imune ao sítio
  // onde o botão vive.
  assert.ok(
    !/onPlayNext=/.test(PLAYER),
    '"Tocar a seguir" voltou ao player — sobre a faixa corrente ela duplica-se '
      + 'na fila, e a cópia não se remove sem remover a original',
  );
  assert.ok(
    !/onEnqueue=/.test(PLAYER),
    '"Adicionar à fila" voltou ao player — mesma duplicação, no fim da lista',
  );
  // ⚠️ E A ACÇÃO QUE FICA TEM DE CONTINUAR ALCANÇÁVEL. Sem isto esta guarda
  // passaria a verde apagando o botão todo, que é a direcção oposta do defeito
  // — guardar numa lista é sobre a MÚSICA, não sobre a ordem da fila, e é o
  // que alguém mais quer fazer com o que está no ar.
  assert.match(
    PLAYER,
    /addToPlaylist\.open\(envelope\)/,
    'guardar numa lista saiu do player — era a única acção que o ⋮ oferecia, '
      + 'e tirá-la com ele seria perder a funcionalidade em vez do menu',
  );
});

test('⚠️ E A LINHA QUE TOCA NA FILA segue a mesma regra', () => {
  // A mesma faixa, a mesma acção, noutra superfície: o painel da fila marcava
  // a corrente com `active` e dava-lhe enfileirar na mesma.
  assert.match(
    FILA,
    /onEnqueue=\{i === queueIndex \? undefined : player\.enqueue\}/,
    'a linha que toca voltou a poder enfileirar-se a si mesma',
  );
  assert.match(
    FILA,
    /onPlayNext=\{i === queueIndex \? undefined : player\.playNext\}/,
    'a linha que toca voltou a poder pôr-se a seguir a si mesma',
  );
});

test('⚠️ MAS AS OUTRAS LINHAS MANTÊM AS TRÊS ACÇÕES', () => {
  // A direcção oposta: uma guarda que corta de mais é desligada por quem lhe
  // bate. Enfileirar uma faixa que NÃO toca é exactamente o que a fila serve.
  assert.match(
    FILA,
    /player\.enqueue/,
    'enfileirar desapareceu da fila inteira — as outras faixas perderam uma ' +
      'acção que é o propósito do painel',
  );
  assert.match(FILA, /player\.playNext/, '"tocar a seguir" desapareceu da fila inteira');
});
