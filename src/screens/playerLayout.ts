/**
 * What the full-screen player shows at a given size.
 *
 * MEASURED PROBLEM (1146x749 desktop, before this)
 * ================================================
 *   artwork          384x384 in a 1146px viewport  -> 762px unused horizontally
 *   padding-bottom   173px, reserving room for a tab bar + mini-player that
 *                    THIS SCREEN NEVER RENDERS     -> a dead strip at the foot
 *   panels           artwork / lyrics / queue were mutually exclusive, so a
 *                    desktop with room for all three still made you toggle
 *
 * THE RULE
 * ========
 * Panels are exclusive only when there is not room for them. Space decides,
 * not the breakpoint name:
 *
 *   wide   (>= 1024px)  art + lyrics + queue, all at once, no toggling
 *   medium (>= 768px)   art + ONE side panel, toggled (lyrics or queue)
 *   narrow (< 768px)    art, with a 3-LINE lyric strip under it
 *
 * WHY A 3-LINE STRIP ON A PHONE and not the full lyric sheet: a phone cannot
 * show a whole song, so the full sheet is a wall of text you must scroll while
 * singing. `hearqa-karaoke`'s stage solved this — "the line before for
 * orientation, the CURRENT line huge" — and the same reasoning applies here.
 * Three lines fit under the artwork without displacing the controls.
 *
 * Pure, so the decision is testable: this app's tests are `node --test` with
 * no DOM harness.
 *
 * THIS MODULE IS THE ONLY PLACE THAT DECIDES, and it was not always.
 * ==================================================================
 * It used to be imported by NOTHING at runtime — only by its own test, plus a
 * comment in `LyricsPanel` naming a function nobody called. `NowPlayingScreen`
 * hard-coded `lineWindow={3}`, hard-coded the Tailwind classes, and re-derived
 * `768` as a magic number in a `matchMedia` call. The comment on the constants
 * below claimed "CSS and this function cannot disagree"; because the component
 * never asked, they disagreed silently, and shipped three bugs:
 *
 *   - `lg:block` was applied UNCONDITIONALLY alongside a conditional `hidden`.
 *     Equal specificity, so the later rule in the generated CSS won: at >=1024px
 *     the lyrics column was on regardless of the toggle, and `aria-pressed`
 *     reported "not pressed" while lyrics were plainly visible.
 *   - Below `md` the hidden column still MOUNTED (`display:none` is not
 *     unmounted), so every phone track fetched its lyrics and sync offset twice.
 *   - A phone could never see a full lyric sheet at all: the strip was pinned to
 *     three lines with no way to expand, and the full column was `display:none`.
 *
 * So visibility is now decided HERE, in JS, and the component renders what it is
 * told. There is no CSS race to lose because there is no longer a race.
 */

export type PlayerLayout = 'narrow' | 'medium' | 'wide';

/** Which side panel the user has selected. `none` = artwork only. */
export type PlayerPanel = 'none' | 'queue' | 'lyrics';

/**
 * What the player opens on.
 *
 * LYRICS, deliberately. This was `'none'`, so the karaoke strip — the thing
 * that most distinguishes this player — only appeared if the user found the
 * toggle. Coverage justifies the flip: real songs hit LRCLIB reliably (8 of 8
 * sampled, including decorated titles like "Coldplay - Fix You | Glastonbury
 * 2024"), and the misses are radio streams, study mixes and compilations —
 * things with no lyrics because they are not songs.
 */
export const DEFAULT_PANEL: PlayerPanel = 'lyrics';

/**
 * Should the lyric surface render for a track whose lyrics are known absent?
 *
 * No — defaulting a panel open that says "No lyrics for this one" reads as
 * broken. `null` means the lookup has not settled, and the surface stays up
 * through it rather than flashing in afterwards.
 */
export function lyricsWorthShowing(hasLyrics: boolean | null): boolean {
  return hasLyrics !== false;
}

/** Tailwind's own `md` / `lg` stops, so CSS and this function cannot disagree. */
const MD = 768;
const LG = 1024;

export function layoutFor(viewportWidth: number): PlayerLayout {
  if (viewportWidth >= LG) return 'wide';
  if (viewportWidth >= MD) return 'medium';
  return 'narrow';
}

/**
 * O que ocupa o quadro: um VÍDEO 16:9 ou uma CAPA quadrada.
 *
 * MEDIDO nos pools de produção: de 183 faixas, **9% são `official_video`** — o
 * resto é áudio com uma imagem parada. Por isso o quadro não pode ser 16:9
 * sempre (esticaria um JPEG de 384px) nem 1:1 sempre, que era o estado
 * anterior: `aspect-square` num vídeo widescreen corta as laterais, e o
 * fundador viu isso — "ela corta parte do video, tanto em retrato como em
 * paisagem".
 */
/**
 * Abaixo desta altura, em CSS px, a tela é "baixa" — um telefone deitado.
 *
 * MEDIDO: o Galaxy S23 FE são 384x832 CSS px (1080x2340 físicos ÷ 2.8125), ou
 * 832x384 deitado. Um laptop pequeno tem ~800 de altura mesmo deitado. 600
 * fica no meio do vazio entre os dois, e não numa das bordas.
 */
