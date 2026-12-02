/**
 * The slice of lyric lines to show when the screen cannot hold the whole song.
 *
 * WHY A WINDOW AT ALL
 * ===================
 * A phone cannot show a full lyric sheet, so rendering every line gives you a
 * wall of text that scrolls under your thumb while you are trying to sing.
 * `hearqa-karaoke`'s stage settled this already — "the line before for
 * orientation, the CURRENT line huge" — and the same reasoning applies to the
 * music player on a small screen.
 *
 * THE SHAPE: one line of history, the current line, then the rest upcoming.
 * Keeping the previous line is what makes the window feel anchored rather than
 * jumping; showing more ahead than behind is what lets someone come in on time.
 */

export interface LyricWindow {
  /** Index into the full `synced` array where the slice starts. */
  start: number;
  /** Index one past the end, so `synced.slice(start, end)` is the window. */
  end: number;
}

export function lyricWindow(
  totalLines: number,
  activeIndex: number,
  size: number,
): LyricWindow {
  if (totalLines <= 0 || size <= 0) return { start: 0, end: 0 };
  if (totalLines <= size) return { start: 0, end: totalLines };

  // BEFORE THE FIRST LINE FIRES (`activeIndex === -1`) show the opening lines
  // rather than nothing: an intro can run 20+ seconds, and a blank strip during
  // it reads as "no lyrics for this song".
  if (activeIndex < 0) return { start: 0, end: size };

  // A LINHA ATUAL FICA NO MEIO, e não uma abaixo do topo.
  //
  // Isto era `activeIndex - 1`: uma linha de contexto atrás e todo o resto à
  // frente. Com a tira de 3 linhas de antes ninguém notava — 1 atrás e 1 à
  // frente JÁ é o centro. Quando a janela cresceu para caber na tela do
  // telefone (9 linhas em retrato), a mesma conta pôs a linha cantada em
  // SEGUNDO de nove, com sete linhas de futuro empurrando-a para o alto.
  //
  // Metade atrás centraliza em qualquer tamanho, e a divisão inteira resolve
  // os pares para o lado de mostrar mais futuro que passado — que é o lado
  // certo para quem está cantando junto.
  let start = activeIndex - (size >> 1);
  // Clamp at both ends so the window never runs off the array and never
  // shrinks below `size` — a shrinking strip makes the controls under it jump.
  if (start < 0) start = 0;
  if (start + size > totalLines) start = totalLines - size;
  return { start, end: start + size };
}
