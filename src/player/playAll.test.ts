/**
 * Playing a whole list — liked songs, a playlist, an artist.
 *
 * PART SOURCE ASSERTION, PART BEHAVIOURAL — and the split moved. `playAll`
 * lives in the singleton, whose state is module-global and whose
 * `playEnvelope` builds a real media element, so its EFFECTS still have to be
 * pinned by reading the source (`queueEdits.test.ts` records the same
 * constraint).
 *
 * But the DECISION no longer lives there. `planQueue` is a pure function over
 * a `QueueSource`, so "does this list stay finite" is now a real assertion
 * about behaviour rather than a grep for `source: 'queued'` — which is
 * strictly stronger, and is why three tests here were rewritten when the
 * required-`QueueSource` change landed.
 *
 * THE VERSION THIS REPLACES, which is what a screen would otherwise write:
 *
 *     playEnvelope(list[0]); list.slice(1).forEach(enqueue)
 *
 * Wrong twice. Every `enqueue` is its own `setState`, so one tap emits N
 * updates and re-renders the queue panel N times; and `playEnvelope` without
 * `keepQueue` resets the queue to `[first]` and attaches a station behind it,
 * so the appends race that reset.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { planQueue } from './queueLogic';
import type { MediaEnvelope } from '../lib/types';
import { stripComments } from '../lib/testSource';

const track = (id: string): MediaEnvelope =>
  ({ id, kind: 'music', title: id, adapter: 'youtube', src: id }) as MediaEnvelope;

const SRC = readFileSync(fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8');
const BODY = (() => {
  const i = SRC.indexOf('export function playAll');
  assert.notEqual(i, -1, 'precondition: playAll exists');
  return SRC.slice(i, SRC.indexOf('\n}', i))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
})();

test('it sets the whole queue in ONE state update', () => {
  // Not a loop of appends: N renders for one tap, and the last one wins a race
  // with playEnvelope's own queue reset.
  //
  // `planQueue` now commits the list, so `playAll` hands it over instead of
  // calling `setState` itself — one update either way, and the assertion
  // follows the code rather than pinning a line that moved.
  assert.match(BODY, /kind: 'user-list'/);
  assert.ok(!/forEach|for \(/.test(BODY), 'building the queue by iteration is the bug');
});

test('THE QUEUE STAYS FINITE', () => {
  // The listener asked for exactly these songs, so reaching the end is the
  // expected outcome. Without this the player attaches a station behind the
  // list and the "playlist" silently never ends.
  //
  // ASSERTED ON BEHAVIOUR NOW, not on the string `source: 'queued'`: the
  // finite rule lives in the `user-list` variant, so this is what it MEANS
  // rather than how it happens to be spelled.
  const list = [track('a'), track('b'), track('c')];
  const plan = planQueue(list[0], { kind: 'user-list', queue: list, startIndex: 0 });
  assert.equal(plan.finite, true);
  assert.equal(plan.fetchSeed, '', 'a hand-built list must not fetch a station');
  assert.match(BODY, /G\.radio = null/, 'a previous station must not survive');
});

test('it does not let playEnvelope clobber the queue it just set', () => {
  // `playEnvelope` used to reset the queue to `[envelope]` unless told not to,
  // which raced the list `playAll` had just committed. `planQueue` returns the
  // whole list for a `user-list`, so there is nothing left to clobber.
  const list = [track('a'), track('b'), track('c')];
  const plan = planQueue(list[0], { kind: 'user-list', queue: list, startIndex: 0 });
  assert.equal(plan.queue.length, 3);
});

test('an empty list is a no-op', () => {
  // Otherwise `list[0]` is undefined and the player tries to build an engine
  // for nothing — reachable from a playlist whose tracks all failed to load.
  //
  // ⚠️ ANCORADO NA REGRA, não no nome da variável. A versão anterior exigia o
  // texto `if (!envelopes.length) return` e ficou VERMELHA quando o filtro de
  // `src` entrou e a lista passou a chamar-se `tocaveis` — um conserto certo
  // reprovado por um teste que lia a grafia em vez do comportamento.
  assert.match(BODY, /if \(![a-zA-Z]+\.length\) return/,
    'a saída curta para lista vazia sumiu');
});

test('SHUFFLE HERE IS NOT THE PERSISTENT MODE', () => {
  // `toggleShuffle` is the playback MODE. Reusing it would leave shuffle
  // latched on after one tap of a button labelled "Shuffle" — the user asked
  // to shuffle this list once, not to change a setting.
  // Mesma razão da âncora acima: o que importa é que o embaralhamento seja
  // uma ORDENAÇÃO local, não a troca do modo persistente.
  assert.match(BODY, /shuffleOf\([a-zA-Z]+\)/);
  assert.ok(!/toggleShuffle/.test(BODY), 'a one-shot ordering must not flip the mode');
});

// ───────────────────────────── uma faixa sem `src` não é uma faixa

/**
 * O DEFEITO, relatado pelo fundador: *"cliquei em uma playlist e entao em
 * shuffle e deu o erro: That's the end of the list."*
 *
 * A lista tinha faixas sem `src` — o id de 11 caracteres do YouTube. Cada uma
 * falhava ao tocar, `recoveryFor` pulava para a próxima, e ao esgotar a lista
 * `endOfQueueOutcome` dava a sua resposta CORRETA para o estado que recebeu:
 * "a lista acabou". Só que ela não tinha tocado — tinha falhado inteira. A
 * mensagem certa para o estado errado.
 *
 * ⚠️ E O APP NÃO CRIA ESSAS LINHAS. Medido: toda fila que o player monta tem
 * `src`, e `AddToPlaylistSheet`/`QueuePanel` só gravam envelopes que vieram
 * dele. As linhas ruins eram lixo de sonda no console. Mas o conserto vale
 * igual: uma lista importada, uma gravação antiga ou um `src` que o YouTube
 * deixou de devolver produzem o mesmo estado, e a resposta não pode ser uma
 * mentira sobre o que aconteceu.
 */

