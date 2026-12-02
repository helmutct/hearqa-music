/**
 * The queue must be reachable on the device most people use.
 *
 * THE REPORT: "there is a playlist button only if the user navigates to the
 * playing song, one icon to open it (but this icon also is not working, does
 * nothing)."
 *
 * It did nothing, and worse than nothing. `NowPlayingScreen` rendered the queue
 * column as `panel === 'queue' ? 'hidden md:block' : 'hidden'` — below 768px
 * BOTH branches are `display:none`, so the control shipped at every width while
 * its target existed at none. And because `showLyricStrip` was
 * `panel === 'lyrics' && …`, the same tap moved `panel` off `'lyrics'` and hid
 * the karaoke strip. On a phone the button's only observable effect was a loss.
 *
 * `playerLayout.test.ts` asserted that exact class string as CORRECT, which is
 * how it survived: the bug had a passing test.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const read = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

const PLAYER = read('../screens/NowPlayingScreen.tsx');
const BAR = read('./NowPlayingBar.tsx');
const PANEL = read('./QueuePanel.tsx');

test('THE QUEUE HAS A PHONE SURFACE', () => {
  // A sheet, because below `md` there is no column to reveal.
  assert.match(PLAYER, /QueueSheet/, 'the player must be able to open a queue sheet');
  assert.match(BAR, /QueueSheet/, 'and so must the mini player');
});

test('opening the queue does not close the lyrics', () => {
  // The queue is its own state now. While it was a `panel` value, selecting it
  // necessarily deselected `'lyrics'`.
  assert.match(PLAYER, /const \[queueOpen, setQueueOpen\] = useState\(false\)/);
  assert.ok(
    !/setPanel\('queue'\)/.test(PLAYER),
    'the queue must not be a panel — that coupling is what hid the lyrics',
  );
});

test('the mini player can reach the queue AT EVERY WIDTH', () => {
  // The surface that is on screen almost all the time. Before this there was
  // no route to the queue from it at all.
  const i = BAR.indexOf('setQueueOpen(true)');
  assert.notEqual(i, -1, 'the mini player needs its own queue control');

  // ⚠️ ESTE TESTE EXIGIA `md:hidden` E ISSO ERA O BUG. Ele afirmava "phones
  // only — above md the column is better", e a coluna nunca existiu (ver
  // `playerLayout.ts`). Um telefone DEITADO tem 832 CSS px, passa de `md`, e o
  // botão sumia: sobrava a aba "Queue", que abre uma PÁGINA no lugar da Home.
  //
  // Medido no aparelho, e relatado como "o botao playlist vai pra pagina
  // principal ao inves de mostrar playlist".
  const botao = BAR.slice(Math.max(0, i - 200), i + 400);
  assert.ok(
    !/md:hidden/.test(botao),
    'o botão de fila não pode desaparecer acima de `md` — é onde o telefone deitado vive',
  );
});

test('⚠️ A PLAYLIST ANDA, NÃO ENCOLHE — a faixa tocada continua na lista', () => {
  // ⚠️ ESTE TESTE MUDOU DE MECANISMO E MANTEVE A INVARIANTE, e os dois defeitos
  // que ele já apanhou explicam porquê.
  //
  //   defeito 1  `queue.slice(queueIndex + 1)` escondia a faixa corrente, e uma
  //              fila de uma faixa dizia "nada na fila" sobre a música que
  //              tocava. Consertado fixando-a no topo.
  //   defeito 2  (relatado agora) *"quando uma musica da playlist termina ele
  //              sai da playlist"*. Medido: 41 faixas viravam 40 ao fim da
  //              primeira. O `slice` continuava lá — a fila era CONSUMIDA.
  //
  // O conserto dos dois é o mesmo: mostrar a fila INTEIRA e mover o destaque.
  // Com isso a linha fixada deixou de fazer sentido (desenharia a faixa duas
  // vezes), então o que se prende aqui é a INVARIANTE, não o mecanismo antigo.
  assert.ok(
    !/queue\.slice\(queueIndex \+ 1\)/.test(PANEL),
    'o painel voltou a fatiar a fila — a faixa que acaba some da lista e não ' +
      'há como voltar a ela',
  );
  assert.match(
    PANEL,
    /active=\{i === queueIndex\}/,
    'a faixa corrente deixou de ser marcada na própria lista — sem isso ela ' +
      'ou some ou precisa ser desenhada duas vezes',
  );
  const early = PANEL.indexOf('if (!visiveis.length) {');
  assert.equal(early, -1, 'an early return also hid Save and Clear');
});

test('the queue controls are real touch targets', () => {
  // 30px (p-2 + a 14px icon) in the panel and 36px in the player header,
  // against the 44px the rest of the app declares.
  assert.ok(!/rounded-full p-2 \$\{surface\.hover\}/.test(PANEL), 'panel buttons must be 44px');
  assert.ok(
    !/className=\{`rounded-full p-2 \$\{surface\.hover\} \$\{focusRing\}`\}/.test(PLAYER),
    'player header buttons must be 44px',
  );
});
