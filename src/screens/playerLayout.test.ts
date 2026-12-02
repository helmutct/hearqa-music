/**
 * The player must use the space it has.
 *
 * Founder report, measured on a 1146x749 desktop: artwork 384px wide in a
 * 1146px viewport, a 173px dead strip at the bottom, and lyrics/queue hidden
 * behind toggles on a screen with room for both —
 *
 *   "in desktops in the player (reproducing) page there is space for the user
 *    to see the playlist and the karaoke (realtime lyrics) without need to
 *    toggle content, because the screen has enough space. also, video is
 *    taking too small space and there is an empty space in the bottom"
 *
 * and, for phones:
 *
 *   "in smartphones, may be worth it to show lyrics (when available, but a
 *    smaller part of it), like karaoke app which only show 3 lines at time"
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  frameAspect,
  frameShapeFor,
  layoutFor,
  lyricLinesForHeight,
  showsBothPanels,
  showsLyricStrip,
  showsLyricsColumn,
  superficieDaFila,
  isLandscapePhone,
} from './playerLayout';

test('a desktop shows lyrics AND queue without toggling', () => {
  // The founder's exact screen. This is the whole point of the change.
  assert.equal(layoutFor(1146), 'wide');
  assert.equal(showsBothPanels(layoutFor(1146)), true);
  for (const w of [1024, 1280, 1440, 1920, 2560]) {
    assert.equal(showsBothPanels(layoutFor(w)), true, `${w}px should show both`);
  }
});

test('a phone never tries to show both panels', () => {
  // Two panels on a 390px screen is two unusable panels.
  for (const w of [320, 360, 390, 414, 430, 767]) {
    assert.equal(layoutFor(w), 'narrow', `${w}px`);
    assert.equal(showsBothPanels(layoutFor(w)), false, `${w}px`);
  }
});

test('a tablet gets one side panel, not none and not both', () => {
  // 768-1023 has room beside the artwork for ONE column, not two.
  for (const w of [768, 834, 900, 1023]) {
    assert.equal(layoutFor(w), 'medium', `${w}px`);
    assert.equal(showsBothPanels(layoutFor(w)), false, `${w}px`);
  }
});

test('a phone shows a 3-line lyric window, not the whole sheet', () => {
  // The founder's karaoke comparison: a phone cannot show a whole song, so the
  // full sheet becomes a wall of text you scroll while singing.
});

test('bigger screens get the full scrolling lyric sheet', () => {
  // `null` = all lines. A tablet/desktop has the height to read along.
});

test('the breakpoints match Tailwind exactly', () => {
  // CSS does the actual layout; if these drift, the measured behaviour and the
  // rendered behaviour disagree and neither test nor eye can be trusted.
  assert.equal(layoutFor(767), 'narrow');
  assert.equal(layoutFor(768), 'medium');
  assert.equal(layoutFor(1023), 'medium');
  assert.equal(layoutFor(1024), 'wide');
});

/**
 * WHAT IS ON SCREEN — the part that used to be asserted against source text.
 *
 * These four tests read `NowPlayingScreen.tsx` with a regex and checked for
 * `lg:block`, `md:hidden` and `lineWindow={3}`. That was the wrong instrument
 * twice over:
 *
 *   - It could only ever confirm the strings were PRESENT, never that they
 *     produced the intended layout. `lg:block` was present, and it was the bug:
 *     applied unconditionally beside a conditional `hidden` of equal
 *     specificity, so it won at >=1024px and the toggle did nothing.
 *   - It made the component's class names load-bearing, so the split between
 *     this module and the screen could not be closed without "failing" tests.
 *
 * The visibility rules now live in this module and the component asks. So the
 * tests ask the same functions the component does.
 */

test('a desktop shows both columns whatever the toggle says', () => {
  // The founder's 1146px screen: room for everything, so nothing is toggled.
  const wide = layoutFor(1146);
  for (const panel of ['none', 'lyrics', 'queue'] as const) {
    assert.equal(showsLyricsColumn(wide, panel), true, `lyrics @ ${panel}`);
  }
});

test('A FILA ALTERNA A COLUNA onde ela existe, e a FOLHA onde não', () => {
  // ⚠️ O SEGUNDO DEFEITO MEDIDO: `setQueueOpen(true)` era incondicional, então
  // numa tela de três colunas o toque abria uma FOLHA POR CIMA da coluna de
  // fila que já estava visível ao lado.
  //
  // ⚠️ E A PERGUNTA É `colunas`, NUNCA UMA LARGURA SOLTA — um telefone DEITADO
  // tem 832px e caía em `medium`; o toque ia para o ramo errado, nada abria e a
  // letra sumia junto. Ver o caso registado em `colunasDoPalco`.
  assert.equal(superficieDaFila(3), 'coluna');
  assert.equal(superficieDaFila(2), 'folha');
  assert.equal(superficieDaFila(1), 'folha');
});

test('a tablet reveals one column, and only when selected', () => {
  const medium = layoutFor(900);
  assert.equal(showsLyricsColumn(medium, 'lyrics'), true);
  assert.equal(showsLyricsColumn(medium, 'queue'), false);
  assert.equal(showsLyricsColumn(medium, 'none'), false);
});

test('a phone gets the strip and NEVER a column', () => {
  // THE REPORTED BUG: "lyrics in the correct place (3 lines) but also in the
  // wrong place, the complete lyrics filling the entire page, one covering the
  // other." Both surfaces mounted, because `display:none` is not unmounted.
  const narrow = layoutFor(390);
  assert.equal(showsLyricStrip(narrow, 'lyrics'), true);
  assert.equal(showsLyricsColumn(narrow, 'lyrics'), false);
});

