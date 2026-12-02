/**
 * O botão de play não pode ficar girando com a música tocando.
 *
 * O DEFEITO, relatado pelo fundador na PRIMEIRA vez que o app foi aberto num
 * navegador de verdade: *"funcionou está reproduzindo, mas o botao de play está
 * em spinner eterno"*.
 *
 * A CAUSA. `startStation` publica `buffering: true` antes de montar qualquer
 * coisa, e `playEnvelope` NUNCA o desligava no caminho de sucesso — o
 * desligamento dependia inteiramente de o YouTube emitir `onPlayingChange` ou
 * `onBufferingChange` depois de os callbacks serem ligados. Quando o iframe
 * chega a PLAYING antes disso, o evento que limparia o estado já passou.
 *
 * ⚠️ E O WATCHDOG NÃO SOCORRIA: `BUFFER_STALL_MS` é armado DENTRO de
 * `onBufferingChange`, que nunca rodou. Por isso o spinner era ETERNO em vez
 * de virar "a faixa não carregou" em 25 segundos — e é essa diferença que diz
 * que o estado ficou órfão, não que a rede estava lenta.
 *
 * ⚠️ POR QUE NENHUM TESTE PEGOU: o Chrome de automação bloqueia mídia, então o
 * player nunca chega a PLAYING ali — ele fica em UNSTARTED, onde o adaptador
 * emite `bufferingCb(false)` e o estado se limpa por acaso. O defeito só existe
 * quando o vídeo TOCA, que é exatamente o que aquele ambiente não faz.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const SRC = stripComments(
  readFileSync(fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8'),
);

/** O corpo de `playEnvelope`, da assinatura até o fim do arquivo. */
function corpoDePlayEnvelope(): string {
  const i = SRC.indexOf('export async function playEnvelope');
  assert.notEqual(i, -1, 'precondição: `playEnvelope` existe');
  const fim = SRC.indexOf('\nfunction handleError', i);
  return SRC.slice(i, fim === -1 ? i + 9000 : fim);
}

test('MONTAR O ADAPTADOR DESLIGA O SPINNER', () => {
  // A asserção que corresponde ao relato: existe um ponto no caminho de
  // SUCESSO que limpa `buffering`, sem depender de o YouTube emitir nada.
  const corpo = corpoDePlayEnvelope();
  assert.match(
    corpo,
    /setState\(\{\s*buffering:\s*false\s*\}\)/,
    'nada no caminho de sucesso desliga o spinner — ele volta a girar para ' +
      'sempre quando o iframe chega a PLAYING antes dos callbacks',
  );
});

test('e desliga DEPOIS de os callbacks estarem ligados', () => {
  // A ordem importa: limpar antes de ligar `onBufferingChange` deixaria uma
  // janela em que um buffering real do YouTube não seria observado.
  const corpo = corpoDePlayEnvelope();
  const callbacks = corpo.indexOf('onBufferingChange');
  const limpa = corpo.search(/setState\(\{\s*buffering:\s*false\s*\}\)/);
  assert.ok(callbacks !== -1, 'precondição: os callbacks são ligados aqui');
  assert.ok(
    limpa > callbacks,
    'o spinner é desligado ANTES de os callbacks existirem — um buffering ' +
      'real do YouTube deixaria de ser observado',
  );
});

test('o watchdog continua armado pelo evento, não pela montagem', () => {
  // ⚠️ A GUARDA CONTRA O MEU PRÓPRIO CONSERTO. Se alguém "simplificar"
  // movendo o armar do watchdog para a montagem, toda faixa passaria a ter um
  // temporizador de 25s mesmo quando o YouTube nunca reportou buffering — e
  // uma faixa que começa devagar seria pulada sem motivo.
  const corpo = corpoDePlayEnvelope();
  const i = corpo.indexOf('onBufferingChange');
  const bloco = corpo.slice(i, i + 1400);
  assert.match(bloco, /stallTimer = window\.setTimeout/,
    'o watchdog deixou de ser armado dentro de `onBufferingChange`');
});
