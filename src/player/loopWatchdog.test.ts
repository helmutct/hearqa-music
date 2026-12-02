/**
 * Uma faixa que rebobina sozinha é loop; três rebobinadas legítimas não são.
 *
 * O CASO MEDIDO: a estação de `sertanejo` abriu "Telefone Mudo" num Short de
 * 61s do YouTube. Ele tocou, recomeçou sozinho, e a fila nunca avançou —
 * `ENDED` não chega num Short, então `endedEhFimDeVerdade` nunca é consultado
 * e `bufferWatchdog` não vê nada (o vídeo carrega bem).
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { APOS_SEEK_MS, ehLoop, novoEstado } from './loopWatchdog';

const opts = (extra: Partial<{ repeatOne: boolean; agora: number }> = {}) => ({
  repeatOne: false,
  agora: 1_000_000,
  ...extra,
});

test('um Short que chega ao fim e recomeca E loop', () => {
  const e = novoEstado();
  ehLoop(e, 10, 61, opts());
  ehLoop(e, 59, 61, opts());
  assert.equal(ehLoop(e, 0.4, 61, opts()), true,
    'chegou ao fim e voltou a zero sozinho — o ouvinte fica preso');
});

test('repeatMode "one" NAO e loop: o ouvinte pediu', () => {
  const e = novoEstado();
  ehLoop(e, 200, 205, opts());
  assert.equal(ehLoop(e, 0.2, 205, opts({ repeatOne: true })), false);
});

test('uma rebobinada LOGO APOS um seek e do ouvinte', () => {
  const e = novoEstado();
  e.seekEm = 1_000_000;
  ehLoop(e, 200, 205, opts());
  assert.equal(ehLoop(e, 3, 205, opts({ agora: 1_000_000 + APOS_SEEK_MS - 1 })), false);
  // e passada a janela, volta a valer — com o pico REALMENTE no fim, senao a
  // guarda "chegou perto do fim" (RECUO_MINIMO_S) recusa antes, e o teste
  // mediria a minha aritmetica em vez da regra.
  const e2 = novoEstado();
  e2.seekEm = 1_000_000;
  ehLoop(e2, 203, 205, opts());
  assert.equal(ehLoop(e2, 3, 205, opts({ agora: 1_000_000 + APOS_SEEK_MS + 1 })), true);
});

test('um recarregamento NO MEIO da faixa nao e loop — aquele caso tem dono', () => {
  // `endedEhFimDeVerdade` ja trata o iframe recarregado; dois remedios para o
  // mesmo sintoma e como este projeto criou regras divergentes antes.
  const e = novoEstado();
  ehLoop(e, 124, 291, opts());
  assert.equal(ehLoop(e, 0, 291, opts()), false,
    'voltou a zero no meio: recarregamento, nao loop');
});

test('a regra nao depende da duracao do repertorio', () => {
  for (const dur of [61, 90, 210, 1200, 2700]) {
    const e = novoEstado();
    ehLoop(e, dur - 1, dur, opts());
    assert.equal(ehLoop(e, 0.5, dur, opts()), true, `${dur}s: fim e recomeco`);
  }
});

test('jitter pequeno nao dispara', () => {
  const e = novoEstado();
  ehLoop(e, 60, 61, opts());
  assert.equal(ehLoop(e, 59, 61, opts()), false, '1s de recuo e ruido');
});

/**
 * ⚠️ E O PONTO DE CHAMADA, porque a função certa sozinha não conserta nada.
 *
 * MEDIDO: arrancando a chamada de `ehLoop` do `onTimeUpdate`, os 216 testes
 * do player seguiam VERDES — a guarda inteira podia sumir sem ninguém saber,
 * e o Short voltaria a prender o ouvinte. É a mesma armadilha que
 * `minimizeDoesNotSkip` já documenta do outro lado do mesmo arquivo.
 */
test('o player CHAMA a guarda no onTimeUpdate, e o seek carimba o relogio', async () => {
  const fonte = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('./musicPlayerSingleton.ts', import.meta.url), 'utf8'),
  );

  // Sem comentários: um nome citado em prosa não é uma chamada.
  const codigo = fonte
    .split('\n')
    .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
    .join('\n');

  assert.match(codigo, /ehLoop\(\s*loop,/,
    'a guarda de loop nao e chamada: uma faixa que rebobina prende a fila');
  assert.match(codigo, /handleEnded\(\)/,
    'detectar o loop sem avancar a fila nao tira o ouvinte de la');
  assert.match(codigo, /G\.loop\.seekEm\s*=/,
    'sem carimbar o seek, arrastar a barra para tras vira "loop" e pula a faixa');
});
