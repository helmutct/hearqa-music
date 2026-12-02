'use client';

/**
 * The queue, on a phone.
 *
 * THE BUG THIS EXISTS FOR, reported directly: "there is a playlist button only
 * if the user navigates to the playing song, one icon to open it (but this icon
 * also is not working, does nothing)."
 *
 * It did nothing, and worse. `NowPlayingScreen` rendered the queue column as
 * `panel === 'queue' ? 'hidden md:block' : 'hidden'`, and below 768px BOTH
 * branches resolve to `display:none` — the control was shipped at every width
 * while its target existed at none of them. The same tap also moved `panel`
 * away from `'lyrics'`, so it hid the karaoke strip: on a phone the button's
 * only observable effect was a loss.
 *
 * So the queue gets a real surface here instead of a breakpoint that never
 * matched, and it is DECOUPLED from `panel` — opening the queue no longer
 * closes the lyrics.
 *
 * TAP TO OPEN, TAP TO CLOSE — no drag-to-dismiss. `NowPlayingScreen` already
 * has swipe-down-to-collapse and `NowPlayingBar` has swipe-up-to-expand, both
 * vertical. A draggable sheet would be a third gesture competing for the same
 * axis on the same surface, which is how "the player closes when I try to
 * scroll the queue" happens.
 *
 * Same sheet idiom as `TrackMenu` and `AddToPlaylistSheet` — portalled to
 * `document.body`, because a `backdrop-filter` ancestor becomes the containing
 * block for `position: fixed` children and silently clips a full-screen layer.
 */

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEscapeTopmost } from '../lib/nav/escapeTopmost';
import { useFocusTrap } from './useFocusTrap';
import { createPortal } from 'react-dom';

import { useT } from '../lib/useT';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { QueuePanel } from './QueuePanel';
import { queueTitleFor } from './queueTitle';
import { TransportControls } from './TransportControls';
import { focusRing, surface } from './tokens';

export function QueueSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  // O QUE ESTA FILA É — ver `queueTitleFor` para por que sai de `station.seed`
  // e não da faixa que está tocando.
  const { station } = useMusicPlayer();
  const titulo = queueTitleFor(station);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => setHost(document.body), []);
  // ⚠️ UMA CAMADA POR ESCAPE — ver `escapeTopmost`. Era um `keydown` solto em
  // `window`, e com a folha de playlist aberta sobre a fila dentro do player
  // um Escape fechava as TRÊS de uma vez.
  useEscapeTopmost(onClose);
  // ⚠️ O PAR DO ESCAPE: ver `useFocusTrap`. Uma folha que registe um e
  // esqueça o outro é a assimetria que devolve o defeito.
  const painel = useFocusTrap<HTMLDivElement>();

  if (!host) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('player.queue')}
      className="enter-scrim fixed inset-0 z-[75] flex items-end bg-black/60"
      onClick={onClose}
    >
      {/* NOT full-screen: seeing the artwork behind it is what says this list
          belongs to the song that is playing. */}
      {/* A ROLAGEM DESCEU UM NÍVEL, e é isso que ancora o cabeçalho.
          Enquanto a folha INTEIRA era o `overflow-y-auto`, o cabeçalho rolava
          junto com as faixas: numa fila de 20 o botão de fechar saía da tela e
          só restava tocar no scrim. Agora a folha é um `flex-col` de altura
          limitada, o cabeçalho é `sticky` e a LISTA é quem rola. */}
      <div
        ref={painel}
        tabIndex={-1}
        className={`enter-sheet flex max-h-[80dvh] w-full flex-col rounded-t-2xl ${surface.raised} pb-[var(--safe-bottom-floored)] pt-2`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`sticky top-0 z-10 mb-1 flex shrink-0 items-center justify-between gap-2 px-4 pb-2 ${surface.raised}`}
        >
          {/* O TÍTULO DIZ DE ONDE ESTA FILA VEIO, não o nome da gaveta.
              `min-w-0` + `truncate` porque o nome é do usuário: sem eles uma
              semente longa empurra o transporte e o fechar para fora da tela,
              que é o oposto do que este bloco existe para garantir. */}
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100">
            {titulo.key ? t(titulo.key, { name: titulo.name }) : t('player.queue')}
          </h2>
          {/* O TRANSPORTE VEM JUNTO, porque esta folha COBRE o player.
              Enquanto ela estava aberta o ouvinte ficava sem pausar, sem
              anterior e sem próximo — relatado pelo fundador: "in the playlist
              there are no buttons of next/prior musics". A mesma
              `TransportControls` da mini-barra, no tamanho compacto: um
              controle, um comportamento, e nada de um segundo conjunto de
              botões que possa divergir. */}
          <TransportControls size="compact" />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
          >
            <X size={18} className="text-zinc-400" />
          </button>
        </div>
        {/* A ÁREA QUE ROLA. `min-h-0` é obrigatório: um filho de flex tem
            `min-height:auto` por padrão e se recusa a encolher abaixo do
            conteúdo, então sem isto a lista empurra a folha e o `sticky` acima
            não tem contra o que grudar. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2">
          <QueuePanel />
        </div>
      </div>
    </div>,
    host,
  );
}