const ALTURA_BAIXA = 600;

export type FrameShape = 'video' | 'square';

export function frameShapeFor(isVideo: boolean): FrameShape {
  return isVideo ? 'video' : 'square';
}

/**
 * A proporção do quadro, como CSS.
 *
 * `16 / 9` é a proporção que o YouTube entrega para praticamente todo upload
 * moderno — o player encaixa o que não for nela com tarjas, dentro do próprio
 * iframe, que é onde essa decisão pertence. Nós damos a caixa certa e paramos
 * de cortar.
 */
export function frameAspect(shape: FrameShape): string {
  return shape === 'video' ? '16 / 9' : '1 / 1';
}

/**
 * O celular deitado ganha DUAS COLUNAS; em pé, três linhas.
 *
 *   RETRATO           PAISAGEM
 *   ┌───────────┐     ┌──────────┬──────────┐
 *   │  vídeo    │     │          │  letra   │
 *   ├───────────┤     │  vídeo   ├──────────┤
 *   │  letra    │     │          │ controles│
 *   ├───────────┤     └──────────┴──────────┘
 *   │ controles │
 *   └───────────┘
 *
 * ⚠️ TELA CHEIA FOI TENTADA E DESCARTADA: um vídeo sozinho em 832x384 esconde
 * a letra sincronizada e o transporte, que são o produto tanto quanto a
 * imagem. Duas colunas usam a forma da tela em vez de brigar com ela.
 *
 * A CONDIÇÃO É A FORMA, NÃO O TAMANHO — `layoutFor` decide por LARGURA, e um
 * telefone deitado tem 832px, o que o faz cair em `medium` e receber o layout
 * de tablet. Aqui a pergunta é "esta tela é baixa e larga?".
 */
export function isLandscapePhone(opts: {
  viewportWidth: number;
  viewportHeight: number;
}): boolean {
  const { viewportWidth, viewportHeight } = opts;
  if (viewportWidth <= viewportHeight) return false;
  // O CORTE É A ALTURA EM CSS PX, medido no aparelho e não adivinhado: o
  // Galaxy S23 FE reporta 1080x2340 FÍSICOS com densidade 2.8125, ou seja
  // **384x832 em CSS px** — deitado, 832x384. Um laptop tem ~800 de altura
  // mesmo deitado, e lá as três colunas de `wide` já são a resposta.
  return viewportHeight < ALTURA_BAIXA;
}

/**
 * Quantas colunas o PALCO comporta — 1, 2 ou 3.
 *
 * O PEDIDO, do fundador no computador: *"nao gosto do uso do espaco da pagina
 * player... principalmente em telas maiores"*.
 *
 * MEDIDO na tela dele, com música tocando:
 *
 *     1512x982   vídeo 554px   **958px de vazio lateral (63%)**   4 linhas de letra
 *     1280x623   vídeo 498px   782px (61%)                        4 linhas
 *      420x900   vídeo 420px   **ZERO**                           5 linhas
 *
 * ⚠️ O TELEFONE É O ÚNICO QUE USA A TELA BEM. Nas grandes, o MESMO layout é
 * centrado e o que cresce é só o vazio. A mesma tela comporta **9 linhas de
 * letra e 9 faixas de fila** (`decisoes-medidas §4.83`).
 *
 * ⚠️ A CONDIÇÃO É O ESPAÇO QUE CABE, NÃO UM NÚMERO DE LARGURA SOLTO — e isto
 * não é preferência, é a armadilha que este arquivo já documenta: decidir por
 * largura fez um telefone DEITADO (832px, que cai em `medium`) ir para um ramo
 * de coluna onde **nada abria e a letra sumia junto**. `isLandscapePhone`
 * continua ganhando, e um telefone deitado fica nas duas colunas que já tem.
 *
 * OS CORTES, calculados e não escolhidos. Com 70% para o palco (a proporção do
 * documento de layouts canônicos do Google, que nomeia este caso por extenso —
 * *"an album of music supplemented with a playlist"*):
 *
 *     largura   palco 70%   vídeo real   hoje
 *       1512       1058        923*      554     *a ALTURA limita acima disto
 *       1280        896        896       554
 *       1024        717        717       554
 *        900        630        630       554
 *        834        584        584       554     +30px: não paga uma coluna
 *
 * Daí 900 para duas colunas — abaixo disso o ganho não cobre o que a coluna
 * tira — e 1200 para três, que é onde a classe `Large` do Material 3 começa e
 * multi-painel passa a ser o esperado.
 */
export type ColunasDoPalco = 1 | 2 | 3;

const LARGURA_DUAS_COLUNAS = 900;
const LARGURA_TRES_COLUNAS = 1200;

