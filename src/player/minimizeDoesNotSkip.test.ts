/**
 * Minimizar não pode PARAR nem PULAR a música.
 *
 * RELATO DO FUNDADOR
 * ==================
 *   "when i click the chevron of the playlist it stops the music, i want to
 *    navigate hearing my song, to pause it i have the bottom toolbar, so there
 *    is no reason to stop."
 *
 * MEDIDO NO APARELHO (Galaxy S23 FE, release, ADB), e o dado é o que separa
 * este bug de "pausou": tocando "This Must Be the Place" em 2:04, um toque no
 * chevron de minimizar e o `dumpsys audio` do processo do app foi de
 * `state:started` para `state:stopped`. Ao reabrir, a tela mostrava OUTRA
 * faixa em 0:02 — a fila tinha AVANÇADO — sob a UI crua do YouTube (o overlay
 * de pausa com o botão de compartilhar), não a nossa.
 *
 * A CAUSA. Este arquivo já documenta, em `followVideoStage`, que MOVER UM
 * IFRAME O RECARREGA. Um player que recarrega passa por ENDED — e o
 * `onStateChange` tratava qualquer ENDED como fim de faixa, chamando
 * `endedCb` e avançando a fila. Um recarregamento no meio da música era
 * indistinguível de uma faixa que terminou.
 *
 * O SINAL É A POSIÇÃO, e é por isso que não há overfit aqui: um fim real chega
 * NO FIM, um recarregamento chega perto de zero, e a distância entre os dois é
 * a duração inteira da faixa. Vale para 90 segundos de punk e para 45 minutos
 * de khyal sem número por repertório.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { endedEhFimDeVerdade } from './adapters/YouTubeAdapter';

test('um ENDED no fim da faixa E fim de verdade', () => {
  assert.equal(endedEhFimDeVerdade(291, 291), true, 'exatamente no fim');
  assert.equal(endedEhFimDeVerdade(289.6, 291), true,
    'o YouTube emite ENDED uma fracao antes da duracao declarada');
});

test('um ENDED com a faixa no meio e um RECARREGAMENTO, nao um fim', () => {
  // O caso medido: "This Must Be the Place", 4:51 de duracao, parada em 2:04.
  assert.equal(endedEhFimDeVerdade(124, 291), false,
    'ENDED no meio da musica avancava a fila — foi o bug do chevron');
  assert.equal(endedEhFimDeVerdade(0, 291), false,
    'um iframe recarregado reaparece perto de zero');
});

test('a regra nao depende da duracao do repertorio', () => {
  // Sem isto, qualquer margem viraria um numero afinado para pop de 3 minutos.
  const casos: Array<[string, number]> = [
    ['punk de 90s', 90],
    ['pop de 3:30', 210],
    ['prog de 20min', 1200],
    ['khyal de 45min', 2700],
  ];
  for (const [nome, dur] of casos) {
    assert.equal(endedEhFimDeVerdade(dur, dur), true, `${nome}: fim real`);
    assert.equal(endedEhFimDeVerdade(dur / 2, dur), false, `${nome}: meio da faixa`);
  }
});

test('sem duracao conhecida, falha para "acabou" e a fila continua andando', () => {
  // `getDuration()` devolve 0 enquanto o player nao leu o video. Bloquear o
  // ENDED aqui prenderia a fila na mesma faixa para sempre — pior que o bug.
  assert.equal(endedEhFimDeVerdade(0, 0), true);
  assert.equal(endedEhFimDeVerdade(12, 0), true);
});

/**
 * ⚠️ E O CHAMADOR, porque a função certa sozinha não conserta nada.
 *
 * Medido: apagar a CHAMADA no `onStateChange` (deixando `terminouDeVerdade =
 * true`) mantinha os quatro testes acima VERDES — o bug voltava inteiro com a
 * suíte limpa. É a armadilha que este repo já registrou três vezes: mutar a
 * função e não o ponto de uso.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ADAPTER = readFileSync(
  fileURLToPath(new URL('./adapters/YouTubeAdapter.ts', import.meta.url)),
  'utf8',
);

test('o ENDED do player passa pela guarda antes de avancar a fila', () => {
  // A janela é o corpo do ramo de ENDED: de `PlayerState.ENDED` até o
  // `endedCb`, que é o que avança a fila.
  const i = ADAPTER.indexOf('e.data === YT.PlayerState.ENDED');
  assert.ok(i > 0, 'o ramo de ENDED sumiu — reveja este teste');
  const j = ADAPTER.indexOf('endedCb?.()', i);
  assert.ok(j > i, 'endedCb deixou de ser chamado no ramo de ENDED');
  const ramo = ADAPTER.slice(i, j);

  assert.match(ramo, /endedEhFimDeVerdade\(/,
    'o ramo de ENDED avanca a fila sem consultar a posicao — um iframe '
    + 'recarregado emite ENDED no meio da musica e a fila pulava a faixa');
  assert.match(ramo, /getCurrentTime\(\)/,
    'a guarda precisa da posicao real do player, nao de um valor assumido');
  assert.match(ramo, /getDuration\(\)/,
    'a guarda precisa da duracao real do player, nao de uma constante');

  // E o `endedCb` tem de estar CONDICIONADO ao resultado.
  const antesDoAvanco = ADAPTER.slice(i, j);
  assert.match(antesDoAvanco, /if \(terminouDeVerdade\)/,
    'o resultado da guarda precisa condicionar o avanco da fila');
});
