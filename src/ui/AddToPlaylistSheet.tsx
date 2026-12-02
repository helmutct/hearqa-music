'use client';

/**
 * Pick a playlist for a track, or make a new one.
 *
 * This is the only way into a feature that has existed server-side the whole
 * time — five routes, ordered tracks, a 1000-track cap — with no client entry
 * point at all. `library.playlists` ("Playlists") was translated into all 8
 * locales for a section that was never built.
 *
 * CREATE IS IN THE SAME SHEET as the list, deliberately. The first time anyone
 * opens this they have zero playlists, so a picker with an empty list and no
 * way forward would be a dead end at exactly the moment the feature is being
 * discovered.
 */

import { Check, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEscapeTopmost } from '../lib/nav/escapeTopmost';
import { useFocusTrap } from './useFocusTrap';
import { createPortal } from 'react-dom';

import { addToPlaylist, createPlaylist } from '../lib/api';
import { refreshPlaylists, useSession } from '../lib/sessionStore';
import type { MediaEnvelope } from '../lib/types';
import { useT } from '../lib/useT';
import { accent, focusRing, radius, surface } from './tokens';

interface Props {
  /**
   * O que vai para a lista.
   *
   * ⚠️ PASSOU A SER UM ARRAY porque guardar a FILA é a mesma operação com
   * mais faixas. Antes havia dois caminhos: este, que deixa escrever o nome,
   * e um `createPlaylist(t('playlist.saveQueue'), queue)` no `QueuePanel` que
   * nomeava a playlist com o RÓTULO DO BOTÃO — toda fila guardada chamava-se
   * *"Save queue as playlist"*, e não havia como renomear.
   */
  envelopes: MediaEnvelope[];
  /**
   * O nome a pré-preencher, quando se sabe um.
   *
   * Ao guardar uma fila vem de `queueTitleFor(station).name` — a semente da
   * estação, que é o que a PESSOA pediu. Numa faixa solta não há o que
   * sugerir, e o campo abre vazio como sempre.
   */
  nomeSugerido?: string;
  onClose: () => void;
}

export function AddToPlaylistSheet({ envelopes, nomeSugerido = '', onClose }: Props) {
  const t = useT();
  const { playlists } = useSession();
  const [host, setHost] = useState<HTMLElement | null>(null);
  // ⚠️ COM UM NOME SUGERIDO O CAMPO JÁ ABRE. Guardar uma fila é quase sempre
  // criar, não acrescentar — obrigar a carregar em "Nova playlist" primeiro
  // seria um toque a mais no caminho comum.
  const [creating, setCreating] = useState(Boolean(nomeSugerido));
  const [name, setName] = useState(nomeSugerido);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => setHost(document.body), []);
  // ⚠️ UMA CAMADA POR ESCAPE — ver `escapeTopmost`. Era um `keydown` solto em
  // `window`, e com a folha de playlist aberta sobre a fila dentro do player
  // um Escape fechava as TRÊS de uma vez.
  useEscapeTopmost(onClose);
  // ⚠️ O PAR DO ESCAPE: ver `useFocusTrap`. Uma folha que registe um e
  // esqueça o outro é a assimetria que devolve o defeito.
  const painel = useFocusTrap<HTMLDivElement>();

  if (!host) return null;

  // CONFIRM, THEN CLOSE. Closing the instant the request is sent leaves the
  // user unsure whether it worked; holding the sheet open forever after it
  // succeeded is worse. A brief tick is the honest middle.
  const finish = (ok: boolean) => {
    setBusy(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    setDone(true);
    void refreshPlaylists();
    setTimeout(onClose, 700);
  };

  const addTo = async (id: string) => {
    setBusy(true);
    setFailed(false);
    try {
      finish(Boolean(await addToPlaylist(id, envelopes)));
    } catch {
      finish(false);
    }
  };

  const create = async () => {
    const trimmed = name.trim();
    // The server defaults an empty name to "My playlist", but sending blank
    // input is the client shrugging rather than deciding.
    if (!trimmed || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      // Seeded on creation — one call, and the track cannot be lost between a
      // successful create and a failed append.
      finish(Boolean(await createPlaylist(trimmed, envelopes)));
    } catch {
      finish(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('playlist.addTo')}
      className="enter-scrim fixed inset-0 z-[80] flex items-end bg-black/60"
      onClick={onClose}
    >
      <div
        ref={painel}
        tabIndex={-1}
        className={`enter-sheet max-h-[70vh] w-full overflow-y-auto rounded-t-2xl ${surface.raised} pb-[var(--safe-bottom-floored)] pt-3`}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="px-5 pb-1 text-sm font-medium text-zinc-100">{t('playlist.addTo')}</p>
        <p className="truncate px-5 pb-3 text-xs text-zinc-500">
          {envelopes.length === 1
            ? envelopes[0].title
            : t('playlist.trackCount').replace('{n}', String(envelopes.length))}
        </p>

        {/* ⚠️ ANUNCIADO, senão o sucesso e a falha são indistinguíveis sem
            ver — e a folha FECHA-SE SOZINHA 700ms depois do sucesso, por isso
            quem não vê fica sem saber se guardou ou não. */}
        <div role="status" aria-live="polite">
          {done && (
            <p className="flex items-center gap-2 px-5 py-3 text-sm text-emerald-400">
              <Check size={16} /> {t('playlist.added')}
            </p>
          )}
          {failed && <p className="px-5 py-3 text-sm text-rose-400">{t('playlist.failed')}</p>}
        </div>

        {!done && (
          <>
            {playlists.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={busy}
                onClick={() => void addTo(p.id)}
                className={`flex min-h-[48px] w-full items-center justify-between gap-3 px-5 text-left text-sm text-zinc-100 ${surface.hover} ${focusRing} disabled:opacity-50`}
              >
                <span className="truncate">{p.name}</span>
                <span className="shrink-0 text-xs text-zinc-500">{p.count}</span>
              </button>
            ))}

            {creating ? (
              <div className="flex items-center gap-2 px-5 py-3">
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void create();
                  }}
                  placeholder={t('playlist.name')}
                  aria-label={t('playlist.name')}
                  className={`min-h-[44px] min-w-0 flex-1 rounded-lg bg-zinc-800 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 ${focusRing}`}
                />
                <button
                  type="button"
                  disabled={!name.trim() || busy}
                  onClick={() => void create()}
                  className={`min-h-[44px] px-4 text-sm font-medium text-white ${accent.solid} ${radius.control} ${focusRing} disabled:opacity-50`}
                >
                  {t('playlist.create')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className={`flex min-h-[48px] w-full items-center gap-3 px-5 text-left text-sm text-zinc-100 ${surface.hover} ${focusRing}`}
              >
                <Plus size={18} className="shrink-0 text-zinc-400" />
                {t('playlist.new')}
              </button>
            )}
          </>
        )}
      </div>
    </div>,
    host,
  );
}
