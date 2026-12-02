'use client';

/**
 * Os controles, por cima do vídeo — como no YouTube.
 *
 * O pedido do fundador: *"os controles tem que sair de onde está o lyrics e
 * sozinho do ladoo e ir pra dentro do video, entenda o design do youtube para
 * os controles para colocar lá com uma experiencia similar"*, e **"precisa
 * funcionar em qualquer device, como o youtube"**.
 *
 * ⚠️ POR QUE ISTO É SEGURO POR CIMA DO IFRAME — medido, não deduzido:
 *
 *     playerVars    controls: 0          o YouTube já NÃO desenha controles
 *     mount         pointer-events: none; z-index: 0
 *     iframe        pointer-events: none
 *
 * Ou seja, a área do vídeo hoje **não aceita um único clique** e não há
 * controlo nenhum do YouTube para colidir. Isto aqui é puramente aditivo.
 * Provado com uma sonda no navegador: um irmão do mount recebe o clique
 * (`elementFromPoint` devolve-o, o `.click()` chega).
 *
 * ⚠️ ZERO ÍCONES DESENHADOS AQUI. `transportEverywhere.test.ts` proíbe um
 * segundo conjunto de `SkipBack`/`Play`, e com razão: dois conjuntos divergem.
 * Este ficheiro só compõe `Scrubber` + `TransportControls`.
 *
 * A decisão de QUANDO aparecer vive em `glassVisibility.ts`, pura e testada
 * sem DOM — é a decisão que, errada, esconde o botão de play de alguém.
 */

import { useEffect, useRef, useState, type MutableRefObject } from 'react';

import {
  getInputMode,
  onInputModeChange,
  type InputMode,
} from '../lib/nav/inputMode';
import * as player from '../player/musicPlayerSingleton';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { Scrubber } from './Scrubber';
import { TransportControls } from './TransportControls';
import { ESCONDER_APOS_MS, vidroVisivel } from './glassVisibility';
import { accaoDoCliqueNoVideo } from './cliqueNoVideo';

export interface PlayerGlassProps {
  position: number;
  duration: number;
  /**
   * Telefone DEITADO — a altura é o recurso escasso.
   *
   * ⚠️ É A ÚNICA COISA QUE PODE PEDIR `size="compact"`, e a distinção não é
   * cosmética: `compact` ESCONDE o shuffle e o repeat. Num desktop isso seria
   * perder duas funcionalidades de verdade (ver a lista do plano).
   */
  compacto?: boolean;
}

/**
 * Quem conta o tempo. Separado do componente para o `NowPlayingScreen` poder
 * acordar o vidro a partir do quadro inteiro (o `pointermove` é dele, não
 * nosso — o vidro só ocupa a base).
 */
export interface ControloDoVidro {
  visivel: boolean;
  /** Vai no container do vidro — é por ele que o foco de teclado é detetado. */
  vidroRef: MutableRefObject<HTMLDivElement | null>;
  /** Houve sinal de vida: mostra e re-arma o relógio. */
  acordar: () => void;
  /** Um toque no vídeo: alterna, e lembra-se de que foi deliberado. */
  alternar: () => void;
  /** Props para o elemento do quadro. */
  propsDoQuadro: {
    onPointerMove: () => void;
    onClick: (e: { target: unknown; currentTarget: unknown; detail: number }) => void;
    onDoubleClick: (e: { target: unknown; currentTarget: unknown }) => void;
  };
}

/**
 * @param aoExpandir  o duplo-clique com rato expande o vídeo. Opcional: quem
 *   não tem nada para expandir (a mini-barra) não passa nada, e o duplo-clique
 *   ali não faz coisa nenhuma em vez de rebentar.
 */
/**
 * O clique caiu no VÍDEO, ou num controlo por cima dele?
 *
 * ⚠️ ERA `e.target === e.currentTarget`, E ISSO REJEITAVA O VÍDEO INTEIRO.
 * MEDIDO no navegador: um clique no meio do vídeo tem por alvo o `<div>` do
 * `VideoOrArtwork`, que é FILHO do quadro — nunca o próprio quadro. A guarda
 * dizia "isto não é a moldura" e não acontecia nada, exactamente o defeito
 * que o clique vinha consertar.
 *
 * A guarda existia por uma razão real e que se mantém (um toque num BOTÃO da
 * barra borbulha até aqui, e sem ela cada acção da barra pausaria a música —
 * defeito pago no `hearqa-tv`). O que estava errado era a pergunta: não é
 * *"foi exactamente neste elemento?"*, é **"foi num controlo?"**.
 */
