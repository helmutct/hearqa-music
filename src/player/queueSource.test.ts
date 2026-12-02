/**
 * De onde vem a fila — e por que o tipo é OBRIGATÓRIO.
 *
 * O DEFEITO QUE ISTO ENCERRA
 * ==========================
 * A fila era montada aqui no cliente, e quatro dos cinco pontos de reprodução
 * simplesmente não passavam o que ela precisava: `ArtistScreen`, as duas linhas
 * do `LibraryScreen` e o `PlaylistScreen` chamavam `playEnvelope(env)` pelado.
 * Esquecer não era erro de tipo e não quebrava teste — produzia uma fila de uma
 * música e silêncio depois da primeira.
 *
 * Por isso o mesmo bug foi relatado e corrigido várias vezes: cada tela nova
 * reabria o buraco. Tornar o parâmetro obrigatório transforma a omissão em erro
 * de compilação — uma tela futura não pode esquecer, porque não compila.
 *
 * Run: npm run test:unit
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { planQueue } from './queueLogic';
import type { QueueSource } from './queueLogic';
import type { MediaEnvelope } from '../lib/types';

const env = (id: string, artist = 'Queen'): MediaEnvelope =>
  ({
    id,
    kind: 'music',
    title: `${artist} - ${id}`,
    subtitle: artist,
    adapter: 'youtube',
    src: id,
    provider: { id: 'youtube', label: 'YouTube' },
    playback: { mode: 'embed', url: `https://y/${id}` },
  }) as MediaEnvelope;

test('a fila do servidor é usada como veio, sem segunda ida à rede', () => {
  const plan = planQueue(env('a'), {
    kind: 'server',
    queue: [env('b'), env('c'), env('d')],
    seed: 'Queen',
    genre: false,
  });
  assert.equal(plan.queue.length, 4, 'a faixa tocando lidera a própria fila');
  assert.equal(plan.index, 0);
  assert.equal(
    plan.fetchSeed,
    '',
    'buscou de novo tendo a fila em mãos — é a chamada não-aguardada de volta',
  );
});

test('a faixa tocando nunca aparece duas vezes', () => {
  // O servidor já exclui, mas o cliente não deve DEPENDER disso: ouvir a mesma
  // música duas vezes seguidas é o defeito mais visível que uma fila pode ter.
  const plan = planQueue(env('a'), {
    kind: 'server',
    queue: [env('a'), env('b')],
    seed: 'Queen',
    genre: false,
  });
  assert.deepEqual(plan.queue.map((e) => e.id), ['a', 'b']);
});

test('uma lista que o usuário montou é FINITA e mantém a posição', () => {
  // Emendar 19 desconhecidas numa playlist de 6 que a pessoa escolheu é o
  // fracasso oposto — "o app fazendo exatamente o contrário do que foi pedido".
  const plan = planQueue(env('c'), {
    kind: 'user-list',
    queue: [env('a'), env('b'), env('c'), env('d')],
    startIndex: 2,
  });
  assert.equal(plan.finite, true);
  assert.equal(plan.index, 2, '"próxima" tem de significar o que a lista mostra');
  assert.equal(plan.fetchSeed, '');
});

test('sem fila do servidor, o cliente deriva uma — a rede de segurança', () => {
  // `derive` não é uma saída fácil para um chamador preguiçoso: ainda produz
  // fila cheia, só paga uma segunda ida à rede para isso.
  const plan = planQueue(env('a'), { kind: 'derive', seed: 'Queen', genre: false });
  assert.equal(plan.fetchSeed, 'Queen');
  assert.equal(plan.finite, false, 'um pedido nunca é finito');
});

test('uma semente em branco não vira busca vazia', () => {
  const plan = planQueue(env('a'), { kind: 'derive', seed: '   ', genre: false });
  assert.equal(plan.fetchSeed, '');
});

test('gênero atravessa, para o refil usar o mesmo motor', () => {
  const plan = planQueue(env('a'), {
    kind: 'server',
    queue: [env('b')],
    seed: 'rock',
    genre: true,
  });
  assert.equal(plan.fetchGenre, true);
});

test('uma lista vazia ainda toca a faixa pedida', () => {
  // Degradação, não erro: a pessoa tocou algo e tem de ouvir algo.
  const plan = planQueue(env('a'), { kind: 'user-list', queue: [], startIndex: 0 });
  assert.deepEqual(plan.queue.map((e) => e.id), ['a']);
});

test('TODA variante entrega uma fila não-vazia', () => {
  // A invariante que o bug original violava. Escrito como varredura para que
  // uma variante NOVA de `QueueSource` também tenha de satisfazê-la.
  const fontes: QueueSource[] = [
    { kind: 'server', queue: [env('b')], seed: 'Queen', genre: false },
    { kind: 'user-list', queue: [env('a')], startIndex: 0 },
    { kind: 'derive', seed: 'Queen', genre: false },
  ];
  for (const fonte of fontes) {
    const plan = planQueue(env('a'), fonte);
    assert.ok(plan.queue.length >= 1, `${fonte.kind} devolveu fila vazia`);
    assert.ok(plan.index >= 0 && plan.index < plan.queue.length);
  }
});
