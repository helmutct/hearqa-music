/**
 * Picking a search result must not end in silence.
 *
 * TWO CAUSES, BOTH FIXED HERE. `playEnvelope` collapsed the queue to
 * `[envelope]`, so choosing the third of twelve results left the other eleven
 * on screen and unreachable. And the station meant to follow the track fetched
 * with `country`/`lang` hardcoded to null, so a pt-BR search drifted into an
 * English catalogue after one song — the same defect already fixed once in
 * this file for session restore.
 */

import assert from 'node:assert/strict';

import { planQueue } from './queueLogic';
import type { MediaEnvelope } from '../lib/types';

const track = (id: string): MediaEnvelope =>
  ({ id, kind: 'music', title: id, adapter: 'youtube', src: id }) as MediaEnvelope;
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const SRC = readFileSync(new URL('./musicPlayerSingleton.ts', import.meta.url), 'utf8');
const SEARCH = readFileSync(new URL('../screens/SearchScreen.tsx', import.meta.url), 'utf8');

/** The body of a named function, so a match cannot come from a comment
 *  elsewhere in a 1200-line file. */
function bodyOf(name: string, span = 2600): string {
  const start = SRC.indexOf(name);
  assert.notEqual(start, -1, `precondition: ${name} exists`);
  return SRC.slice(start, start + span);
}

test('the queue is the results, not just the picked track', () => {
  // BEHAVIOURAL NOW. This used to grep for `siblings = opts.siblings`, because
  // the decision lived inside the singleton and could not be called. It lives
  // in `planQueue`, so the rule can be exercised instead of matched — which
  // also retires the mutation this test's old comment records escaping: an
  // implementation that kept the identifier and assigned `[envelope]` cannot
  // pass an assertion about the returned queue.
  const results = [track('a'), track('b'), track('c')];
  const plan = planQueue(results[1], {
    kind: 'derive',
    seed: 'Queen',
    genre: false,
    visible: results,
  });
  assert.equal(plan.queue.length, 3, 'the other tracks on screen are unreachable');
});

test('the picked track keeps its position in the list', () => {
  const results = [track('a'), track('b'), track('c')];
  const plan = planQueue(results[1], {
    kind: 'derive',
    seed: 'Queen',
    genre: false,
    visible: results,
  });
  assert.equal(
    plan.index,
    1,
    '"next" would jump to the top of the list rather than to the track after ' +
      'the one that is playing',
  );
});

test('a track with no artist falls back to the query', () => {
  // THE SEED IS THE CALLER'S RESPONSIBILITY NOW, and that is the fix: the
  // player used to derive it from the envelope's subtitle, so an empty artist
  // produced no seed, no station and no queue — a silent dead end. Every
  // caller passes a seed it actually knows (the artist page passes the artist,
  // search passes the query), so the empty case cannot arise from a missing
  // subtitle.
  const plan = planQueue(track('a'), {
    kind: 'derive',
    seed: 'raul seixas',
    genre: false,
  });
  assert.equal(plan.fetchSeed, 'raul seixas');
});

test('the search screen hands over the results and the market', () => {
  const start = SEARCH.indexOf('const play = (env: MediaEnvelope)');
  assert.notEqual(start, -1, 'precondition: the play handler exists');
  // TO THE END OF THE HANDLER, not a byte count. A fixed window silently
  // stopped covering the market check when the call grew — the assertion
  // failed with the code correct, which is a test bug wearing a bug's clothes.
  const body = SEARCH.slice(start, SEARCH.indexOf('\n  };', start));
  assert.ok(
    /visible: results/.test(body) || /kind: 'server'/.test(body),
    'the results on screen are not handed over — a queue of one is back',
  );
  // WORD-BOUNDARY, not `lang,`. The old pattern required a trailing comma, so
  // it broke when `lang` became the last argument — the code was correct and
  // the test failed, which wastes exactly the attention a red test should buy.
  assert.ok(
    /\bcountry\b/.test(body) && /\blang\b/.test(body),
    'the market is not passed — a pt-BR search would drift into an English ' +
      'catalogue after the first track',
  );
});