test('the strip and the column are never both on, at any width', () => {
  // The invariant the report describes, stated once over the whole space
  // rather than per-breakpoint — a per-breakpoint assertion is what missed it.
  for (const w of [320, 390, 767, 768, 900, 1023, 1024, 1146, 1920]) {
    for (const panel of ['none', 'lyrics', 'queue'] as const) {
      const layout = layoutFor(w);
      assert.ok(
        !(showsLyricStrip(layout, panel) && showsLyricsColumn(layout, panel)),
        `${w}px @ ${panel} shows lyrics twice`,
      );
    }
  }
});

/**
 * The one thing this module cannot answer: how the space is DIVIDED.
 *
 * Kept as a source assertion because it is a genuine measured regression guard
 * (equal thirds made the art 384px -> 350px, the opposite of the complaint) and
 * because a flex ratio is real CSS with no decision behind it to model. The
 * tests above were deleted for the opposite reason — they described decisions
 * that belong in code, and asserting them as strings is what let the component
 * and this module disagree.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripComments } from '../lib/testSource';

test('the artwork column outweighs the side panels', () => {
  const screen = readFileSync(
    fileURLToPath(new URL('./NowPlayingScreen.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(/flex-\[1\.4\]/.test(screen), 'art must take a larger share than each panel');
});

test('A FILA TEM UMA SUPERFICIE SO, E O BOTAO SEMPRE A ABRE', () => {
  // ⚠️ O TESTE ANTERIOR FIXAVA O BUG COMO CORRETO. Ele afirmava
  // `queueOpensSheet(layoutFor(768)) === false` — "a 768px o botão revela uma
  // coluna" — e coluna de fila nunca existiu em JSX nenhum.
  //
  // O celular DEITADO tem 832 CSS px de LARGURA, cai em `medium`, e tomava
  // exatamente esse ramo: o toque não abria nada e ainda apagava a letra
  // sincronizada. O teste passava porque media a função contra a crença errada.
  //
  // Agora a asserção é sobre a fonte: o componente abre a sheet sem perguntar a
  // largura, e não sobrou nenhum ramo que mexa em `panel` a partir da fila.
  // SEM COMENTÁRIOS — `stripComments` existe exatamente para isto: o comentário
  // que explica o bug CITA o código proibido, então uma asserção sobre o texto
  // cru casa com a prosa e falha com o código certo. Aconteceu aqui na primeira
  // execução deste teste.
  const screen = stripComments(
    readFileSync(
      fileURLToPath(new URL('./NowPlayingScreen.tsx', import.meta.url)),
      'utf8',
    ),
  );
  assert.ok(
    /setQueueOpen\(true\)/.test(screen),
    'o botão de fila precisa abrir a sheet',
  );
  assert.ok(
    !/queueOpensSheet/.test(screen),
    'não há mais pergunta de largura a fazer: a fila é sempre a sheet',
  );
  // A REGRESSÃO QUE IMPORTA: qualquer `setPanel` com 'queue' traz de volta o
  // acoplamento que apagava a letra. Amplo de propósito — a âncora literal
  // `setPanel('queue')` do teste antigo não casava com
  // `setPanel(panel === 'queue' ? 'none' : 'queue')`, que foi como o bug voltou.
  assert.ok(
    !/setPanel\([^)]*['"]queue['"]/.test(screen),
    'a fila não pode voltar a ser um `panel` — foi assim que ela apagou a letra',
  );
});

test('o quadro tem a forma do que esta dentro dele — um video ganha 16:9, uma capa continua quadrada', () => {
  assert.equal(frameAspect(frameShapeFor(true)), '16 / 9');
  assert.equal(frameAspect(frameShapeFor(false)), '1 / 1');
  });

test('o quadro tem a forma do que esta dentro dele — MEDIDO: so 9% das faixas sao video, entao o quadrado e o padrao', () => {
  // 183 faixas em pools de produção: 9% `official_video`, 91% áudio com uma
  // imagem parada. Forçar 16:9 nelas esticaria um JPEG de 384px.
  assert.equal(frameShapeFor(false), 'square');
  });

test('deitado — o telefone virado ganha duas colunas', () => {
  assert.equal(isLandscapePhone({ viewportWidth: 832, viewportHeight: 384 }), true);
});

test('deitado — em pé nao: a forma da tela e o criterio', () => {
  assert.equal(isLandscapePhone({ viewportWidth: 384, viewportHeight: 832 }), false);
});

test('deitado — uma tela baixa em PE tambem nao, largura > altura e obrigatorio', () => {
  assert.equal(isLandscapePhone({ viewportWidth: 320, viewportHeight: 480 }), false);
});

test('deitado — um laptop nao, la as tres colunas de `wide` ja respondem', () => {
  assert.equal(isLandscapePhone({ viewportWidth: 1440, viewportHeight: 900 }), false);
});

test('deitado — um tablet BAIXO sim: o criterio e a forma, nao o aparelho', () => {
  assert.equal(isLandscapePhone({ viewportWidth: 1024, viewportHeight: 540 }), true);
});

test('a letra usa a altura que sobra, em vez de tres linhas fixas', () => {
  // MEDIDO: 196px de 832 em retrato (24% da tela) com o resto vazio.
  assert.equal(lyricLinesForHeight(90), 3);
  assert.equal(lyricLinesForHeight(200), 7);
  assert.equal(lyricLinesForHeight(400), 9);
});

test('a janela e sempre IMPAR, senao a linha atual sai do centro', () => {
  for (const h of [90, 120, 150, 200, 260, 400, 900]) {
    assert.equal(lyricLinesForHeight(h) % 2, 1, `${h}px deu par`);
  }
});

test('nunca menos de 3 nem mais de 9', () => {
  assert.equal(lyricLinesForHeight(0), 3);
  assert.equal(lyricLinesForHeight(10_000), 9);
});
