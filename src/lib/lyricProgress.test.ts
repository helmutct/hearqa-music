/**
 * Qual linha da letra está a ser cantada.
 *
 * ⚠️ ESTE ARQUIVO JÁ TESTOU A VARREDURA (oito asserções sobre o teto, as
 * pausas instrumentais e o NaN), e elas saíram com ela — a pedido do fundador:
 * *"nao quero letras graduais"*. Apagadas, e não comentadas: um teste que
 * guarda código removido é peso morto (`decisoes-medidas §4.85`).
 *
 * O que sobra é a pergunta que o painel ainda faz, e que tem uma resposta
 * contra-intuitiva: na INTRODUÇÃO não há linha activa, e isso é resposta, não
 * falha.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { indiceDaLinhaAtiva } from './lyricProgress';

/** Uma letra curta: versos de 3s, texto normal. */
const LETRA = [
  { time: 10, text: 'Você não vale nada' },
  { time: 13, text: 'mas eu gosto de você' },
  { time: 16, text: 'Depois mete o pé' },
];

describe('qual linha está a ser cantada', () => {
  it('⚠️ NA INTRODUÇÃO não há linha ativa, e isso é resposta', () => {
    // Antes do primeiro verso ninguém está cantando. Marcar uma linha ali
    // seria mentir — e a introdução é longa: medida no karaokê, 18,7s de
    // mediana, 29,0s em Thunderstruck.
    assert.equal(indiceDaLinhaAtiva(LETRA, 0), -1);
    assert.equal(indiceDaLinhaAtiva(LETRA, 9.9), -1);
  });

  it('acende a linha cujo instante acabou de passar', () => {
    assert.equal(indiceDaLinhaAtiva(LETRA, 10), 0);
    assert.equal(indiceDaLinhaAtiva(LETRA, 12.9), 0);
    assert.equal(indiceDaLinhaAtiva(LETRA, 13), 1);
    assert.equal(indiceDaLinhaAtiva(LETRA, 99), 2);
  });

  it('um cue corrompido no meio não leva a letra inteira', () => {
    // ⚠️ `reduce` sobre `line.time <= pos` — o que o painel fazia antes — não
    // para num NaN: a comparação é falsa, então ele segue e pode acender uma
    // linha errada mais adiante.
    const comLixo = [{ time: 10, text: 'a' }, { time: Number.NaN, text: 'b' }, { time: 16, text: 'c' }];
    const i = indiceDaLinhaAtiva(comLixo, 12);
    assert.equal(i, 0, `devia ficar na linha 0 e deu ${i}`);
  });
});