/** ⚠️ UMA FILA DE SERVIDOR VAZIA AINDA É UMA ESTAÇÃO.
 *
 * O DEFEITO, medido em produção com `morna cabo verde` (pedido inédito):
 *
 *     16:01:40  radio_batch_built  seeds=1 pool=0 returned=0
 *     16:01:40  play_queue_empty
 *     (nenhum `home_radio_request` — NUNCA)
 *
 * O ouvinte recebeu UMA faixa e a estação morreu ali. A condição era
 * `queueSource.kind === 'server' && plan.queue.length > 1`, e o `> 1` assume
 * que a fila do servidor vem cheia. Ela vem do caminho `no_spend` do `/play`,
 * que num pedido que o banco nunca viu devolve ZERO — exatamente quando o
 * rádio é mais necessário, porque não há nada bancado para tocar depois.
 *
 * `fetchSeed` também não salva: `planQueue` o deixa vazio no ramo `server`
 * (o seed viaja em `queueSource.seed`), então o `else if` não pega o caso.
 *
 * É a MESMA FORMA do defeito que `radioFillsToTarget.test.ts` documenta —
 * uma guarda escrita quando a etapa anterior entregava outra coisa.
 */
test('uma fila de servidor VAZIA ainda registra a estacao', () => {
  const body = bodyOf('export async function playEnvelope', 4200)
    .split('\n')
    .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
    .join('\n');
  const i = body.indexOf("queueSource.kind === 'server'");
  assert.ok(i > 0, 'a decisão da fila do servidor sumiu');
  const cond = body.slice(i, body.indexOf('{', i));
  assert.ok(
    !/plan\.queue\.length > 1/.test(cond),
    'a estação só é registrada com fila > 1 — num pedido inédito a fila do ' +
      '`/play` vem vazia, o rádio nunca roda e a estação morre em 1 faixa',
  );
});

test('a tela de busca ENTREGA o lote', () => {
  // ⚠️ MUTAR A CHAMADA: um parâmetro que ninguém preenche é o defeito com
  // passos extras. Sem comentários, pela armadilha que este arquivo registra.
  const start = SEARCH.indexOf('if (res.station)');
  assert.notEqual(start, -1, 'precondition: o ramo da estação existe');
  const body = SEARCH.slice(start, SEARCH.indexOf('\n      }', start))
    .split('\n')
    .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
    .join('\n');
  assert.ok(
    /batch:/.test(body),
    'a tela chama `startStation` sem o lote — a resposta que acabou de chegar ' +
      'é descartada e o servidor refaz tudo',
  );
});

test('A FAIXA ESCOLHIDA ABRE A FILA, SEMPRE', () => {
  // ⚠️ MUTAÇÃO QUE JÁ SOBREVIVEU A TUDO: servir `daEstacao` em vez de
  // `[primeira, ...daEstacao]` deixa a fila cheia e correta — só que começando
  // pela SEGUNDA faixa. O ouvinte pede a estação e ouve outra coisa, e nada
  // acusa.
  //
  // ⚠️ E ISTO RODA A REGRA, em vez de procurar o texto `[primeira, ...]` no
  // código. A versão anterior fazia isso e ficou VERMELHA num conserto certo:
  // a montagem do lote saiu de `startStation` para `SearchScreen` quando a
  // rota nova passou a devolver a fila inteira de uma vez. O que importa é
  // onde a faixa escolhida ACABA, não quem a concatena.
  const escolhida = track('a-escolhida');
  const resto = [track('b'), track('c')];
  const plano = planQueue(escolhida, { kind: 'user-list', queue: [escolhida, ...resto], startIndex: 0 });
  assert.equal(plano.queue[plano.index]?.id, 'a-escolhida');
  assert.equal(plano.index, 0, 'a faixa escolhida não abre a fila');
  assert.equal(plano.queue.length, 3, 'o resto da fila foi perdido');
});

test('escolher a TERCEIRA de doze mantém as outras onze', () => {
  // O defeito original deste arquivo: `playEnvelope` colapsava a fila para
  // `[envelope]`, então escolher a terceira deixava as outras onze na tela e
  // inalcançáveis.
  const todas = Array.from({ length: 12 }, (_, i) => track(`t${i}`));
  const plano = planQueue(todas[2], { kind: 'user-list', queue: todas, startIndex: 2 });
  assert.equal(plano.queue.length, 12);
  assert.equal(plano.index, 2);
  assert.equal(plano.queue[plano.index]?.id, 't2');
});
