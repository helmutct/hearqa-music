/**
 * O título da fila nomeia a FONTE, e sobrevive ao scroll.
 *
 * Dois pedidos do fundador, na mesma folha: que a lista diga o que foi pedido
 * ("se pedi 'toca raul seixas' deveria ser 'raul seixas e similares'"), e que
 * esse título e o botão de fechar continuem visíveis ao rolar.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import { queueTitleFor } from './queueTitle';

const SHEET = stripComments(
  readFileSync(fileURLToPath(new URL('./QueueSheet.tsx', import.meta.url)), 'utf8'),
);

test('a estação é nomeada pela SEMENTE, que é o que a pessoa pediu', () => {
  const t = queueTitleFor({ seed: 'raul seixas', genre: false });
  assert.equal(t.key, 'player.stationOf');
  assert.equal(t.name, 'raul seixas');
});

test('um gênero também é uma estação — a forma do título não muda', () => {
  // `genre` decide como o BACKEND semeia, não como o título lê. Duas formas de
  // título para a mesma gaveta seria uma distinção que o ouvinte não pediu.
  const t = queueTitleFor({ seed: 'classic rock', genre: true });
  assert.equal(t.key, 'player.stationOf');
  assert.equal(t.name, 'classic rock');
});

test('UMA LISTA QUE A PESSOA MONTOU NÃO É UMA ESTAÇÃO', () => {
  // `station` é `null` para um álbum ou uma playlist salva. Chamar isso de
  // "Estação · X" seria afirmar que o app escolheu as faixas, quando quem
  // escolheu foi ela.
  assert.equal(queueTitleFor(null).key, null);
  assert.equal(queueTitleFor(undefined).key, null);
  assert.equal(queueTitleFor({ seed: '   ', genre: false }).key, null);
});

test('uma semente longa é cortada por PALAVRA, não no meio de uma', () => {
  // Uma busca por voz vira `seed` sem passar por campo de tamanho fixo algum.
  const t = queueTitleFor({
    seed: 'toca aquela musica do filme que a gente viu ontem na casa da vovo',
    genre: false,
  });
  assert.ok(t.name.endsWith('…'), 'precisa indicar que foi cortado');
  assert.ok(t.name.length <= 41, `ficou longo demais: ${t.name.length}`);
  assert.ok(!/\s…$/.test(t.name), 'não pode sobrar espaço antes das reticências');
  // O corte cai numa fronteira de palavra: nada de "vov…" no fim.
  const semRetic = t.name.slice(0, -1);
  assert.ok(
    'toca aquela musica do filme que a gente viu ontem na casa da vovo'.startsWith(semRetic),
    'o prefixo precisa ser fiel ao original',
  );
});

test('espaços repetidos não vazam para a tela', () => {
  assert.equal(queueTitleFor({ seed: '  raul   seixas  ', genre: false }).name, 'raul seixas');
});

test('O CABEÇALHO É ANCORADO — título e fechar sobrevivem ao scroll', () => {
  // O PEDIDO: "esse titulo deveria estar anchored, sempre visivel, se dou
  // scroll pra baixo na playlist ele e o botão close deveriam continuar
  // visiveis."
  //
  // A folha inteira era um único `overflow-y-auto`, então o cabeçalho rolava
  // junto com as faixas: numa fila de 20, o botão de fechar saía da tela e só
  // restava o toque no scrim.
  assert.match(SHEET, /sticky top-0/, 'o cabeçalho precisa ficar preso ao topo');
  // O painel é quem rola agora — se a folha inteira continuasse rolando, o
  // `sticky` não teria contra o que grudar.
  assert.match(
    SHEET,
    /overflow-y-auto/,
    'a lista precisa ter sua própria área de rolagem',
  );
});

test('o título da fila não vem da faixa que está tocando', () => {
  // A faixa muda a cada 3 minutos; o título responde "de onde veio esta fila?"
  // e não pode mudar junto. E `subtitle` num upload do YouTube é o CANAL —
  // o mesmo campo que semeou uma estação de rock com vallenato.
  assert.ok(
    !/envelope\.(title|subtitle)/.test(SHEET),
    'o título sai de `station.seed`, nunca da faixa corrente',
  );
});
