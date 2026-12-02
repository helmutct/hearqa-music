'use client';

/**
 * O ⋮ de uma PLAYLIST: renomear e apagar, sem ter de entrar nela.
 *
 * ⚠️ O DEFEITO, apontado pelo fundador depois de ver a Biblioteca: *"só dá
 * para apagar de dentro da playlist"*. As linhas da Biblioteca eram botões de
 * abrir e mais nada — para apagar uma lista era preciso entrar, carregar no
 * caixote, confirmar e ser devolvido à Home. Para renomear, idem.
 *
 * ⚠️ E ISTO NÃO É UM `TrackMenu` COM OUTRO NOME. O `TrackMenu` é sobre um
 * `MediaEnvelope` e oferece as três acções de uma FAIXA (tocar a seguir,
 * enfileirar, juntar a uma lista); uma playlist não é um envelope e não tem
 * nenhuma delas. O que se partilha é a FORMA da folha — portal para o
 * `document.body`, 48px por linha, Escape por camada — e isso é convenção da
 * casa, não código a duplicar.
 *
 * Portalled to `document.body` pela mesma razão que o `TrackMenu`: um
 * ancestral com `backdrop-filter` passa a ser o bloco contentor dos
 * descendentes `position:fixed`, e recorta uma camada de ecrã inteiro numa
 * tira.
 *
 * ⚠️ A IRMÃ: `PlaylistScreen` TAMBÉM renomeia e apaga, e isso é deliberado —
 * mas é exactamente a armadilha que este repositório regista como *"a mesma
 * decisão em dois lugares"*. As duas telas não podem partilhar a interface:
 * lá o título é um `<h1>` que se edita NO SÍTIO (é o que faz dele um título
 * editável), aqui não há título nenhum para editar e o campo tem de vir na
 * folha.
 *
 * O que NÃO pode divergir são as duas REGRAS, e `playlists.test.ts` prende-as
 * nos dois ficheiros de uma vez:
 *
 *     nome vazio é recusado no cliente   (senão volta o fallback 'Playlist')
 *     apagar pergunta antes             (leva a lista E as faixas, sem desfazer)
 *     renomear/apagar chamam refreshPlaylists (senão a tela não acompanha)
 */

import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useEscapeTopmost } from '../lib/nav/escapeTopmost';
import { useFocusTrap } from './useFocusTrap';
import { deletePlaylist, renamePlaylist } from '../lib/api';
import { refreshPlaylists } from '../lib/sessionStore';
import { useT } from '../lib/useT';
import { accent, focusRing, radius, surface } from './tokens';

interface Props {
  id: string;
  name: string;
  /** Chamado depois de apagar, para quem precise de sair do ecrã da lista. */
  onDeleted?: () => void;
  onClose: () => void;
}

