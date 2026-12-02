/**
 * A song with words but no timing must still show its words.
 *
 * TWO REPORTS, ONE BRANCH. "Você Roubou Meu Vídeo Cassete" has `synced=0,
 * plain=true` — LRCLIB holds 11 rows for it, every one plain-only, so there are
 * no timestamps in existence for that song.
 *
 *   1st: "lyrics in the correct place (3 lines) but also in the wrong place,
 *         the complete lyrics fulfilling the entire page, one covering the
 *         other". The plain branch ignored `lineWindow` and returned an
 *         unbounded <p> into the phone strip's slot, pushing the transport
 *         controls off the bottom.
 *   2nd: "previously the lyrics was there (but incorrectly in the page), now
 *         there is no lyrics for it, is the solution really good?" — the fix
 *         had replaced the words with a "tap to read" stub.
 *
 * The first fix was right about the HEIGHT and wrong about the WORDS. Not
 * knowing which line is being sung is a reason not to highlight one; it is not
 * a reason to hide the lyric sheet.
 *
 * It also made this app diverge from its siblings, which is how a "fix" becomes
 * an inconsistency: `hearqa-karaoke`'s `LyricsStage` falls back to
 * `lyrics.plain`, and `hearqa-website`'s own `LyricsPanel` renders it directly.
 * These are independent npm packages that keep COPIES of shared patterns
 * (guarded by `check-shared-drift.mjs`), not shared modules — so nothing here
 * can break karaoke, but drifting from it silently is its own defect.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const panel = () =>
  stripComments(readFileSync(fileURLToPath(new URL('./LyricsPanel.tsx', import.meta.url)), 'utf8'));

/**
 * The PLAIN branch only — everything after the synced return.
 *
 * NOT `indexOf('if (lineWindow)')`, which was the first attempt and matched the
 * scroll-suppression guard 150 lines earlier: all three tests failed against
 * correct code, and would have passed against a stub. An anchor has to be
 * unique to the thing being tested, or it is testing somewhere else.
 */
const plainBranch = () => {
  const src = panel();
  const i = src.lastIndexOf('if (lineWindow)');
  assert.ok(i > 0, 'the plain-lyrics branch must exist');
  return src.slice(i);
};

test('the words are rendered, not a stub', () => {
  // The windowed branch must reach the WORDS. A stub key here is exactly the
  // regression that was reported back.
  //
  // ⚠️ ANCHORED ON THE SOURCE OF THE TEXT, NOT ITS SPELLING. This used to grep
  // for the literal `{lyrics.plain}` and failed on a CORRECT change: the branch
  // now renders `{corrido}`, which is `lyrics.plain` falling back to the cue
  // text — because a cue sheet from the wrong recording can carry timings with
  // no plain text, and rendering `lyrics.plain` there left the box EMPTY, the
  // worst of the three rungs. The project's own CLAUDE.md warns about this
  // class: "a âncora por texto da fonte falha em mudança correta."
  // ⚠️ SÓ O RAMO DA JANELA. O `slice(0, 400)` original existia para isto, e o
  // meu 700 passou por cima: alcançou o `return` seguinte (a folha inteira),
  // que também renderiza o texto — então a asserção ficava VERDE com um stub
  // na faixa do telefone. Medido, substituindo o conteúdo por `STUB`: 3 passed.
  //
  // O fim do ramo é o seu `</div>`, não um número de caracteres.
  const todo = plainBranch();
  const fim = todo.indexOf('</div>');
  assert.ok(fim > 0, 'precondição: o ramo da janela fecha a sua caixa');
  const janela = todo.slice(0, fim);

  assert.match(
    janela,
    /\{(lyrics\.plain|corrido)\}/,
    'a plain-only song must show its words in the strip, not a placeholder',
  );
  // E o que ela renderiza tem de PARTIR de `lyrics.plain`: um fallback que
  // nunca o lê deixaria de mostrar justamente as palavras que existem.
  assert.match(
    panel(),
    /corrido\s*=\s*lyrics\.plain\s*\|\||\{lyrics\.plain\}/,
    'o texto do strip não parte de `lyrics.plain`',
  );
});

test('and they cannot push the transport controls off screen', () => {
  // The original defect: no max-height and no scroller in a slot sized for
  // three lines. Both halves are required — a max-height without overflow
  // CLIPS the lyrics, which is a different bug wearing the same fix.
  const block = plainBranch().slice(0, 400);
  assert.match(block, /max-h-\d+/, 'the plain strip must be height-bounded');
  assert.match(block, /overflow-y-auto/, 'bounded height without a scroller hides lyrics');
});

test('no active-line highlight is claimed for untimed lyrics', () => {
  // The honest part of the first fix, kept: with no timestamps there is no
  // "current line", and styling one would be a guess presented as karaoke.
  assert.ok(
    !/activeRef/.test(plainBranch().slice(0, 400)),
    'an untimed lyric sheet must not pretend to follow the song',
  );
});
