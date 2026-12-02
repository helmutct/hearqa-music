import { Check, ChevronDown, ChevronLeft, ChevronUp, GripVertical, Pencil, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  deletePlaylist,
  fetchPlaylist,
  removeFromPlaylist,
  renamePlaylist,
  reorderPlaylist,
} from '../lib/api';
import { usesSpatialNavigation } from '../lib/nav/inputMode';
import { useInputMode } from '../lib/nav/useInputMode';
import { refreshPlaylists, toggleLike, useSession } from '../lib/sessionStore';
import type { MediaEnvelope } from '../lib/types';
import { useT } from '../lib/useT';
import * as player from '../player/musicPlayerSingleton';
import { moveTo, moveWithin } from '../player/queueEdits';
import { shiftFor } from '../ui/dragReorder';
import { TrackRow } from '../ui/TrackRow';
import { useAddToPlaylist } from '../ui/useAddToPlaylist';
import { useDragReorder } from '../ui/useDragReorder';
import { accent, focusRing, radius, surface } from '../ui/tokens';

/**
 * One playlist: its tracks, in the order they were added.
 *
 * A ROUTE, not a panel, and that is the point. `routes.ts` exists because the
 * app once had no URLs — "refreshing leaving out the page the user is, also,
 * hard to navigate and send a url to a friend". A playlist has exactly those
 * three needs, so it gets `/playlist/:id` and inherits Back, Forward, reload
 * and sharing for free.
 */