export function PlaylistMenu({ id, name, onDeleted, onClose }: Props) {
  const t = useT();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [renomeando, setRenomeando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [rascunho, setRascunho] = useState(name);
  const [ocupado, setOcupado] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const campo = useRef<HTMLInputElement | null>(null);

  useEffect(() => setHost(document.body), []);
  useEscapeTopmost(onClose);
  // ⚠️ O PAR DO ESCAPE: ver `useFocusTrap`. Uma folha que registe um e
  // esqueça o outro é a assimetria que devolve o defeito.
  const painel = useFocusTrap<HTMLDivElement>();

  // Igual ao cabeçalho da `PlaylistScreen`: abre com o foco e com o nome
  // seleccionado, para que escrever substitua.
  useEffect(() => {
    if (!renomeando) return;
    campo.current?.focus();
    campo.current?.select();
  }, [renomeando]);

  if (!host) return null;

  // ⚠️ O NOME VAZIO É RECUSADO AQUI, a mesma recusa que a `PlaylistScreen` e o
  // `AddToPlaylistSheet` fazem. `library.renameList` tem um fallback
  // `|| 'Playlist'` — deixar passar string vazia é deixar a camada de baixo
  // escolher o nome da lista de outra pessoa.
  const confirmarNome = async () => {
    const limpo = rascunho.trim();
    if (!limpo || ocupado) return;
    if (limpo === name) {
      onClose();
      return;
    }
    setOcupado(true);
    setFalhou(false);
    // ⚠️ A FOLHA FICA ABERTA SE FALHAR — e isto é um conserto do que eu
    // escrevi. O `catch` dizia *"o refresco abaixo mostra o que ficou
    // gravado"*, e a premissa era falsa: `refreshPlaylists` tem o seu próprio
    // catch mudo. A folha fechava-se como se tivesse gravado, e a lista
    // ficava com o nome antigo sem ninguém saber porquê.
    try {
      await renamePlaylist(id, limpo);
    } catch {
      setOcupado(false);
      setFalhou(true);
      return;
    }
    // ⚠️ SEM ISTO O NOME MUDA NO STORE E NÃO NA TELA — é o defeito que
    // `apagarAtualizaATela.test.ts` registra: o IndexedDB muda na hora, a
    // MEMÓRIA de onde as telas leem não.
    void refreshPlaylists();
    onClose();
  };

  const apagar = async () => {
    setOcupado(true);
    setFalhou(false);
    // Idem, e aqui é pior: `onDeleted?.()` navega para fora. Chamá-lo depois
    // de uma falha levava a pessoa embora de uma lista que continua a existir.
    try {
      await deletePlaylist(id);
    } catch {
      setOcupado(false);
      setFalhou(true);
      return;
    }
    void refreshPlaylists();
    onDeleted?.();
    onClose();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name}
      className="enter-scrim fixed inset-0 z-[70] flex items-end bg-black/60"
      onClick={onClose}
    >
      <div
        ref={painel}
        tabIndex={-1}
        className={`enter-sheet w-full rounded-t-2xl ${surface.raised} pb-[var(--safe-bottom-floored)] pt-2`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* De que lista isto é — uma folha aberta por engano fica óbvia. */}
        <p className="truncate px-5 pb-2 pt-1 text-xs text-zinc-500">{name}</p>

        {falhou && (
          <p role="alert" className="px-5 pb-2 text-sm text-rose-400">
            {t('playlist.failed')}
          </p>
        )}

        {renomeando ? (
          <div className="flex items-center gap-2 px-5 py-3">
            <input
              ref={campo}
              value={rascunho}
              onChange={(e) => setRascunho(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void confirmarNome();
                if (e.key === 'Escape') setRenomeando(false);
              }}
              placeholder={t('playlist.name')}
              aria-label={t('playlist.rename')}
              className={`min-h-[44px] min-w-0 flex-1 rounded-lg bg-zinc-800 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 ${focusRing}`}
            />
            <button
              type="button"
              disabled={!rascunho.trim() || ocupado}
              onClick={() => void confirmarNome()}
              className={`min-h-[44px] px-4 text-sm font-medium text-white ${accent.solid} ${radius.control} ${focusRing} disabled:opacity-50`}
            >
              {t('playlist.rename')}
            </button>
          </div>
        ) : confirmando ? (
          /* ⚠️ APAGAR PERGUNTA PRIMEIRO, como a `PlaylistScreen` já pergunta:
             leva a lista E as faixas, e não há como desfazer. Aqui a pergunta
             é ainda mais necessária — na Biblioteca as listas estão
             encostadas umas às outras, e um toque errado apaga a do lado. */
          <div className="px-5 py-3">
            <p className="mb-3 text-sm text-zinc-300">{t('playlist.deleteConfirm')}</p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={ocupado}
                onClick={() => void apagar()}
                className={`min-h-[44px] px-4 text-sm font-medium text-white bg-rose-600 ${radius.control} ${focusRing} disabled:opacity-50`}
              >
                {t('playlist.delete')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmando(false)}
                className={`min-h-[44px] px-4 text-sm text-zinc-200 ${surface.hover} ${radius.control} ${focusRing}`}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setRenomeando(true)}
              className={`flex min-h-[48px] w-full items-center gap-3 px-5 text-left text-sm text-zinc-100 ${surface.hover} ${focusRing}`}
            >
              <Pencil size={18} className="shrink-0 text-zinc-400" />
              {t('playlist.rename')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              className={`flex min-h-[48px] w-full items-center gap-3 px-5 text-left text-sm text-rose-400 ${surface.hover} ${focusRing}`}
            >
              <Trash2 size={18} className="shrink-0" />
              {t('playlist.delete')}
            </button>
          </>
        )}
      </div>
    </div>,
    host,
  );
}