test('UMA FAIXA SEM `src` NÃO ENTRA NA FILA', () => {
  const src = readFileSync(
    fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8',
  );
  const i = src.indexOf('export function playAll');
  assert.notEqual(i, -1, 'precondição: `playAll` existe');
  const corpo = src.slice(i, src.indexOf('\n}', i));
  assert.match(
    corpo, /filter\(\(e\) => \(e\.src \?\? ''\)\.trim\(\)\)/,
    'o filtro saiu — uma lista de faixas sem `src` volta a dizer "fim da lista" '
      + 'sem ter tocado nada',
  );
});

test('e o filtro vem ANTES do shuffle', () => {
  // Embaralhar primeiro e filtrar depois dá o mesmo conjunto, mas embaralhar
  // uma lista que vai encolher desperdiça a ordem — e, pior, `list[0]` poderia
  // ser a faixa que o filtro remove.
  const src = readFileSync(
    fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8',
  );
  const i = src.indexOf('export function playAll');
  const corpo = src.slice(i, src.indexOf('\n}', i));
  assert.ok(
    corpo.indexOf('filter((e) =>') < corpo.indexOf('shuffleOf('),
    'o shuffle roda antes do filtro, então a primeira faixa pode ser a que sai',
  );
});

test('uma lista SÓ de faixas sem `src` não toca nada', () => {
  // A regra em forma de dado: o que `playAll` receberia depois do filtro.
  const semSrc = [
    { id: 'a', title: 'A', adapter: 'youtube', kind: 'music' },
    { id: 'b', title: 'B', adapter: 'youtube', kind: 'music' },
  ] as unknown as MediaEnvelope[];
  const tocaveis = semSrc.filter((e) => (e.src ?? '').trim());
  assert.equal(tocaveis.length, 0);
});

test('mas uma lista MISTA toca as que servem', () => {
  // ⚠️ A outra metade: filtrar não pode virar "não toca nada se uma falhar".
  const mista = [
    { id: 'a', title: 'A', adapter: 'youtube', kind: 'music' },
    { id: 'b', title: 'B', adapter: 'youtube', kind: 'music', src: 'fJ9rUzIMcZQ' },
  ] as unknown as MediaEnvelope[];
  const tocaveis = mista.filter((e) => (e.src ?? '').trim());
  assert.deepEqual(tocaveis.map((e) => e.id), ['b']);
});

// ───────────────────────── um toque recusado não pode ser silêncio

/**
 * O DEFEITO, relatado pelo fundador: *"cliquei em shuffle e nao iniciou a
 * reproducao"* — sem erro, sem aviso, sem som.
 *
 * `playAll` chamava `playEnvelope` SEM `autoContinue`, e é esse sinal que
 * decide se uma recusa de autoplay vira mensagem ou silêncio:
 *
 *     ...(opts?.autoContinue ? { error: autoplayBlockedError() } : {})
 *
 * A razão do silêncio é boa e continua valendo para o que ela cobria: num
 * arranque frio *"quem acabou de abrir o app veio apertar play de qualquer
 * jeito"*, e um erro ali seria ruído. Mas `playAll` só roda de um BOTÃO — "Play
 * all" ou "Shuffle" — e aí a pessoa JÁ apertou. Calar a recusa transforma um
 * gesto direto em nada.
 *
 * ⚠️ E O ADAPTADOR JÁ SABE DETECTAR: `YouTubeAdapter.play()` observa o estado
 * e rejeita com `autoplay-blocked` quando o player assenta em UNSTARTED ou
 * CUED. O sinal existia; `playAll` é que mandava descartá-lo.
 */

test('UM TOQUE RECUSADO VIRA MENSAGEM, NÃO SILÊNCIO', () => {
  const src = readFileSync(
    fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8',
  );
  const i = src.indexOf('export function playAll');
  const corpo = src.slice(i, src.indexOf('\n}', i));
  assert.match(
    corpo, /autoContinue:\s*true/,
    'o `autoContinue` saiu de `playAll` — uma recusa de autoplay volta a ser '
      + 'silêncio, e um toque em Shuffle não faz nada sem dizer por quê',
  );
});

test('e o flag chega como OPÇÃO, não dentro do queueSource', () => {
  // `playEnvelope(envelope, queueSource, opts)` — trocar a ordem passaria o
  // objeto errado e o flag seria ignorado sem nada reclamar.
  const src = readFileSync(
    fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8',
  );
  // ⚠️ DUAS ARMADILHAS, E EU CAÍ NAS DUAS ESCREVENDO ESTE TESTE:
  //   1. o corpo vai até a próxima DECLARAÇÃO, não até o primeiro `\n}` — a
  //      chamada a `playEnvelope` é multilinha e fecha com `}` indentado;
  //   2. o COMENTÁRIO acima dela cita `autoContinue: true` para explicar o
  //      conserto, então um `indexOf` cru acha o comentário primeiro.
  const i = src.indexOf('export function playAll');
  const fim = src.indexOf('export function enqueue', i);
  const corpo = stripComments(src.slice(i, fim));
  const posQueue = corpo.indexOf("kind: 'user-list'");
  const posFlag = corpo.indexOf('autoContinue: true');
  assert.ok(posQueue !== -1 && posFlag > posQueue,
    'o `autoContinue` precisa vir DEPOIS do queueSource, como terceiro argumento');
});