export function PlaylistScreen({
  id,
  onClose,
  onOpenNowPlaying,
}: {
  id: string;
  onClose: () => void;
  onOpenNowPlaying: () => void;
}) {
  const t = useT();
  const addToPlaylist = useAddToPlaylist();
  const { likedIds } = useSession();
  const [name, setName] = useState('');
  const [items, setItems] = useState<MediaEnvelope[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // ⚠️ A FALHA PRECISA DE APARECER. Sem isto, reverter seria silencioso: a
  // pessoa vê o nome saltar de volta sem saber porquê, e tenta outra vez.
  const [falhou, setFalhou] = useState(false);
  // ⚠️ RENOMEAR, E O PORQUÊ: toda playlist guardada a partir da fila nascia
  // chamada *"Save queue as playlist"* — o rótulo do próprio botão — e não
  // havia como corrigir em nenhuma camada. `library.ts` tinha `createList`,
  // `addToList` e `deleteList`; o nome era escrito uma vez e nunca mais.
  //
  // O campo começa fechado: o título é para LER, e um input permanente no
  // cabeçalho convida a mexer no que não se quer mexer.
  const [renomeando, setRenomeando] = useState(false);
  const [rascunho, setRascunho] = useState('');
  const campoNome = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPlaylist(id)
      .then((res) => {
        if (cancelled) return;
        setName(res.playlist?.name ?? '');
        setItems(res.items);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const remove = async () => {
    setFalhou(false);
    // ⚠️ SÓ SAI DO ECRÃ SE REALMENTE APAGOU. Isto chamava `onClose()`
    // incondicionalmente: uma falha devolvia a pessoa à Biblioteca como se a
    // lista tivesse ido — e ela continuava lá, de volta no refresco seguinte.
    try {
      await deletePlaylist(id);
    } catch {
      setConfirmDelete(false);
      setFalhou(true);
      return;
    }
    void refreshPlaylists();
    onClose();
  };

  // O campo abre com o foco e com o nome selecionado: um toque no lápis e
  // já se escreve. `autoFocus` não serve — o input é montado por uma troca de
  // estado, não pela carga da página, e o `select()` não vem de graça.
  useEffect(() => {
    if (!renomeando) return;
    campoNome.current?.focus();
    campoNome.current?.select();
  }, [renomeando]);

  // ⚠️ O NOME VAZIO É RECUSADO AQUI, como `AddToPlaylistSheet` já recusa
  // (`if (!trimmed || busy) return`). `library.renameList` tem um fallback
  // `|| 'Playlist'` para não gravar string vazia, e deixar a camada de baixo
  // escolher o nome é precisamente o que uma recusa no cliente evita: o
  // utilizador apagava o nome, confirmava, e a lista passava a chamar-se
  // "Playlist" sem ninguém ter escrito isso.
  const confirmarNome = async () => {
    const limpo = rascunho.trim();
    if (!limpo || limpo === name) {
      setRenomeando(false);
      return;
    }
    // ⚠️ OPTIMISTA, E REVERTE SE FALHAR — e isto é um conserto do que eu
    // próprio escrevi. O `catch` dizia *"a Biblioteca relê do store abaixo e
    // mostra o que ficou gravado"*, e **a premissa era falsa**:
    // `refreshPlaylists` tem o SEU próprio catch mudo (`sessionStore.ts`,
    // *"keep what we have"*). Com a escrita a falhar e o refresco também —
    // mesmo backend, falhas correlacionadas — nada era revelado, e a tela
    // ficava a dizer o nome novo enquanto o store guardava o velho.
    //
    // O padrão certo estava a cinco linhas do erro: `toggleLike` no mesmo
    // `sessionStore` já faz optimista-e-reverte.
    setFalhou(false);
    const anterior = name;
    setName(limpo);
    setRenomeando(false);
    try {
      await renamePlaylist(id, limpo);
    } catch {
      setName(anterior);
      setFalhou(true);
      return;
    }
    // ⚠️ SEM ISTO O NOME MUDA AQUI E NÃO NA BIBLIOTECA — é o defeito que
    // `apagarAtualizaATela.test.ts` registra (*"deletei uma playlist, mas ela
    // nao desapareceu, tive que dar refresh na pagina"*): o IndexedDB muda na
    // hora, a MEMÓRIA de onde as telas leem não.
    void refreshPlaylists();
  };

  // ⚠️ REMOVER É POR POSIÇÃO, NUNCA POR ID. `player.removeFromQueue` filtra
  // por id (`filter(e => e.id !== id)`) e tira TODAS as cópias — numa playlist
  // a mesma música pode estar duas vezes de propósito, e tirar uma tiraria as
  // duas. A posição é o que identifica uma LINHA.
  const removerFaixa = async (pos: number) => {
    // Idem: guarda a lista antes, devolve-a se a gravação falhar.
    setFalhou(false);
    const anterior = items;
    setItems((atual) => atual.filter((_, i) => i !== pos));
    try {
      await removeFromPlaylist(id, pos);
    } catch {
      setItems(anterior);
      setFalhou(true);
      return;
    }
    void refreshPlaylists();
  };

  // ⚠️ A ORDEM OTIMISTA NA TELA, E A GRAVAÇÃO POR ÍNDICE. `reorderList`
  // reescreve o bloco inteiro de `pos` da lista, então a tela e o store
  // concordam sobre o que "mover de 3 para 0" significa — e a ordem sobrevive
  // a fechar e reabrir, que é onde uma reordenação só-visual se desmascara.
  const reordenar = async (from: number, to: number) => {
    setFalhou(false);
    const anterior = items;
    setItems((atual) => {
      const copia = atual.slice();
      const [movida] = copia.splice(from, 1);
      copia.splice(to, 0, movida);
      return copia;
    });
    try {
      await reorderPlaylist(id, from, to);
    } catch {
      setItems(anterior);
      setFalhou(true);
    }
  };

  const spatial = usesSpatialNavigation(useInputMode());
  // ⚠️ REUSA `useDragReorder` — a mesma alça da fila, zero dependências novas.
  // `playlists.test.ts` lê o `package.json` e fica vermelho se alguém
  // acrescentar uma biblioteca de arrastar.
  const { listRef, drag, handleProps } = useDragReorder({
    rowCount: items.length,
    onCommit: (from, to) => {
      const move = moveTo(items.length, 0, from, to);
      if (move) void reordenar(move.from, move.to);
    },
  });

  return (
    <div className="px-4 pb-[var(--music-bottom-clearance)] pt-4">
      <div className="mb-4 flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.back')}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.raised} ${focusRing}`}
        >
          <ChevronLeft size={20} />
        </button>
        {renomeando ? (
          <>
            <input
              ref={campoNome}
              value={rascunho}
              onChange={(e) => setRascunho(e.target.value)}
              onKeyDown={(e) => {
                // Enter confirma, Escape desiste — as duas teclas que um campo
                // no meio de um cabeçalho precisa de ter, porque não há onde
                // pôr um "Cancelar" sem empurrar o ✓ para fora num telefone.
                if (e.key === 'Enter') void confirmarNome();
                if (e.key === 'Escape') setRenomeando(false);
              }}
              aria-label={t('playlist.rename')}
              placeholder={t('playlist.name')}
              className={`min-w-0 flex-1 bg-transparent text-xl font-semibold text-zinc-100 outline-none ${focusRing} rounded`}
            />
            <button
              type="button"
              onClick={() => void confirmarNome()}
              aria-label={t('playlist.rename')}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.raised} ${focusRing}`}
            >
              <Check size={18} className="text-zinc-300" />
            </button>
          </>
        ) : (
          <>
            <h1 className="min-w-0 flex-1 truncate text-xl font-semibold text-zinc-100">{name}</h1>
            <button
              type="button"
              onClick={() => {
                setRascunho(name);
                setRenomeando(true);
              }}
              aria-label={t('playlist.rename')}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.raised} ${focusRing}`}
            >
              <Pencil size={16} className="text-zinc-400" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          aria-label={t('playlist.delete')}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.raised} ${focusRing}`}
        >
          <Trash2 size={18} className="text-zinc-400" />
        </button>
      </div>

      {/* DELETING IS UNRECOVERABLE — the server removes the meta AND every
          track row — so it asks first. A one-tap destructive action next to
          the Back button on a phone is a mis-tap waiting to happen. */}
      {/* ⚠️ `role="alert"` — a mensagem aparece SEM a pessoa ter feito nada a
          seguir (a gravação falhou em segundo plano), e quem não vê o ecrã
          não tem como a descobrir. `alert` é assertivo de propósito: isto é
          o oposto do que o utilizador acabou de pedir. */}
      {falhou && (
        <p
          role="alert"
          className={`mb-4 ${surface.raised} ${radius.card} p-4 text-sm text-rose-400`}
        >
          {t('playlist.failed')}
        </p>
      )}

      {confirmDelete && (
        <div className={`mb-4 ${surface.raised} ${radius.card} p-4`}>
          <p className="mb-3 text-sm text-zinc-300">{t('playlist.deleteConfirm')}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void remove()}
              className={`min-h-[44px] px-4 text-sm font-medium text-white bg-rose-600 ${radius.control} ${focusRing}`}
            >
              {t('playlist.delete')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className={`min-h-[44px] px-4 text-sm text-zinc-200 ${surface.hover} ${radius.control} ${focusRing}`}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className="mb-4 flex gap-2">
          <button
            type="button"
            onClick={() => {
              player.playAll(items);
              onOpenNowPlaying();
            }}
            className={`min-h-[44px] px-5 text-sm font-medium text-white ${accent.solid} ${accent.solidHover} ${radius.control} ${focusRing}`}
          >
            {t('player.playAll')}
          </button>
          <button
            type="button"
            onClick={() => {
              player.playAll(items, { shuffle: true });
              onOpenNowPlaying();
            }}
            className={`min-h-[44px] px-5 text-sm text-zinc-200 ${surface.raised} ${radius.control} ${focusRing}`}
          >
            {t('player.shuffleAll')}
          </button>
        </div>
      )}

      {loading && <p className="text-sm text-zinc-400">{t('common.loading')}</p>}
      {!loading && !items.length && (
        <p className={`${surface.raised} ${radius.card} p-4 text-sm text-zinc-400`}>
          {t('playlist.empty')}
        </p>
      )}

      {/* ⚠️ A EDIÇÃO ESTAVA INVERTIDA, e esta lista é esse conserto. A FILA
          (efémera) sabia reordenar, remover faixa e limpar; a PLAYLIST
          (permanente) não sabia nenhuma das três — dentro dela só havia tocar
          e apagar tudo. O que se guarda para sempre era o que não se podia
          arrumar.

          A alça, o deslocamento e as setas do D-pad são os MESMOS do
          `QueuePanel`: `useDragReorder` + `shiftFor` + `moveWithin`. */}
      <ul ref={listRef} className="space-y-1">
        {items.map((env, i) => (
          <li
            key={`${env.id}#${i}`}
            className={`flex items-center gap-2 rounded-lg p-2 ${surface.hover} ${
              drag?.from === i ? 'relative z-10 opacity-90 shadow-lg' : ''
            }`}
            style={
              drag
                ? {
                    transform:
                      drag.from === i
                        ? undefined
                        : `translateY(${shiftFor(i, drag.from, drag.to) * 100}%)`,
                    transition: 'transform 120ms ease-out',
                  }
                : undefined
            }
          >
            {/* Arrastar com ponteiro, setas sem ele — nem um cobre os
                dispositivos a que isto é enviado. Um arrasto não emite tecla
                nem muda o foco, então no D-pad do APK a alça é um controlo
                morto. */}
            {spatial ? (
              (['up', 'down'] as const).map((dir) => {
                const move = moveWithin(items.length, 0, i, dir === 'up' ? -1 : 1);
                const Icon = dir === 'up' ? ChevronUp : ChevronDown;
                return (
                  <button
                    key={dir}
                    type="button"
                    disabled={!move}
                    onClick={() => move && void reordenar(move.from, move.to)}
                    aria-label={`${t(dir === 'up' ? 'player.moveUp' : 'player.moveDown')}: ${env.title}`}
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing} disabled:opacity-30`}
                  >
                    <Icon size={14} className="text-zinc-500" />
                  </button>
                );
              })
            ) : (
              <span
                {...handleProps(i)}
                role="button"
                tabIndex={-1}
                aria-label={`${t('player.reorder')}: ${env.title}`}
                className={`grid h-11 w-11 shrink-0 cursor-grab touch-none place-items-center rounded-full ${surface.hover} active:cursor-grabbing`}
              >
                <GripVertical size={16} className="text-zinc-500" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <TrackRow
                envelope={env}
                liked={likedIds.has(env.id)}
                onPlay={(e) => {
                  // A playlist the listener assembled: exactly these songs, in
                  // this order. Reaching the end is the expected outcome.
                  //
                  // ⚠️ `startIndex: 0` NÃO É UM DESCUIDO, e eu quase o
                  // "consertei" para `i`. `planQueue` resolve a posição por
                  // `findIndex(e => e.id === envelope.id)` e só cai no
                  // `startIndex` quando a faixa NÃO está na lista. MEDIDO com
                  // `['a','b','a']` clicando na terceira linha:
                  //
                  //     startIndex 0 -> index 0      startIndex 2 -> index 0
                  //
                  // O valor é ignorado nos dois casos, duplicata incluída. O
                  // que isto significa de verdade: numa playlist com a mesma
                  // faixa duas vezes, clicar na segunda cópia acende a
                  // primeira — e passar `i` não resolve, porque quem decide é o
                  // `findIndex`. Fica registado em vez de "arrumado" com uma
                  // mudança que não muda nada.
                  void player.playEnvelope(e, {
                    kind: 'user-list',
                    queue: items,
                    startIndex: 0,
                  });
                  onOpenNowPlaying();
                }}
                onEnqueue={player.enqueue}
                onPlayNext={player.playNext}
                onToggleLike={(e) => void toggleLike(e)}
                onAddToPlaylist={addToPlaylist.open}
              />
            </div>
            <button
              type="button"
              onClick={() => void removerFaixa(i)}
              aria-label={`${t('playlist.removeTrack')}: ${env.title}`}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
            >
              <X size={14} className="text-zinc-500" />
            </button>
          </li>
        ))}
      </ul>
      {addToPlaylist.sheet}

    </div>
  );
}
