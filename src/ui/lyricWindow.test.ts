/**
 * On a phone the lyric strip must stay a fixed size and stay anchored.
 *
 * Founder: "in smartphones, may be worth it to show lyrics (when available,
 * but a smaller part of it), like karaoke app which only show 3 lines at time.
 * because smartphone screen doesn't support the complete lyrics."
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lyricWindow } from './lyricWindow';

const SIZE = 3;

test('the window keeps one line of history and shows what is coming', () => {
  // Anchoring on the previous line is what stops the strip jumping every time
  // a line fires, and it lets a singer see the next line early enough to come
  // in on time.
  assert.deepEqual(lyricWindow(20, 5, SIZE), { start: 4, end: 7 });
});

test('the window never shrinks, at either end of the song', () => {
  // A strip that gets shorter near the start or the end would shift the
  // transport controls under it — the layout must not move while playing.
  const first = lyricWindow(20, 0, SIZE);
  assert.equal(first.end - first.start, SIZE);
  assert.deepEqual(first, { start: 0, end: 3 });

  const last = lyricWindow(20, 19, SIZE);
  assert.equal(last.end - last.start, SIZE);
  assert.deepEqual(last, { start: 17, end: 20 });
});

test('a long intro shows the opening lines, not a blank strip', () => {
  // `activeIndex === -1` until the first cue fires, which can be 20+ seconds
  // into a track. Blank there reads as "this song has no lyrics".
  assert.deepEqual(lyricWindow(20, -1, SIZE), { start: 0, end: 3 });
});

test('a song shorter than the window shows all of it', () => {
  assert.deepEqual(lyricWindow(2, 0, SIZE), { start: 0, end: 2 });
  assert.deepEqual(lyricWindow(3, 1, SIZE), { start: 0, end: 3 });
});

test('the window never runs off the array', () => {
  // Fuzzed: an out-of-range slice would throw or render blanks mid-song.
  for (let total = 1; total <= 30; total++) {
    for (let active = -1; active < total; active++) {
      const w = lyricWindow(total, active, SIZE);
      assert.ok(w.start >= 0, `start ${w.start} for total=${total} active=${active}`);
      assert.ok(w.end <= total, `end ${w.end} for total=${total} active=${active}`);
      assert.ok(w.start <= w.end, `inverted for total=${total} active=${active}`);
      if (total >= SIZE) {
        assert.equal(w.end - w.start, SIZE, `size drift at total=${total} active=${active}`);
      }
    }
  }
});

test('degenerate input is not a crash', () => {
  assert.deepEqual(lyricWindow(0, 0, SIZE), { start: 0, end: 0 });
  assert.deepEqual(lyricWindow(10, 3, 0), { start: 0, end: 0 });
});

test('a linha atual fica no MEIO da janela, não no topo', () => {
  // O bug que o fundador viu: 9 linhas em retrato punham a cantada em 2ª de 9,
  // com sete linhas de futuro empurrando-a para cima da tela.
  const w = lyricWindow(40, 20, 9);
  assert.equal(20 - w.start, 4, 'quatro linhas de passado');
  assert.equal(w.end - 1 - 20, 4, 'quatro linhas de futuro');
});

test('centraliza em qualquer tamanho de janela', () => {
  // A tira de 3 linhas — onde `activeIndex - 1` por acaso JÁ centralizava — não
  // pode regredir enquanto a de 9 é corrigida.
  for (const size of [3, 5, 7, 9]) {
    const w = lyricWindow(60, 30, size);
    assert.equal(30 - w.start, size >> 1, `passado errado em size=${size}`);
    assert.equal(w.end - w.start, size, `tamanho errado em size=${size}`);
  }
});
