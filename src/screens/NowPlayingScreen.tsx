import {
  ChevronDown, Heart, ListMusic, ListPlus, Loader2, Maximize2, Mic2, Minimize2,
  Search as SearchIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { emptyPlayerView } from './nowPlayingState';
import {
  DEFAULT_PANEL,
  frameAspect,
  frameShapeFor,
  isLandscapePhone,
  lyricLinesForHeight,
  lyricsWorthShowing,
  colunasDoPalco,
  showsLyricStrip,
  showsLyricsColumn,
  superficieDaFila,
  type PlayerPanel,
} from './playerLayout';
import { usePlayerLayout, useViewport } from './usePlayerLayout';
import { mountsVideoFrame } from '../lib/types';
import { useSwipe } from '../lib/nav/useSwipe';
import { toggleLike, useSession } from '../lib/sessionStore';
import { useT } from '../lib/useT';
import * as player from '../player/musicPlayerSingleton';
import { readPlayerPrefs, writePlayerPrefs } from '../player/playerPrefs';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { VideoOrArtwork } from '../ui/VideoOrArtwork';
import { LyricsPanel } from '../ui/LyricsPanel';
import { AmbientMicButton } from '../ui/AmbientMicButton';
import { QueuePanel } from '../ui/QueuePanel';
import { QueueSheet } from '../ui/QueueSheet';
import { useAddToPlaylist } from '../ui/useAddToPlaylist';
import { PlayerGlass, usePlayerGlass } from '../ui/PlayerGlass';
import { hint } from '../ui/hint';
import { accent, focusRing, surface } from '../ui/tokens';

// The QUEUE IS NO LONGER A `panel`. It was, and that coupling is what made the
// phone button destructive: selecting 'queue' moved `panel` away from 'lyrics',
// so the karaoke strip vanished while the queue stayed hidden behind a
// breakpoint that never matched. Its own boolean, its own surface.

/**
 * The full-screen player.
 *
 * Replaced a 721-line component that mixed six unrelated concerns (video
 * embed, id resolution, keyboard shortcuts, fake karaoke, a non-functional
 * equalizer, and the queue). Each of those is now either its own component or
 * deleted for being decoration.
 */
export function NowPlayingScreen({
  onCollapse,
  expandido,
  onToggleExpandido,
  onSearch,
}: {
  onCollapse: () => void;
  /** O vídeo está expandido, escondendo letra e fila? */
  expandido: boolean;
  onToggleExpandido: () => void;
  /**
   * Abrir a busca — e FECHAR o player, que é uma acção só (ver `App.tsx`).
   *
   * Opcional porque `useAmbient` a declara opcional: sem ela, a resposta que
   * o servidor não resolve degrada para uma frase em vez de abrir a busca.
   */
  onSearch?: (q?: string) => void;
}) {
  const t = useT();
  const { likedIds } = useSession();
  const {
    envelope, positionSeconds, durationSeconds, error, buffering, station, escolhas,
  } = useMusicPlayer();
  // LYRICS BY DEFAULT. This was `'none'`, so the karaoke strip — the thing
  // that most distinguishes this player — only ever appeared if the user found
  // the toggle. Coverage justifies the flip: measured across the corpus, real
  // songs hit LRCLIB reliably (8 of 8 sampled, including decorated titles like
  // "Coldplay - Fix You | Glastonbury 2024"), while the misses are radio
  // streams, study mixes and compilations — things with no lyrics because they
  // are not songs.
  const [panel, setPanel] = useState<PlayerPanel>(DEFAULT_PANEL);
  const [queueOpen, setQueueOpen] = useState(false);
  const addToPlaylist = useAddToPlaylist();
  // WHAT THIS WIDTH CAN SHOW — asked, not assumed. See `playerLayout.ts` for
  // the three bugs that came from this screen answering it for itself.
  const layout = usePlayerLayout();
  const viewport = useViewport();
  // A FORMA DA MOLDURA VEM DO QUE VAI SER MONTADO, não de um rótulo. As
  // tarjas pretas em "Evidências" eram um iframe 16:9 dentro de uma caixa
  // quadrada — ver `mountsVideoFrame`.
  const isVideo = Boolean(envelope && mountsVideoFrame(envelope));
  // DEITADO = telefone na horizontal. Continua a decidir o tratamento COMPACTO
  // (título numa linha, transporte encolhido), que é sobre a ALTURA faltar —
  // não sobre haver colunas. Um desktop tem colunas e não é compacto.
  const deitado = isLandscapePhone({
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  });
  // QUANTAS COLUNAS O PALCO COMPORTA — 1, 2 ou 3. Ver a medição em
  // `playerLayout.colunasDoPalco`: a tela do fundador tinha **63% de vazio**
  // lateral porque o layout do telefone era centrado nela.
  const colunas = colunasDoPalco({
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  });

  // OS TRÊS PAINÉIS, INDEPENDENTES — o pedido do fundador: *"ocultar letras e
  // playlist independente"*.
  //
  // ⚠️ LETRA E FILA VÊM DAS PREFERÊNCIAS (sobrevivem à sessão, como o volume);
  // EXPANDIDO NÃO. Abrir o app em tela expandida sem perceber porquê é pior
  // que repetir um clique, e a pesquisa não achou um único fornecedor que
  // documente o contrário (`decisoes-medidas §4.86`).
  //
  // ⚠️ E O `expandido` VEM DE FORA, por isso: `useShortcuts` declara *"ONE
  // LISTENER, NOT ONE PER SCREEN"*, então a tecla `f` é decidida em `App.tsx`,
  // ao lado do `Esc`. Um estado local aqui obrigaria a um segundo ouvinte de
  // teclado e a ordem entre as duas teclas passaria a ser uma corrida.
  const [mostrarLetra, setMostrarLetra] = useState(() => readPlayerPrefs().lyricsVisible);
  const [mostrarFila, setMostrarFila] = useState(() => readPlayerPrefs().queueVisible);

  const alternarLetra = () => {
    setMostrarLetra((v) => {
      writePlayerPrefs({ lyricsVisible: !v });
      return !v;
    });
  };
  const alternarFila = () => {
    setMostrarFila((v) => {
      writePlayerPrefs({ queueVisible: !v });
      return !v;
    });
  };

  // O VIDRO — os controles por cima do vídeo, e quando eles aparecem.
  //
  // ⚠️ O HOOK VIVE AQUI, E NÃO DENTRO DO `PlayerGlass`, porque quem acorda os
  // controles é o QUADRO INTEIRO (mover o rato em qualquer ponto do vídeo),
  // enquanto o vidro só ocupa a faixa de baixo. Um `onPointerMove` só no vidro
  // obrigaria a pessoa a adivinhar onde ele está para o fazer aparecer.
  // ⚠️ O DUPLO-CLIQUE COM RATO EXPANDE, e reusa o MESMO `onToggleExpandido`
  // do botão ⤢ e da tecla `f`. Três entradas, um caminho — se o expandir
  // mudar, muda para as três, que é a razão de isto ser uma prop e não lógica
  // própria aqui.
  const vidro = usePlayerGlass(onToggleExpandido);

  // A ALTURA REAL da caixa da letra, para escolher quantas linhas cabem.
  //
  // Medida em vez de calculada porque o que sobra depende do quadro, do título
  // e dos controles — três coisas que já mudam por conta própria.
  //
  // ANTES DE QUALQUER `return`: este componente sai cedo em dois casos
  // ("iniciando" e "fila vazia"), e um hook depois disso muda a ORDEM dos hooks
  // entre renders, que é o erro que o React não perdoa.
  const lyricBoxRef = useRef<HTMLDivElement | null>(null);
  const [alturaLetra, setAlturaLetra] = useState(120);
  useEffect(() => {
    const el = lyricBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const h = Math.round(e.contentRect.height);
      if (h > 0) setAlturaLetra(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [deitado]);

  // …BUT NOT ON A TRACK WITH NO WORDS. Defaulting a panel open that says "No
  // lyrics for this one" reads as broken, so the strip hides itself once the
  // lookup comes back empty. `null` = not known yet, and the strip stays up
  // during the lookup rather than flashing in after it.
  const [hasLyrics, setHasLyrics] = useState<boolean | null>(null);
  // A new track is a new question — otherwise the previous song's verdict
  // suppresses the strip for one that does have words.
  useEffect(() => setHasLyrics(null), [envelope?.id]);
  // Swipe DOWN collapses to the mini player — universal in every major music
  // app. Gated on the scroller being at the top, so swiping through a scrolled
  // queue scrolls it instead of closing the screen.
  // THE GATE READS WHATEVER IS ACTUALLY SCROLLED. The layout has two scrolling
  // columns (lyrics and queue), not one, so a single ref would gate on a panel
  // the user is not touching. `scrollTopOf` reports the largest scrollTop among
  // them: if ANY panel is scrolled, a downward swipe is a scroll, not a
  // dismiss.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = {
    get current() {
      const panels = stageRef.current?.querySelectorAll<HTMLElement>('[data-scroller]');
      if (!panels?.length) return null;
      return [...panels].reduce((a, b) => (a.scrollTop >= b.scrollTop ? a : b));
    },
    set current(_v: HTMLElement | null) {
      /* read-only view */
    },
  };
  const swipe = useSwipe({ onSwipeDown: onCollapse, scrollRef });

  // LOADING IS NOT EMPTY — see `nowPlayingState.ts` for why this is a separate,
  // tested decision rather than an inline `!envelope` check.
  const view = emptyPlayerView({
    hasEnvelope: !!envelope,
    buffering,
    stationSeed: station?.seed,
  });

  if (view.kind === 'starting') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <Loader2 size={28} className="animate-spin text-zinc-400" aria-hidden="true" />
        <p className="text-sm text-zinc-400" role="status" aria-live="polite">
          {view.stationName
            ? t('player.starting', { name: view.stationName })
            : t('common.loading')}
        </p>
      </div>
    );
  }

  if (view.kind === 'empty' || !envelope) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-zinc-500">
        {t('player.queueEmpty')}
      </div>
    );
  }

  // The phone lyric strip is opt-in via the same toggle that opens the lyric
  // panel on bigger screens: one control, one mental model. `LyricsPanel`
  // renders its own "no lyrics" line, so this never leaves a blank gap.
  const lyricStrip =
    mostrarLetra && !expandido && showsLyricStrip(layout, panel) && lyricsWorthShowing(hasLyrics);
  // ⚠️ A PREFERÊNCIA MANDA EM TODO TAMANHO. `showsLyricsColumn` responde "há
  // espaço para a coluna?"; `mostrarLetra` responde "a pessoa quer vê-la?".
  // Eram a mesma pergunta enquanto a coluna não era ocultável, e deixaram de
  // ser (`decisoes-medidas §4.86`).
  const lyricsColumn = mostrarLetra && !expandido && showsLyricsColumn(layout, panel);
  // EXACTLY ONE LYRICS SURFACE AT A TIME. Both used to mount: the column was
  // `display:none` on a phone rather than absent, so a plain-lyrics track
  // rendered the full sheet in the strip's slot AND kept an invisible second
  // copy fetching alongside it. That is the "complete lyrics filling the page,
  // one covering the other" report.
  // ONE LYRICS FETCH AT A TIME. `fetchLyrics` is a bare request with no
  // in-flight dedupe, so a second mounted panel is a second identical call. The
  // sheet covers the strip with a modal scrim anyway, so the strip stands down
  // while it is open rather than ticking and refetching behind it.
  // O QUE O BOTÃO DA LETRA ANUNCIA — a preferência em coluna, o `panel` no
  // telefone. Uma expressão nomeada porque é lida DUAS vezes (o atributo e a
  // cor do ícone), e foram duas fontes a divergir que produziram o defeito
  // acima.
  const estadoDaLetra = colunas > 1 ? mostrarLetra : panel === 'lyrics';

  // AS CLASSES DA MOLDURA, nomeadas porque agora são lidas em DOIS sítios: o
  // wrapper `relative` (que dá a caixa onde o vidro se encosta) e a própria
  // moldura. Duas cópias desta expressão divergiriam — é a classe de defeito
  // que `estadoDaLetra` já existe para evitar neste mesmo ficheiro.
  //
  // ⚠️ E O TETO DE ALTURA DEPENDE DO MODO, porque o palco muda de tamanho:
  //
  //     normal      85vh    a barra de cima ocupa 60px do palco
  //     expandido   94vh    ela flutua, e o palco passa a 627 de 667px
  //
  // MEDIDO, e a ordem importa: tirar a barra do fluxo SEM subir o teto dá
  // **ganho zero** — o palco cresce para 627 e o vídeo fica em 567, preso pelo
  // teto antigo. As duas metades juntas levam o vídeo de 1008x567 a 1115x627.
  //
  // Nenhum dos números é palpite: o 85 tem as cinco falhas medidas que o
  // produziram documentadas abaixo, e o 94 é 627/667.
  //
  // ⚠️ AS DUAS VARIANTES ESCRITAS POR EXTENSO, e não montadas por
  // interpolação: o Tailwind só vê strings LITERAIS no código, então
  // `max-w-[…${x}…]` nunca chega ao CSS. Verificado — o `94vh` não aparecia no
  // bundle até isto ser separado.
  const classesDaMoldura =
    deitado || colunas > 1
      ? expandido
        ? 'mx-auto h-auto w-full max-w-[min(100%,calc(94vh*16/9))] rounded-xl'
        : 'mx-auto h-auto w-full max-w-[min(100%,calc(85vh*16/9))] rounded-xl'
      : 'mx-auto h-auto w-full max-w-[min(100%,42rem,calc(45vh*16/9))] rounded-2xl';

  // ⚠️ O RAMO `'sheet'` SAIU JUNTO COM A FOLHA. `LyricsSheet` era código morto
  // — `setLyricsOpen(true)` não era chamado em lado nenhum, então
  // `lyricSurface === 'sheet'` nunca acontecia. Eu tinha-o RELATADO e deixado
  // ficar, com "não foi pedido" como razão; era a cheaper path com uma frase
  // atrás (`decisoes-medidas §4.88`).
  const lyricSurface = lyricsColumn ? 'column' : lyricStrip ? 'strip' : 'none';


  return (
    // NO `--music-bottom-clearance` HERE, deliberately. That variable reserves
    // room for the tab bar + mini-player, and this screen renders NEITHER — it
    // is the maximized player, and the bar it would clear is the minimized one.
    // Measured before this: `padding-bottom: 173px` of dead space under the
    // transport controls on a 749px-tall viewport, which is the founder's
    // "empty space in the bottom of the page". `pb-6` is real breathing room;
    // `env(safe-area-inset-bottom)` keeps the controls clear of a home
    // indicator on a phone.
    <div
      {...swipe}
      // `--safe-bottom`, NOT the raw `env()`. On Android Chromium fills
      // `env(safe-area-inset-*)` from a display cutout only, never from the
      // navigation bar, so this reserved nothing on a 3-button phone and the
      // transport controls sat under the system bar. The token takes the max
      // of `env()` and the real inset published by MainActivity.
      className="relative flex h-full flex-col px-6 pt-4 pb-[var(--safe-bottom-floored)]"
    >
      {/* ⚠️ EXPANDIDO, A BARRA FLUTUA SOBRE O VÍDEO — e as duas metades deste
          conserto são obrigatórias.

          O pedido: *"no player nao pode ocupar muito espaco principalemnte
          quando o video estiver extendido"*. A barra custa 44px + `mb-4` = 60px
          de palco.

          ⚠️ E TIRÁ-LA DO FLUXO SOZINHA NÃO DÁ NADA — medido: o palco cresce de
          567 para 627px e o vídeo **fica em 567**, porque passa a ser preso
          pelo outro limite (o teto `85vh` do quadro). Só com o teto a subir
          junto é que o vídeo vai a 1115x627 — **+11%**.

          ⚠️ SÓ FLUTUA QUANDO EXPANDIDO. Fora dele o palco divide a largura com
          as colunas de letra e fila, o vídeo é preso pela LARGURA, e devolver
          60px de altura não lhe dá um pixel. Flutuar ali seria pôr cromo por
          cima do vídeo em troca de nada.

          ⚠️ E A VISIBILIDADE É A MESMA DO VIDRO DE BAIXO (`vidro.visivel`), não
          um segundo relógio: uma barra que some em cima enquanto a outra fica
          em baixo seria pior que não sumir. */}
      <div
        className={
          expandido
            ? [
                'absolute inset-x-0 top-0 z-10 flex items-center justify-between',
                // O mesmo preto da moldura, com alfa — não é paleta nova.
                'bg-gradient-to-b from-black/85 via-black/45 to-transparent',
                'px-6 pb-10 pt-4',
                'transition-opacity duration-200',
                vidro.visivel ? 'opacity-100' : 'pointer-events-none opacity-0',
                'focus-within:pointer-events-auto focus-within:opacity-100',
              ].join(' ')
            : 'mb-4 flex items-center justify-between'
        }
      >
        <button
          type="button"
          onClick={onCollapse}
          {...hint(t('common.close'))}
          // ⚠️ `shrink-0`, e isto não é zelo — era o botão a ser ESMAGADO.
          // `h-11 w-11` declara 44x44, mas num item flex isso é só o tamanho
          // HIPOTÉTICO: se a linha não couber, o flex encolhe quem puder. Este
          // era o único que podia, por ser o único fora do grupo da direita.
          // MEDIDO num telefone de 356px: **22x44**, metade do alvo mínimo,
          // e o botão de FECHAR o player é dos mais usados que há.
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
        >
          <ChevronDown size={22} className="text-zinc-300" />
        </button>
        <div className="flex items-center gap-1">
          {/* ⚠️ AS DUAS FORMAS DE PEDIR, JUNTAS — e a ausência da busca aqui
              era um defeito, não uma decisão de foco.

              O comentário que estava neste sítio dizia *"Search is
              deliberately NOT here: this is a focused surface and one way to
              ask is enough"*. Mas o `App.tsx` escreve a regra contrária, e com
              uma medição atrás: *"Typing and speaking are the same intent —
              'find me something' — and they used to be 500px apart in
              different chrome, so the user had to classify their own intent
              before they could act. Adjacent, they read as one pair."*

              O player ficava com METADE do par que o cabeçalho existe para
              manter junto. Relatado pelo fundador: *"a busca por texto nao
              aparece no player"*.

              ⚠️ E HÁ UM SEGUNDO DEFEITO QUE A MESMA LINHA CONSERTA. Sem
              `onSearch`, `useAmbient` não tem para onde mandar uma resposta
              que o servidor não resolveu: o ramo das `candidates` (ver
              `useAmbient.ts`) exige-o, e sem ele a pergunta falada morre numa
              frase em vez de abrir a busca com a transcrição EDITÁVEL. */}
          <button
            type="button"
            onClick={() => onSearch?.()}
            {...hint(t('nav.search'))}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
          >
            <SearchIcon size={20} className="text-zinc-300" />
          </button>
          <AmbientMicButton onSearch={onSearch} />
          {/*
            THE HEART BELONGS HERE MOST OF ALL. The song playing is the one a
            listener most wants to keep, and until now there was no way to save
            it from this screen — you had to find the track again in a list.

            Combined with the same gap on Search, Home and Artist, the library
            was UNFILLABLE: the only heart in the app was in Library itself,
            where it could only REMOVE. The empty state said "Tap the heart on a
            song" about a control that existed nowhere.

            State and the write both come from the store (`toggleLike`), so this
            cannot repeat the bug in `TrackRow`'s docstring — a now-playing
            heart that kept its own state and lost it on unmount.
          */}
          {envelope && (
            <button
              type="button"
              onClick={() => void toggleLike(envelope)}
              {...hint(t(likedIds.has(envelope.id) ? 'library.unlike' : 'library.like'))}
              aria-pressed={likedIds.has(envelope.id)}
              className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing}`}
            >
              <Heart
                size={20}
                className={likedIds.has(envelope.id) ? accent.text : 'text-zinc-400'}
                fill={likedIds.has(envelope.id) ? 'currentColor' : 'none'}
              />
            </button>
          )}
          {/* ⚠️ AS OUTRAS AÇÕES DA FAIXA QUE TOCA, e elas faltavam inteiras.
              O fundador apontou: *"quando uma playlist está sendo reproduzida
              deveria ser possível isso tudo"* — enfileirar, tocar a seguir,
              adicionar a uma lista. Esta tela só tinha o coração, e as três
              exigiam reencontrar a faixa numa lista.

              ⚠️ UM BOTÃO, NÃO TRÊS, e a razão é medida — com o número
              CORRIGIDO por auditoria. Eu havia escrito "297px usados, sobram
              87", extrapolando de uma janela larga onde o botão de voz mostra
              o rótulo e ocupa 165px. Ele é `hidden sm:inline`: no telefone o
              rótulo some e o botão cai para 68px.

              A medição honesta, com os seis controles que a tela tem hoje
              (fechar, voz, coração, ⋮, letra, fila): **288px usados, 96 de
              sobra** num 384. Três alvos de 44 precisam de 132 — continuam não
              cabendo, mas por 36px, não por 45. A conclusão sobreviveu à
              correção do número que a sustentava.

              É também o que o YouTube Music faz desde 2026: o overflow abre
              com itens GRANDES e rotulados em vez de glifos de 16px. O
              `TrackMenu` já é exatamente isso — 48px por linha, com o nome da
              ação na língua do ouvinte — e já é portalado, então não é clipado
              pelo `backdrop-filter` desta tela. */}
          {envelope && (
            <button
              type="button"
              onClick={() => addToPlaylist.open(envelope)}
              aria-haspopup="dialog"
              {...hint(t('playlist.addTo'))}
              className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing}`}
            >
              <ListPlus size={20} className="text-zinc-400" />
            </button>
          )}
          {/* ⚠️ O BOTÃO DA LETRA APARECE EM TODO TAMANHO — incondicional, e a
              ausência de condição é o ponto.

              Havia aqui um `lyricsToggleIsLive(layout)` que devolvia `false`
              em `wide`, com uma premissa escrita: *"a letra aparece
              independentemente deste botão"*. Era verdade enquanto a coluna
              era decidida só pela largura, e morreu quando ela passou a ser
              OCULTÁVEL (`§4.86`) — esconder o botão numa tela larga deixava a
              pessoa sem forma nenhuma de tirar a letra da frente.

              ⚠️ E A FUNÇÃO FOI APAGADA, não deixada a devolver `true`. Eu
              tinha-a mantido com a justificação de que *"o seu nome é a
              pergunta certa"* — uma condição especulativa para um caso que não
              existe (`§4.88`). */}
          <button
              type="button"
              onClick={() => {
                // DUAS SUPERFÍCIES, UM CONTROLO. Em coluna, alterna a
                // preferência (que sobrevive à sessão); no telefone, o `panel`
                // continua a mandar na tira.
                if (colunas > 1) alternarLetra();
                else setPanel(panel === 'lyrics' ? 'none' : 'lyrics');
              }}
              // ⚠️ NOME FIXO, estado em `aria-pressed` — a regra do W3C ARIA
              // APG. Trocar para "Ocultar letra" faria o leitor de ecrã
              // anunciar o COMANDO em vez do ESTADO, e o utilizador perde a
              // referência de onde está.
              {...hint(t('player.lyrics'))}
              // ⚠️ O BOTÃO ANUNCIA A PREFERÊNCIA, NÃO O QUE ESTÁ NO VIDRO — e
              // a diferença foi medida no navegador: com o vídeo EXPANDIDO as
              // duas colunas somem, mas a fila dizia "premido" e a letra dizia
              // "não premido". Dois botões a descrever o mesmo facto de
              // maneiras opostas, porque liam fontes diferentes
              // (`lyricSurface` incluía `!expandido`; `mostrarFila` não).
              //
              // A PREFERÊNCIA É A RESPOSTA CERTA porque é o que ESTE botão
              // muda. Expandir é um modo à parte, com o seu próprio toggle a
              // anunciar o seu próprio estado — e quando se sai dele a letra
              // volta exatamente como o botão sempre disse que estava.
              aria-pressed={estadoDaLetra}
              className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing}`}
            >
              <Mic2
                size={20}
                className={estadoDaLetra ? accent.text : 'text-zinc-400'}
              />
          </button>
          <button
            type="button"
            onClick={() => {
              // ⚠️ A SUPERFÍCIE DEPENDE DO ESPAÇO, e abrir a folha por cima da
              // COLUNA de fila era o defeito: `setQueueOpen(true)` era
              // incondicional, então numa tela de três colunas o toque cobria
              // a lista que já estava visível ao lado.
              //
              // ⚠️ E A CONDIÇÃO É `colunas`, NUNCA UMA LARGURA SOLTA — um
              // telefone DEITADO tem 832px e caía em `medium`, o toque ia para
              // o ramo errado, nada abria e a letra sumia junto. `colunas`
              // decide por forma E espaço.
              if (superficieDaFila(colunas) === 'coluna') alternarFila();
              else setQueueOpen(true);
            }}
            {...hint(t('player.queue'))}
            aria-pressed={superficieDaFila(colunas) === 'coluna' ? mostrarFila : queueOpen}
            className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing}`}
          >
            {/* ⚠️ A COR SEGUE O MESMO ESTADO QUE O `aria-pressed`. Eram duas
                fontes — o ícone lia `queueOpen` enquanto o atributo passou a
                ler a coluna — e um ícone aceso ao lado de "não premido" diz a
                um leitor de ecrã o oposto do que está no vidro. */}
            <ListMusic
              size={20}
              className={
                (superficieDaFila(colunas) === 'coluna' ? mostrarFila : queueOpen)
                  ? accent.text
                  : 'text-zinc-400'
              }
            />
          </button>

          {/* EXPANDIR O VÍDEO — só onde há painéis para esconder.
              Num telefone em pé o vídeo já toma a largura toda e não há o que
              expandir; o botão ali seria o ícone que não faz nada. */}
          {colunas > 1 && (
            <button
              type="button"
              onClick={onToggleExpandido}
              // Nome fixo, como os outros: o estado vive no `aria-pressed`.
              {...hint(t('player.expand'))}
              aria-pressed={expandido}
              className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing}`}
            >
              {expandido ? (
                <Minimize2 size={20} className={accent.text} />
              ) : (
                <Maximize2 size={20} className="text-zinc-400" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* O PALCO.

          UMA COLUNA (telefone em pé): três linhas — vídeo, letra, controles.
          DUAS  (telefone deitado, tablet, laptop estreito): vídeo | letra.
          TRÊS  (desktop): vídeo | letra | fila.

          ┌──────────────┬────────┬────────┐
          │              │ letra  │ fila   │
          │    VÍDEO     │        │ ▶ 1    │
          │     70%      │        │   2    │
          ├──────────────┴────────┴────────┤
          │  ◀◀  ⏸  ▶▶      barra de tempo │
          └────────────────────────────────┘

          É a MESMA ÁRVORE nas três: só o `flex-col` vira `flex-row` e colunas
          aparecem. Nada é remontado, então o iframe não recarrega — o que
          importa muito depois de `decisoes-medidas §4.82`, onde um remonte
          custava a posição da faixa. */}
      {/* ⚠️ EXPANDIDO **NÃO** EMPILHA — e isto é uma decisão revertida por
          medição, não a primeira ideia.

          Empilhar parecia óbvio (é o que um modo de teatro faz) e foi
          construído e medido: palco em coluna, o vídeo a tomar a largura toda.
          O resultado contradiz a intuição, porque a tela do fundador é BAIXA:

            palco                553px de altura
            título + transporte  143px (medidos, não estimados)
            sobra para o vídeo   410px  ->  16:9 dá **729px de largura**

          E a LINHA, com os painéis escondidos, já dava **968px** — porque ali
          o vídeo recebe a altura inteira do palco. Empilhar deixava o vídeo
          MENOR do que escondê-lo pelos toggles, que é o oposto do pedido.

          Então o palco continua uma linha, e o defeito que a medição expôs —
          **484px de coluna quase vazia** ao lado do vídeo, com três botões a
          flutuar — resolve-se onde ele nasce: o segundo filho deixa de pedir
          `flex-1` quando não tem letra para mostrar. */}
      <div
        ref={stageRef}
        className={
          colunas > 1
            ? 'flex min-h-0 flex-1 flex-row gap-3'
            : 'flex min-h-0 flex-1 flex-col gap-3'
        }
      >
        {/* VÍDEO. Em paisagem toma a altura toda e a largura vem daí (16:9);
            em retrato toma a largura toda e a altura vem daí. `object-contain`
            para nunca cortar — era `aspect-square` + `object-cover`, que
            comia as laterais de todo widescreen. */}
        <div
          className={
            deitado
              // 56% DA LARGURA, e o número saiu de uma conta, não de gosto.
              //
              // O quadro estava a 260x260 numa tela de 832x384 — pequeno
              // demais, e o fundador viu. Mas "altura toda" também não serve:
              // um 16:9 com 352px de altura pede 626px de largura, e sobrariam
              // 162px para a letra, que é ilegível.
              //
              //   52% -> 433x244, coluna 355px
              //   56% -> 466x262, coluna 322px   <- este
              //   64% -> 532x299, coluna 256px   apertado
              //
              // Em 56% o quadro quase DOBRA e a letra ainda respira.
              // ⚠️ `flex-col justify-center`, NUNCA `items-center` — e a
              // diferença é entre o vídeo EXISTIR e não existir.
              //
              // Era `items-center`, e isso caía exactamente no ciclo que o
              // comentário do RETRATO (logo abaixo) descreve e resolve: o
              // quadro é `h-auto` com `aspect-ratio`, o filho é `h-full`, e
              // `align-items:center` faz o item encolher ao conteúdo em vez de
              // receber altura. Nenhum dos dois tem uma dimensão fixa, então
              // ambos resolvem a zero.
              //
              // MEDIDO ao vivo, nos três telefones deitados:
              //
              //   776x356   quadro   0x0   -> 408x229   (1.78)
              //   840x386   quadro  16x9   -> 444x249   (1.78)
              //   928x426   quadro  65x37  -> 493x277   (1.78)
              //
              // Num telefone deitado o vídeo era literalmente invisível, e
              // `Previous` ficava em x=-12 — meio botão fora do ecrã.
              //
              // ⚠️ E `items-stretch` NÃO SERVE, apesar de também dar tamanho:
              // medido, 405x256 = ratio **1.58**, porque estica a altura e o
              // 16:9 deixa de ser respeitado. `flex-col justify-center` centra
              // na vertical sem forçar altura, que é precisamente o que o
              // layout `wide` já faz (`flex-col justify-center`) — a resposta
              // da casa, não uma invenção nova.
              ? 'flex min-h-0 w-[56%] shrink-0 flex-col justify-center'
              : layout === 'narrow'
                // Em pé é a primeira das três linhas. `max-h-[45%]` é o teto:
                // sem ele o quadro tomava ~418px de 708 e sobravam 290 para
                // letra + título + controles — a letra ficava com 126px, 15%
                // da tela, enquanto o resto era vazio (medido).
                //
                // 45% deixa a letra com o dobro do que tinha e ainda mantém o
                // quadro como o elemento dominante, que é o certo num player.
                //
                // `h-[45%]`, NÃO `max-h-[45%]` — e a diferença é entre a tela
                // funcionar e sumir. Um MÁXIMO não dá altura nenhuma: o pai
                // esperava a altura do filho, o filho (`h-full`) esperava a do
                // pai, e ambos caíam a zero. MEDIDO ao vivo a 606px de tela:
                // pai 558x0, moldura 0x0 — o vídeo simplesmente não existia.
                //
                // Com altura própria o ciclo se rompe e a proporção volta:
                // 558x267 no pai, 474x267 na moldura, ratio 1.78. Provado na
                // página antes de escrever isto.
                //
                // TETO de altura, não altura fixa — e o filho é quem resolve
                // a forma. Ver o bloco em `VideoOrArtwork` abaixo: o pai só
                // precisa não impor altura, para que a proporção do filho
                // tenha um eixo livre.
                ? 'flex h-[45%] min-h-0 w-full shrink-0 flex-col justify-center'
                // 70% DA LARGURA PARA O PALCO, e o número vem do documento de
                // layouts canônicos do Google, que nomeia este caso por
                // extenso — *"an album of music supplemented with a
                // playlist"*: **"give 70% of the space to the main content,
                // 30% to the supporting content"**.
                //
                // Era `flex-[1.4]` contra `flex-1` dos painéis — e, com o teto
                // de 42rem abaixo, dava 554px de vídeo numa tela de 1512 e
                // **958px de vazio lateral**. Calculado nas larguras reais:
                //
                //   1512  palco 1058  -> vídeo 923 (a ALTURA limita acima)
                //   1280  palco  896  -> vídeo 896
                //   1024  palco  717  -> vídeo 717
                //
                // ⚠️ E A PROPORÇÃO É CONTRA A LETRA, NÃO CONTRA A TELA. A fila
                // tem largura FIXA (`w-[clamp(…)]`), então ela sai da conta
                // antes: o que o `flex` divide é o que sobra. Com `flex-[7]`
                // contra o `flex-1` da letra, medido a 1512px, as colunas
                // saíram **978 / 140 / 322** — a letra a 140px quebrava o
                // texto em duas palavras por linha.
                //
                // 7:3 é a razão do Google entre PALCO e APOIO; aqui o apoio já
                // inclui a fila, então o par que resta é vídeo:letra, e 2:1
                // deixa a letra com ~390px — largura de leitura de verdade.
                //
                // `min-w-0` porque sem ele um flex item não encolhe abaixo do
                // conteúdo e o iframe empurraria as colunas para fora.
                : 'flex min-h-0 min-w-0 flex-[2] flex-col justify-center'
          }
        >
          {/* O WRAPPER DA MOLDURA — existe só para o vidro ter onde se
              encostar (`absolute` precisa de um ancestral posicionado).

              ⚠️ ELE CARREGA AS MESMAS CLASSES E O MESMO `aspect-ratio` DA
              MOLDURA, de propósito: um wrapper que apenas enchesse a célula
              flex seria mais LARGO que o vídeo, e o vidro ficaria a flutuar
              sobre as tarjas pretas ao lado dele em vez de sobre o vídeo.
              Medindo o mesmo, os dois são a mesma caixa. */}
          <div
            className={`relative ${classesDaMoldura}`}
            style={{ aspectRatio: frameAspect(frameShapeFor(isVideo)) }}
            {...vidro.propsDoQuadro}
          >
          <VideoOrArtwork
            envelope={envelope}
            // A LARGURA CEDE, A ALTURA MANDA — e `w-full` fazia o contrário.
            //
            // MEDIDO no Chrome a 1065x667 (que o celular nunca mostrou, porque
            // lá as duas restrições por acaso concordavam): a moldura TEM
            // `aspect-ratio: 16/9`, mas `w-full` + `max-h-full` a punham em
            // 672x324 — proporção 2.08. Quando largura e altura são ambas
            // impostas, `aspect-ratio` não tem o que decidir e é ignorado, e o
            // YouTube desenhava as próprias tarjas dentro da nossa moldura.
            //
            // Provado na página ao vivo antes de escrever isto: trocar
            // `width:100%` por `width:auto; height:100%` levou a caixa de
            // 672x324 (2.08) para 576x324 (1.78). Com `h-full w-auto` a altura
            // é a restrição e a largura sai da proporção — e o `max-w-*`
            // continua sendo o teto quando é a LARGURA que aperta primeiro,
            // que é o caso do retrato num telefone estreito.
            // UMA DIMENSÃO DADA, A OUTRA DERIVADA — nunca as duas.
            //
            // O `aspectRatio` chega por `style` inline em `VideoOrArtwork` e só
            // age quando UM lado é livre. Impondo os dois, o navegador obedece
            // às medidas e ignora a proporção — e foi assim que a moldura saiu
            // errada nas DUAS pontas, ambas medidas no Chrome:
            //
            //   w-full + max-h-full   tela 1065px -> 672x324, ratio 2.08
            //   h-full + max-w-full   tela  360px -> 312x324, ratio 0.96
            //
            // O telefone não mostrava nenhuma das duas porque lá as restrições
            // por acaso concordavam.
            //
            // A ALTURA É QUEM MANDA, e a largura sai da proporção: numa linha
            // flex `items-center`, a altura disponível é o recurso escasso — é
            // ela que a letra e os controles disputam — enquanto sobra largura
            // em quase toda tela. `h-full` fixa o lado escasso, `w-auto` deixa
            // a proporção resolver o outro, e `max-w` corta quando é a LARGURA
            // que aperta primeiro (telefone estreito), aceitando ali uma
            // moldura mais baixa em vez de uma proporção errada.
            //
            // MEDIDO na página ao vivo: 672x324 (2.08) -> 576x324 (1.78).
            // A MOLDURA CABE NOS DOIS EIXOS, e o menor deles decide.
            //
            // Três tentativas erradas antes desta, todas medidas na página:
            //
            //   w-full + max-h-full    1065px -> 2.08  (largura mandava)
            //   h-full + max-w-full     360px -> 0.96  (altura mandava)
            //   h-full (pai sem altura) 606px -> 0x0   (os dois esperavam)
            //
            // O erro comum: impor UM eixo e torcer para o outro caber. Numa
            // tela estreita a largura é o gargalo; numa baixa, a altura. Só a
            // combinação `w-full` + `max-h-full` + `aspect-ratio` (inline, em
            // `VideoOrArtwork`) exprime "use a largura, mas nunca passe da
            // altura" — e `w-auto` some da conta porque com a proporção
            // presente a largura já sai da altura quando ESTA é o limite.
            //
            // `mx-auto` centra o que sobrar quando a altura corta a largura.
            // A ALTURA MANDA E A LARGURA SAI DA PROPORÇÃO — as duas metades
            // juntas, que é o que faltava em quatro tentativas anteriores.
            //
            // `aspect-ratio` (inline, em `VideoOrArtwork`) só age quando UM
            // eixo é livre. Medido na página, com o ratio preservado:
            //
            //   w-full + max-h-full            -> 558x267  r=2.09  ✗
            //   h-full + w-auto (pai sem alt.) -> 0x0              ✗
            //   pai h-[45%] + h-full w-auto    -> 474x267  r=1.78  ✓
            //
            // Só a combinação funciona: o pai precisa de altura PRÓPRIA para
            // o filho ter de onde derivar, e o filho precisa deixar a largura
            // LIVRE para a proporção resolvê-la. `max-w-full` corta quando a
            // tela é estreita demais — ali a moldura fica mais baixa que o
            // teto, e o `object-contain` do vídeo cuida do resto.
            // O EIXO QUE APERTA PRIMEIRO DECIDE, e `max-h` em unidades de
            // ALTURA é o que exprime isso sem impor os dois lados.
            //
            // `aspect-ratio` (inline, em `VideoOrArtwork`) só age com UM eixo
            // livre. Cinco combinações medidas na página, com o ratio
            // preservado — cada uma acerta onde o eixo que ela solta é o
            // gargalo, e erra no outro:
            //
            //                                320px    606px    1024px
            //   w-full + max-h-full          1.78 ✓   2.09 ✗   2.52 ✗
            //   h-full + w-auto (pai h-45%)  1.02 ✗   1.78 ✓   1.78 ✓
            //
            // Numa tela estreita a LARGURA é o gargalo; numa baixa e larga, a
            // ALTURA. `w-full` dá a base, o `aspect-ratio` deriva a altura, e
            // `max-h-full` corta quando essa altura não cabe — aí a largura
            // recua junto, porque a proporção continua sendo a única regra de
            // forma. É a combinação que acerta os dois extremos.
            // O EIXO QUE APERTA PRIMEIRO DECIDE — e o `min()` é quem escolhe.
            //
            // `aspect-ratio` (inline, em `VideoOrArtwork`) só age com UM eixo
            // livre, então impor largura E altura mata a proporção. As duas
            // formas simples são complementares e nenhuma serve sozinha —
            // medidas na página, com o ratio preservado:
            //
            //                             320px    606px    1024px
            //   w-full + h-auto           1.78 ✓   2.09 ✗   2.52 ✗
            //   h-full + w-auto           1.02 ✗   1.78 ✓   1.78 ✓
            //
            // Numa tela estreita a LARGURA é o gargalo; numa baixa e larga, a
            // ALTURA. A regra que cobre as duas é dar a largura como base e
            // limitá-la também em unidades de ALTURA: `min(100%, 42rem,
            // 45vh*16/9)` — a moldura nunca passa da largura disponível nem da
            // largura que a altura permite, e a proporção decide o resto.
            //
            // `45vh` espelha o teto `max-h-[45%]` do pai em pé; deitado a
            // coluna toma a altura toda, então o teto é `100vh`.
            // ⚠️ E O TETO DE 42rem SÓ VALE EM UMA COLUNA.
            //
            // 42rem são 672px, e era ELE que produzia os 554px de vídeo numa
            // tela de 1512 — a proporção `flex` sozinha daria mais, mas o teto
            // apertava primeiro. Numa coluna de verdade o limite tem de ser a
            // COLUNA (`100%`) e a ALTURA disponível (`100vh*16/9`), não um
            // número herdado do layout de telefone.
            //
            // O `45vh` também é do retrato: lá o pai tem `max-h-[45%]` e os
            // dois espelham-se. Numa coluna o pai toma a altura toda.
            //
            // ⚠️ E O TERMO DE ALTURA É `85vh`, NÃO `100vh` — o palco não é a
            // janela. Medido a 1512x653: o palco tem **553px**, porque o
            // cabeçalho e o `padding` ficam de fora; 553/653 ≈ 85%.
            //
            // Com `100vh` o cálculo autorizava uma moldura mais alta do que a
            // caixa, e no modo EXPANDIDO — onde o vídeo finalmente fica largo o
            // bastante para chegar lá — ela saía **1127x634** a transbordar
            // pelo fundo da janela. Antes de expandir existir, o vídeo nunca
            // era largo o suficiente para o teto errado aparecer.
            //
            // ⚠️ E NÃO SERVE `max-h-full` NO LUGAR: ele corta a ALTURA sem
            // encolher a largura, e a moldura sai achatada (medido: ratio
            // 2.05). O travão tem de estar na LARGURA, em unidades de altura —
            // que é a regra que a tabela acima já estabelece.
            // ⚠️ E EXPANDIDO TEM O SEU PRÓPRIO TETO, pelo mesmo princípio: o
            // limite de altura TEM de espelhar o do pai, ou a moldura ignora-o.
            //
            // MEDIDO, e foi o terceiro defeito desta tela: com o palco já
            // empilhado e o pai já em `h-[72%]` (398px lidos), a moldura ainda
            // saiu **1161x653 em `y: -51`** — mais alta que a janela, por cima
            // do cabeçalho e do transporte. A causa está escrita acima e eu
            // própria a reli tarde demais: a moldura dimensiona-se pela
            // LARGURA (`w-full` + `h-auto`), e o único travão de altura é este
            // `max-w` em unidades de altura. Com `100vh` ele autorizava uma
            // moldura da altura da janela inteira dentro de um pai de 72%.
            //
            // ⚠️ AQUI A ALTURA MANDA E A LARGURA SEGUE — `h-full w-auto`, a
            // OUTRA linha da tabela que este mesmo comentário já traz acima.
            //
            // Nos outros modos a largura é o gargalo (a coluna é estreita), por
            // isso eles usam `w-full h-auto` com a largura travada em unidades
            // de altura. Expandido é o contrário: a coluna tem a largura toda e
            // o que falta é ALTURA — um 16:9 de 1464px pede 823px e o palco só
            // tem 553. Então dar a altura como base e deixar a proporção
            // resolver a largura é a mesma regra, aplicada pelo eixo que
            // realmente limita.
            //
            // ⚠️ MEDIDO, as duas tentativas erradas pelo caminho: com
            // `w-full` sem travão de altura a moldura saiu **1464x271, ratio
            // 5.41** — achatada; e com o travão em `vh` (a unidade da JANELA)
            // saiu 470px dentro de uma coluna de 398, a invadir o cabeçalho
            // pelo topo, porque o palco mede 553 de 653 e não é a janela.
            // ⚠️ A MOLDURA PREENCHE O WRAPPER, e é ele que tem a forma. As
            // classes de tamanho saíram daqui para `classesDaMoldura` e são
            // aplicadas no wrapper — se voltarem para cá, a caixa fica medida
            // duas vezes e o `aspect-ratio` deixa de ter um eixo livre, que é
            // exactamente a armadilha que o comentário acima documenta.
            className="h-full w-full object-contain"
            frameAspect={frameAspect(frameShapeFor(isVideo))}
          />

          {/* OS CONTROLES, POR CIMA DO VÍDEO — o pedido do fundador.

              ⚠️ IRMÃO DA MOLDURA, DENTRO DESTE WRAPPER `relative`, e nunca
              dentro de `VideoOrArtwork`: o slot dela é `aria-hidden="true"`,
              é `overflow-hidden`, recebe um `appendChild` IMPERATIVO do
              adaptador, e no ramo sem vídeo é substituído por `<Artwork>`
              inteiro. Um filho ali desapareceria — ou pior, disputaria o nó
              com o mount do iframe.

              ⚠️ E O WRAPPER NÃO REPARENTA NADA. O slot continua a ser o mesmo
              elemento, com o mesmo pai imediato: o que mudou foi um ancestral
              ACIMA dele. Mover o iframe recarrega-o e a música volta a zero
              (`§4.82`), então isto é verificado no navegador, não deduzido. */}
          <PlayerGlass
            position={positionSeconds}
            duration={durationSeconds}
            compacto={deitado}
            visivel={vidro.visivel}
            vidroRef={vidro.vidroRef}
          />
          </div>

          {/* O TÍTULO, O "ESCOLHA UMA" E O ERRO — DEBAIXO DO QUADRO.

              ⚠️ ISTO É CONTEÚDO, NÃO CROMO DE PLAYER, e é a divisão que o
              YouTube faz: os controles vão sobre os píxeis do vídeo, o título
              fica por baixo — onde se lê e se seleciona, sem tapar imagem.

              ⚠️ E VEIO DA COLUNA LATERAL INTEIRO, incluindo o `escolhas`
              (a ÚNICA superfície de uma resposta `abstained` do servidor) e o
              banner de erro com o seu fallback de chave. Perder qualquer um
              deles era a regressão que o fundador pediu para evitar. */}
          <div className={deitado ? 'shrink-0' : 'shrink-0 space-y-2'}>
            {/* DEITADO O TÍTULO ENCOLHE PARA UMA LINHA, e o artista sai: são
                384px de altura no total, e cada pixel gasto aqui é uma linha
                de letra a menos. Em pé há espaço para os dois. */}
            <div className="text-center">
              {/* ⚠️ O NOME DA MÚSICA NÃO PODE PARECER MAIS UMA LINHA DA LETRA.
                  RELATO: "o titulo da musica... now playing Tá Rocheda is
                  getting confused with the lyrics".

                  A causa era a rampa de cinza. Título, artista e letra viviam
                  todos nela, a um passo de distância um do outro:

                      título   text-zinc-100
                      artista  text-zinc-400
                      letra    text-zinc-500   (vizinhas)
                      letra    text-amber-300  (linha atual)

                  Com o âmbar dominando a coluna, o título em branco lia como
                  só mais um verso apagado — nada o marcava como um NOME.

                  ⚠️ E A COR NÃO É INVENTADA AQUI: `QueuePanel` já pinta o nome
                  da música com `accent.text` e o artista com zinc. O player é
                  que destoava. Usar o mesmo token faz o app inteiro nomear uma
                  música do mesmo jeito, em vez de criar uma quinta paleta.

                  Índigo também é a escolha certa CONTRA o âmbar: são opostos
                  no círculo, então o título nunca disputa o olho com a linha
                  que está sendo cantada — que é o centro de gravidade por
                  decisão deliberada (ver `LyricsPanel`). */}
              <h1
                className={
                  deitado
                    ? `truncate text-xs font-semibold ${accent.text}`
                    : `truncate text-base font-semibold ${accent.text}`
                }
              >
                {envelope.title}
                {deitado && envelope.subtitle ? ` · ${envelope.subtitle}` : ''}
              </h1>
              {!deitado && (
                <p className="truncate text-sm text-zinc-400">{envelope.subtitle}</p>
              )}
            </div>

            {/* ⚠️ UMA ABSTENÇÃO NÃO É UM ERRO, e mostrá-la como um era o defeito.
                O servidor responde `abstained` quando NÃO tem certeza — e manda
                até três músicas de verdade junto. Isto as põe na tela em vez de
                "Couldn't start that station" por cima delas.

                Neutro, não vermelho: nada falhou, só falta alguém escolher. */}
            {!!escolhas.length && (
              <div className="space-y-1">
                <p className="px-1 text-center text-xs text-zinc-400">
                  {t('station.pickOne')}
                </p>
                {escolhas.map((op, i) => (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() =>
                      void player.playEnvelope(
                        op,
                        // O ouvinte escolheu a dedo: a lista é dele, e as outras
                        // opções tocam em seguida. `user-list` é exatamente esse
                        // caso em `QueueSource`.
                        { kind: 'user-list', queue: escolhas, startIndex: i },
                        { country: null, lang: null },
                      )
                    }
                    className={`flex w-full items-center gap-2 rounded-lg ${surface.raised} px-3 py-2 text-left ${focusRing}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-zinc-100">
                        {op.title}
                      </span>
                      {op.subtitle && (
                        <span className="block truncate text-xs text-zinc-400">
                          {op.subtitle}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {error && (
              <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-center text-xs text-rose-300">
                {/* O player roda fora do React e não chama `t()`, então carrega
                    uma chave mais um texto em inglês. `t()` devolve a CHAVE
                    quando o idioma não a tem — daí o fallback. */}
                {t(error.messageKey) === error.messageKey
                  ? error.message
                  : t(error.messageKey)}
              </p>
            )}
          </div>
        </div>

        {/* A LETRA, E O QUE SOBROU DA COLUNA.

            ⚠️ A BARRA E OS BOTÕES JÁ NÃO ESTÃO AQUI — foram para dentro do
            vídeo (`PlayerGlass`). Era isso que o fundador via como *"os
            controles ao lado ocupando espaco importante do video"*.

            O QUE ISTO MUDA NA LARGURA: antes, sem letra, a coluna ainda tinha
            de caber uma barra de tempo e cinco botões, e a conta era `w-80`
            (320px, medidos). Agora sobra um TÍTULO — e um título não precisa
            de uma coluna ao lado do vídeo, precisa de uma linha debaixo dele.

            ⚠️ AS MEDIÇÕES QUE ESTA DECISÃO SUBSTITUI, para ninguém as repetir:
            `flex-1` solto devolvia **484px ao vazio** no modo expandido;
            `w-full shrink-0` numa LINHA tomava o palco inteiro (1464px) e
            esmagava o vídeo **a zero**; e `w-80` sem `colunas === 1`
            desalinhava o transporte no telemóvel. Nenhuma delas se aplica
            agora, porque o conteúdo que as motivava saiu daqui.

            Sem letra a coluna não existe: `hidden` tira-a do fluxo, e o vídeo
            fica com o palco todo. */}
        <div
          className={
            lyricSurface !== 'none'
              ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-2'
              : 'hidden'
          }
        >
          {lyricSurface !== 'none' && (
            <div
              ref={lyricBoxRef}
              data-scroller=""
              className="flex min-h-0 flex-1 items-center justify-center overflow-hidden"
            >
              <LyricsPanel
                envelope={envelope}
                positionSeconds={positionSeconds}
                // A JANELA VEM DA ALTURA REAL desta caixa, não de um número
                // fixo. Era 3 linhas sempre, e sobravam 400px em branco no
                // retrato — medido.
                // A JANELA VALE EM TODA TELA, e não só no telefone.
                //
                // `lyricLineWindow` devolvia `null` de `md` para cima, e `null`
                // quer dizer "renderize a folha inteira". MEDIDO no Chrome a
                // 1065x667: 40 linhas num container de 1424px dentro de um pai
                // de 67px com `overflow:hidden` — a primeira linha caía em
                // y=-251, fora da tela, e as do meio passavam POR BAIXO do
                // vídeo. Não havia scroll: a folha simplesmente vazava.
                //
                // O celular nunca mostrou isso porque lá a janela era 3.
                // `lyricLinesForHeight` já resolve os dois casos — pergunta
                // quanto espaço existe e cabe nele, em qualquer tamanho de
                // tela — então a bifurcação por breakpoint não tem mais
                // função, e era ela que produzia o `null`.
                lineWindow={lyricLinesForHeight(alturaLetra)}
                onAvailability={setHasLyrics}
              />
            </div>
          )}

          {/* A FILA NÃO ENTRA AQUI — ela EMPILHADA sobre a letra foi o defeito
              que o fundador viu: o card de "Too Many Hands" cobria a letra.
              Com três colunas ela tem a sua PRÓPRIA, ao lado, que é outra
              coisa: ninguém cobre ninguém. Ver abaixo, fora desta div. */}

        </div>

        {/* A FILA, A TERCEIRA COLUNA — e só quando há largura para ela.

            ⚠️ É O MESMO `QueuePanel` DA FOLHA, não uma segunda lista. Ele já
            era um componente solto que `QueueSheet` apenas embrulhava, então
            curtir, enfileirar, tocar-a-seguir e reordenar vêm junto, e uma
            correção num lugar vale nos dois.

            MEDIDO: a tela do fundador comporta 9 faixas visíveis aqui, onde
            hoje mostra zero — era preciso abrir a folha para saber o que vinha
            a seguir (`decisoes-medidas §4.83`). */}
        {colunas === 3 && mostrarFila && !expandido && (
          <div
            data-scroller=""
            // ⚠️ A LARGURA SAIU DA LINHA, não de um palpite. `QueuePanel` foi
            // desenhado para a FOLHA, de largura cheia, e cada linha carrega
            // capa (48px), duração, ♥, ⋮ e ✕ além do título. MEDIDO a 322px:
            // o botão do título ficava com **151px** e "Simple Minds - Don't
            // You" truncava em "Simple Min…".
            //
            // 380px dá ~210px ao título, que mostra o nome da maioria das
            // faixas. O `clamp` mantém a coluna proporcional em telas maiores
            // sem a deixar dominar.
            className="flex min-h-0 w-[clamp(300px,26%,400px)] shrink-0 flex-col overflow-y-auto"
          >
            <QueuePanel compacto />
          </div>
        )}
      </div>

      {queueOpen && <QueueSheet onClose={() => setQueueOpen(false)} />}
      {/* ⚠️ O ⋮ SAIU, E ISTO É O CONSERTO. Apontado pelo fundador: *"no player o
          dots só tem uma opcao, entao nao precisa de dots"*. Tinha razão — o ⋮
          abria uma folha de ecrã inteiro para UMA linha, dois toques onde
          chegava um.

          ⚠️ E PORQUE É QUE SÓ SOBRAVA UMA. "Tocar a seguir" e "Adicionar à
          fila" foram removidas daqui por medição: com 50 faixas na fila,
          aplicá-las à música que JÁ está a tocar punha-a em `queueIndex + 1` —
          a fila passava a 51 e a mesma faixa aparecia duas vezes seguidas. E a
          duplicata não se desfazia, porque `removeFromQueue` filtra por id e
          tirava TAMBÉM a que estava a tocar.

          Restou `playlist.addTo` — guardar numa lista é sobre a MÚSICA, não
          sobre a ordem da fila. Um menu de um item é um botão, então agora é
          um botão, com o ícone que a folha já usava para essa acção. */}
      {/* A folha do seletor de listas — sem ela `onAddToPlaylist` abre o nada. */}
      {addToPlaylist.sheet}
    </div>
  );
}