export function colunasDoPalco(opts: {
  viewportWidth: number;
  viewportHeight: number;
}): ColunasDoPalco {
  const { viewportWidth, viewportHeight } = opts;
  // O telefone deitado tem a sua própria resposta, já medida e desenhada.
  if (isLandscapePhone(opts)) return 2;
  // ⚠️ E A ALTURA TAMBÉM MANDA: numa janela baixa e larga que NÃO é telefone
  // (um laptop com a janela encolhida), três colunas deixariam cada uma com
  // altura de nada. O palco precisa de altura para o vídeo 16:9 valer a pena.
  if (viewportHeight < ALTURA_BAIXA) return 1;
  if (viewportWidth >= LARGURA_TRES_COLUNAS) return 3;
  if (viewportWidth >= LARGURA_DUAS_COLUNAS) return 2;
  return 1;
}

/** Does this layout show lyrics and queue together, without a toggle? */
export function showsBothPanels(layout: PlayerLayout): boolean {
  return layout === 'wide';
}


/**
 * Quantas linhas de letra cabem na altura que sobrou.
 *
 * MEDIDO no aparelho: a letra usava 196px de 832 (24% da tela) em retrato e
 * 104px em paisagem, enquanto o resto era vazio. A janela era fixa em TRÊS
 * linhas, independentemente do espaço — o fundador viu: "no retrato o lyrics
 * pode ocupar o espaço disponível da tela não usado pelos outros controles".
 *
 * ÍMPAR SEMPRE, porque a linha atual precisa ficar no MEIO: com um número par
 * ela cai acima ou abaixo do centro e o olho persegue o texto em vez de pousar
 * nele. Daí `| 1`.
 *
 * O piso é 3 (a janela de karaokê que já funcionava) e o teto é 9 — além disso
 * a linha atual se perde num muro de texto, que é o problema oposto.
 */
export function lyricLinesForHeight(alturaDisponivel: number): number {
  // ~30px por linha: 20px de altura de texto mais o `space-y-2` entre elas,
  // medido no strip renderizado.
  const cabem = Math.floor(alturaDisponivel / 30);
  return Math.min(9, Math.max(3, cabem | 1));
}

/**
 * Does the LYRICS COLUMN render — the tall scrolling sheet beside the artwork?
 *
 * Not the phone strip, which is `showsLyricStrip`. A wide screen shows the
 * column whatever the toggle says (there is room for everything); a medium one
 * shows it only when selected; a phone never does — it has no room for a column
 * beside 384px of artwork, and gets the strip instead.
 */
export function showsLyricsColumn(layout: PlayerLayout, panel: PlayerPanel): boolean {
  if (layout === 'narrow') return false;
  return showsBothPanels(layout) || panel === 'lyrics';
}

/** The three-line karaoke strip under the artwork. Phone only, and opt-in. */
export function showsLyricStrip(layout: PlayerLayout, panel: PlayerPanel): boolean {
  return layout === 'narrow' && panel === 'lyrics';
}

/**
 * ⚠️ NÃO EXISTE COLUNA DE FILA, EM LARGURA NENHUMA — e `queueOpensSheet` foi
 * embora com essa descoberta.
 *
 * Havia DUAS funções aqui descrevendo uma coluna que nenhum JSX jamais montou:
 * `showsQueueColumn`, que só pintava um ícone, e `queueOpensSheet`, que
 * perguntava "sheet ou coluna?" quando a resposta é sempre sheet.
 *
 * O CUSTO REAL, medido no aparelho do fundador, DEITADO: 832x384 CSS px cai em
 * `medium` por LARGURA, então `queueOpensSheet` devolvia `false` num TELEFONE e
 * o toque ia para o ramo da coluna. Nada abria — e como esse ramo fazia
 * `setPanel('queue')`, a letra sincronizada SUMIA junto. O único efeito
 * observável do botão era uma perda, exatamente o defeito que
 * `queueReachable.test.ts` já descreve como corrigido uma vez.
 *
 * É a mesma armadilha que `isLandscapePhone` existe para evitar (*"A CONDIÇÃO É
 * A FORMA, NÃO O TAMANHO"*), mas a correção certa não era trocar um critério
 * por outro: com uma superfície só, não há pergunta a fazer. O componente chama
 * `setQueueOpen(true)` direto.
 */


/**
 * Qual superfície o botão da FILA deve accionar.
 *
 * ⚠️ O BOTÃO ABRIA UMA FOLHA POR CIMA DA COLUNA DE FILA. `setQueueOpen(true)`
 * era incondicional, então numa tela de três colunas o toque cobria a lista
 * que já estava visível ao lado — medido na tela do fundador.
 *
 * ⚠️ E A CONDIÇÃO É `colunas`, NUNCA UMA LARGURA SOLTA. Este arquivo regista o
 * defeito que a largura sozinha já causou: um telefone DEITADO tem 832px, caía
 * em `medium`, o toque ia para o ramo da coluna, **nada abria e a letra sumia
 * junto**. `colunasDoPalco` decide por forma E espaço, e é a única resposta
 * que serve aqui.
 */
export function superficieDaFila(colunas: ColunasDoPalco): 'coluna' | 'folha' {
  return colunas === 3 ? 'coluna' : 'folha';
}
