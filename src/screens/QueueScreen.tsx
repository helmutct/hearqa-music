import { useT } from '../lib/useT';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { QueuePanel } from '../ui/QueuePanel';
import { accent, focusRing, radius, surface } from '../ui/tokens';

/**
 * What is playing and what follows it, as a destination.
 *
 * The queue took Search's tab slot because it is the surface that changes under
 * the listener — a station refills it, a voice command replaces it — and until
 * now it had no reliable route on a phone at all: the only control that opened
 * it lived on the full-screen player behind a breakpoint that never matched.
 *
 * The same `QueuePanel` the player's sheet renders. One list, three surfaces
 * (this tab, the phone sheet, the desktop column) — so "queue" means one thing
 * everywhere, which it did not when Home kept a partial copy of its own.
 */
export function QueueScreen({
  onOpenNowPlaying,
  onSearch,
}: {
  onOpenNowPlaying: () => void;
  /** Abrir a busca a partir do estado vazio — ver o comentário abaixo. */
  onSearch?: () => void;
}) {
  const t = useT();
  const { envelope } = useMusicPlayer();

  return (
    <div className="px-4 pb-[var(--music-bottom-clearance)] pt-4">
      <h1 className="mb-4 text-xl font-semibold text-zinc-100">{t('player.queue')}</h1>

      {/* ⚠️ O ESTADO VAZIO OFERECE UM CAMINHO, e sem ele esta tela era um beco.
          Ela é o separador por omissão (`App.tsx`), portanto é o PRIMEIRO
          ecrã de quem instala o app — e dizia *"Nothing queued yet."* e mais
          nada: sem botão, sem link, sem pista.
          
          E a busca **não está na barra de separadores** (fila, biblioteca,
          ajustes); é um ícone no cabeçalho. Logo, a primeira coisa que o app
          mostrava a uma pessoa nova era a palavra "nada" e nenhuma saída. */}
      {!envelope && (
        <div className={`${surface.raised} ${radius.card} p-4`}>
          <p className="mb-3 text-sm text-zinc-400">{t('player.queueEmpty')}</p>
          {onSearch && (
            <button
              type="button"
              onClick={onSearch}
              className={`min-h-[44px] px-5 text-sm font-medium text-white ${accent.solid} ${accent.solidHover} ${radius.control} ${focusRing}`}
            >
              {t('nav.search')}
            </button>
          )}
        </div>
      )}

      {envelope && (
        <>
          {/* Straight to the player, because the queue is about a song that is
              audible right now — reading the list and not being able to get
              back to what it is describing is the gap this closes. */}
          <button
            type="button"
            onClick={onOpenNowPlaying}
            className={`mb-4 min-h-[44px] w-full px-5 text-sm font-medium text-white ${accent.solid} ${accent.solidHover} ${radius.control} ${focusRing}`}
          >
            {t('nav.nowPlaying')}
          </button>

          {/* NO SHUFFLE BUTTON HERE, deliberately. Whether shuffling means
              anything depends on whether a station is driving the queue —
              `transportScope.ts` owns that rule and the transport controls
              apply it. A second shuffle control here would be a second opinion
              on the same question, and the two would drift. */}

          <QueuePanel />
        </>
      )}
    </div>
  );
}