function eSuperficieDoVideo(e: { target: unknown }): boolean {
  const el = e.target;
  if (!(el instanceof Element)) return false;
  // Qualquer coisa accionável — botão, ligação, campo, ou um `role` que os
  // imite — é um controlo, e o clique pertence-lhe.
  return !el.closest(
    'button,a,input,select,textarea,summary,[role="button"],[role="slider"],'
      + '[role="checkbox"],[role="switch"],[role="menuitem"],[role="tab"]',
  );
}

export function usePlayerGlass(aoExpandir?: () => void): ControloDoVidro {
  const { playing, buffering, envelope } = useMusicPlayer();
  const [modo, setModo] = useState<InputMode>(() => getInputMode());
  const [ultimoSinalEm, setUltimoSinalEm] = useState<number | null>(() => Date.now());
  const [dispensado, setDispensado] = useState(false);
  const [temFoco, setTemFoco] = useState(false);
  // Força um re-render quando o relógio expira. O estado real do tempo está em
  // `ultimoSinalEm`; isto só faz o React voltar a perguntar.
  const [, setTique] = useState(0);

  useEffect(() => onInputModeChange(setModo), []);

  // O RELÓGIO. Re-arma a cada sinal, e ao expirar só pede um render — quem
  // decide continua a ser `vidroVisivel`.
  useEffect(() => {
    if (ultimoSinalEm === null) return;
    const id = setTimeout(() => setTique((n) => n + 1), ESCONDER_APOS_MS);
    return () => clearTimeout(id);
  }, [ultimoSinalEm]);

  // O FOCO DE TECLADO É LIDO DO DOCUMENTO, não de `onFocus`/`onBlur` no vidro.
  //
  // ⚠️ Com `opacity-0` + `pointer-events-none` o elemento continua focável, e
  // é isso que faz o Tab revelá-lo. Mas um `onBlur` no container dispararia ao
  // mover o foco ENTRE dois botões da própria barra, escondendo-a a meio de
  // uma travessia com as setas.
  const vidroRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const ver = () => {
      const el = vidroRef.current;
      const dentro = Boolean(el && el.contains(document.activeElement));
      // ⚠️ SÓ FOCO DE TECLADO PRENDE OS CONTROLES, e esta linha é o conserto
      // de um defeito relatado: *"cliquei em play tirei o mouse de cima do
      // video, esperei 3s e nao sumiu"*.
      //
      // A CAUSA: clicar num botão deixa-o com `document.activeElement`, então
      // a guarda do foco — que existe para o Tab não perder o controlo
      // focado — disparava num clique de RATO e mantinha a barra para sempre.
      //
      // `:focus-visible` é exactamente a distinção que falta: o navegador
      // marca-o quando o foco veio do TECLADO e não quando veio de um clique.
      // É a mesma primitiva que `tokens.ts` já usa para os anéis de foco.
      const porTeclado =
        dentro && Boolean(document.activeElement?.matches(':focus-visible'));
      setTemFoco(porTeclado);
    };
    document.addEventListener('focusin', ver);
    document.addEventListener('focusout', ver);
    ver();
    return () => {
      document.removeEventListener('focusin', ver);
      document.removeEventListener('focusout', ver);
    };
  }, []);

  const visivel = vidroVisivel({
    modo,
    tocando: playing,
    carregando: buffering,
    temFaixa: Boolean(envelope),
    temFoco,
    ultimoSinalEm,
    agora: Date.now(),
    dispensado,
  });

  const acordar = () => {
    setDispensado(false);
    setUltimoSinalEm(Date.now());
  };

  const alternar = () => {
    if (visivel) {
      setDispensado(true);
      setUltimoSinalEm(null);
    } else {
      acordar();
    }
  };

  return {
    visivel,
    vidroRef,
    acordar,
    alternar,
    propsDoQuadro: {
      onPointerMove: acordar,
      // ⚠️ `e.target !== e.currentTarget` É O QUE TORNA ISTO SEGURO, e a lição
      // é do `hearqa-tv`, que a pagou com um defeito: um toque num BOTÃO da
      // barra borbulha até aqui, e sem esta guarda **cada acção da barra
      // fecharia a barra que a mostrou**.
      // ⚠️ O CLIQUE DEIXOU DE SIGNIFICAR SEMPRE A MESMA COISA, e quem decide é
      // `accaoDoCliqueNoVideo` — ver lá a tabela e o porquê de ela depender do
      // dispositivo. Aqui só se executa.
      //
      // `e.detail` é a contagem de cliques que o browser já faz (1, 2, 3…), o
      // que evita um temporizador próprio para distinguir duplo de simples.
      onClick: (e: { target: unknown; currentTarget: unknown; detail: number }) => {
        const accao = accaoDoCliqueNoVideo(e.detail, modo, eSuperficieDoVideo(e));
        if (accao === 'controlos') alternar();
        else if (accao === 'pausar') player.toggle();
      },
      // ⚠️ `expandir` VEM DO `dblclick` E NÃO DO `click` com `detail===2`, e a
      // razão é uma corrida: com rato, `detail===1` já pausou quando o segundo
      // clique chega. Expandir no `dblclick` deixa o par pausa→despausa
      // acontecer e ainda expande — que é exactamente o que o YouTube faz.
      onDoubleClick: (e: { target: unknown; currentTarget: unknown }) => {
        if (!eSuperficieDoVideo(e)) return;
        if (accaoDoCliqueNoVideo(2, modo, true) === 'expandir') aoExpandir?.();
      },
    },
  };
}

