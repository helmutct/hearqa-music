import { ListMusic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSwipe } from '../lib/nav/useSwipe';
import { useT } from '../lib/useT';
import * as player from '../player/musicPlayerSingleton';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { Artwork } from './Artwork';
import { Scrubber } from './Scrubber';
import { QueueSheet } from './QueueSheet';
import { TransportControls } from './TransportControls';
import { border, focusRing, surface } from './tokens';

interface Props {
  onExpand: () => void;
}

/** The persistent mini-player. Hidden entirely when nothing is loaded. */
export function NowPlayingBar({ onExpand }: Props) {
  // Swipe UP expands to the full-screen player — the mirror of swipe-down to
  // collapse, and the other half of the gesture pair every music app ships.
  // The whole bar stays tappable too: a gesture is never the only route.
  const swipe = useSwipe({ onSwipeUp: onExpand });
  const t = useT();
  const [queueOpen, setQueueOpen] = useState(false);
  const { envelope, positionSeconds, durationSeconds, error } = useMusicPlayer();
  const barRef = useRef<HTMLDivElement>(null);
  const visible = Boolean(envelope);

  // PUBLISH THIS BAR'S HEIGHT, and publish ZERO when it is hidden.
  //
  // Screens need to know how much of the bottom is covered so their last row
  // is reachable. They each hardcoded `pb-40` (160px) — a guess at
  // "tab bar + mini-player + margin" that is wrong in BOTH directions: too
  // much when nothing is playing (160px of dead space above the tab bar), and
  // a coincidence when something is.
  //
  // Publishing 0 while hidden is the part a static class cannot express, and
  // it is why this lives here rather than in each screen.
  useEffect(() => {
    const root = document.documentElement;
    const el = barRef.current;
    if (!visible || !el) {
      root.style.setProperty('--music-miniplayer-h', '0px');
      return;
    }
    const publish = () => {
      root.style.setProperty(
        '--music-miniplayer-h',
        `${Math.ceil(el.getBoundingClientRect().height)}px`,
      );
    };
    publish();
    if (typeof ResizeObserver === 'undefined') return; // older WebViews
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, [visible]);

  if (!envelope) return null;

  return (
    <div
      ref={barRef}
      // Sits on the tab bar's ACTUAL height, published by `TabBar` via a
      // ResizeObserver. Was `bottom-16 md:bottom-0` — a hardcoded 64px guess
      // plus an `md:` override for a sidebar that does not exist, which made
      // this bar land ON TOP of the tab bar at every tablet width (≥768px).
      //
      // The fallback matches the phone-sized rendering, so a browser without
      // ResizeObserver degrades to the old behaviour rather than to zero.
      {...swipe}
      style={{ bottom: 'var(--music-tabbar-h, 64px)' }}
      className={`fixed inset-x-0 z-40 border-t ${border.subtle} ${surface.glass} md:left-[var(--music-sidenav-w,0px)]`}
    >
      {/* THE ERROR HAS TO BE VISIBLE WHERE THE LISTENER IS.
          When a track ends and the browser refuses to autoplay the next one,
          the music simply stops — and most of the time the full-screen player
          is CLOSED, so the only explanation was on a screen nobody was
          looking at. Rendered above the scrubber so it cannot be mistaken for
          part of the track metadata. */}
      {error && (
        <p
          role="status"
          aria-live="polite"
          className="px-3 pt-2 text-center text-xs text-rose-300"
        >
          {t(error.messageKey) === error.messageKey ? error.message : t(error.messageKey)}
        </p>
      )}
      <Scrubber
        position={positionSeconds}
        duration={durationSeconds}
        onSeek={player.seek}
        compact
      />
      <div className="flex items-center gap-3 px-3 py-2">
        <button
          type="button"
          onClick={onExpand}
          aria-label={t('nav.nowPlaying')}
          // ⚠️ `min-h-[44px]` — MEDIDO a 109x40. A altura vinha só da capa de
          // 40px, e este é o alvo que ABRE O PLAYER a partir de qualquer
          // ecrã: é o caminho de volta para a música, e ficava 4px abaixo do
          // mínimo. Não engorda a barra (medido: 111px antes e depois), só
          // deixa de depender da altura da imagem lá dentro.
          className={`flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left ${focusRing} rounded-lg`}
        >
          <Artwork
            src={envelope.artwork}
            seed={envelope.id}
            alt=""
            className="h-10 w-10 rounded-md"
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-zinc-100">
              {envelope.title}
            </span>
            <span className="block truncate text-xs text-zinc-400">{envelope.subtitle}</span>
          </span>
        </button>
        <TransportControls size="compact" />
        {/*
          THE QUEUE, FROM THE SURFACE PEOPLE ACTUALLY SEE.
          The mini player is on screen almost all the time; the full player is
          a deliberate trip. Until now the queue was reachable only from the
          full player, and there only above 768px — so on a phone there was no
          route to it at all. This is the one that gets used.

          ⚠️ `md:hidden` SAIU, e a justificativa dele nunca foi verdade: ela
          dizia "above that width the full player shows the queue as a column",
          e essa coluna não existe em JSX nenhum (ver o bloco em
          `playerLayout.ts`, onde `showsQueueColumn` foi removida por isso).

          O CUSTO, medido no aparelho do fundador: um telefone DEITADO tem
          832 CSS px, passa de `md`, e o botão SUMIA. Sobrava só a aba "Queue"
          da navegação, que abre `QueueScreen` — uma PÁGINA que substitui a
          Home. Relatado assim: "no modo rotacao o botao playlist vai pra
          pagina principal ao inves de mostrar playlist". Não era o botão
          errado indo ao lugar errado; era o botão certo desaparecendo e
          sobrando um destino com outro propósito.

          A sheet serve em qualquer largura — é a mesma decisão que
          `NowPlayingScreen` já tomou ao abrir sempre a sheet.
        */}
        <button
          type="button"
          onClick={() => setQueueOpen(true)}
          aria-label={t('player.queue')}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
        >
          <ListMusic size={18} className="text-zinc-400" />
        </button>
      </div>
      {queueOpen && <QueueSheet onClose={() => setQueueOpen(false)} />}
    </div>
  );
}