export function PlayerGlass({
  position,
  duration,
  compacto = false,
  visivel,
  vidroRef,
}: PlayerGlassProps & Pick<ControloDoVidro, 'visivel' | 'vidroRef'>) {
  return (
    <div
      ref={vidroRef}
      // ⚠️ ESCONDER É `opacity`, NUNCA `hidden` — e a razão é de
      // acessibilidade, não de estética:
      //
      //   `hidden`/`display:none`  tira do tab order -> o teclado NUNCA mais
      //                            os traz de volta. Deadlock.
      //   desmontar                pior: `TransportControls` usa
      //                            `useRovingRow`, e remontar reseta o índice
      //                            do roving a cada aparição.
      //   `opacity-0`              continua focável e no tree de
      //                            acessibilidade, e o `focus-within` faz o
      //                            Tab revelá-lo.
      //
      // O `pointer-events-none` quando invisível é obrigatório: um elemento a
      // `opacity:0` continua CLICÁVEL, e uma barra de tempo invisível por cima
      // do vídeo comeria os cliques.
      //
      // `focus-within:opacity-100` e `focus-within:pointer-events-auto` são o
      // caminho do teclado, e funcionam sem uma linha de JS.
      className={[
        'absolute inset-x-0 bottom-0 z-10 flex flex-col gap-1',
        // O degradê. ⚠️ NÃO É UMA PALETA NOVA: é o mesmo preto que a moldura
        // já tem (`bg-black` no slot de `VideoOrArtwork`), com alfa.
        'bg-gradient-to-t from-black/85 via-black/45 to-transparent',
        // `pt-4` saiu de uma MEDIÇÃO, não de gosto. Num quadro de 312px
        // (telemóvel), variando só este valor: pt-10 -> 32% do quadro,
        // pt-6 -> 27%, **pt-4 -> 24%**.
        //
        // ⚠️ E A MEDIÇÃO DE 24% ERA DE UM ESBOÇO, não dos componentes reais —
        // corrigido depois de montar: a barra de tempo traz os dois rótulos
        // (44px) e o `TransportControls` a `size="full"` mede 52px, não 44.
        // Com o padding e o `gap`, o vidro dá **124px**, que num quadro de
        // 397px (desktop) é **31%**. Fica assim de propósito: encolher
        // significaria tirar os rótulos de tempo ou os botões de 52px, e as
        // duas coisas são informação ou alvo de toque. E 31% é o pior caso —
        // os controles somem sozinhos.
        'px-3 pb-2 pt-4',
        // Só `opacity` anima — a regra que `motion.test.ts` já prende, e que
        // `global.css` já cobre em `prefers-reduced-motion`.
        'transition-opacity duration-200',
        visivel ? 'opacity-100' : 'pointer-events-none opacity-0',
        'focus-within:pointer-events-auto focus-within:opacity-100',
      ].join(' ')}
    >
      {/* ⚠️ SEM `compact` NO SCRUBBER, nos dois modos. `compact` apaga os DOIS
          rótulos de tempo, e hoje eles existem em todos os layouts do player —
          apagá-los seria remover informação, que é exatamente o que o fundador
          pediu para não acontecer. Se a linha deitada apertar, encolhe-se o
          `padding`, não a informação. */}
      <Scrubber position={position} duration={duration} onSeek={player.seek} />
      {/* ⚠️ `compact` SÓ NO TELEFONE DEITADO. Em qualquer outro sítio
          `size="compact"` esconderia o SHUFFLE e o REPEAT — duas
          funcionalidades de verdade, não decoração. */}
      <TransportControls size={compacto ? 'compact' : 'full'} />
    </div>
  );
}
