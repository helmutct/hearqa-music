import { ChevronDown, ChevronUp, GripVertical, ListPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usesSpatialNavigation } from '../lib/nav/inputMode';
import { useInputMode } from '../lib/nav/useInputMode';
import { toggleLike, useSession } from '../lib/sessionStore';
import { useT } from '../lib/useT';
import * as player from '../player/musicPlayerSingleton';
import { moveTo, moveWithin } from '../player/queueEdits';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { shiftFor } from './dragReorder';
import { focusRing, surface } from './tokens';
import { TrackRow } from './TrackRow';
import { AddToPlaylistSheet } from './AddToPlaylistSheet';
import { queueTitleFor } from './queueTitle';
import { useAddToPlaylist } from './useAddToPlaylist';
import { useDragReorder } from './useDragReorder';

/**
 * What is playing and what follows it.
 *
 * THE CURRENT TRACK IS PINNED AT THE TOP, not sliced away. This rendered
 * `queue.slice(queueIndex + 1)` alone, so a queue holding exactly the song you
 * are listening to reported "Nothing queued yet." — the app contradicting the
 * speakers. It also meant this panel and Home's list, both labelled "Queue",
 * disagreed about whether the current track counts.
 *
 * The pinned row is DELIBERATELY OUTSIDE `upcoming` rather than merged into one
 * array: `moveWithin(upcoming.length, queueIndex + 1, ...)` indexes against the
 * upcoming slice, and re-deriving those offsets from a merged list is exactly
 * the arithmetic `queueEdits.ts` exists to keep in one place.
 *
 * ⚠️ AS LINHAS SÃO `TrackRow`, E ISSO É O CONSERTO. Elas eram desenhadas à mão
 * aqui, e por isso a fila perdeu TODAS as ações que as outras telas têm: o
 * fundador apontou *"quando uma playlist está sendo reproduzida deveria ser
 * possível isso tudo"* — curtir, enfileirar, tocar a seguir, adicionar a uma
 * lista. Medido no navegador antes: cada faixa da fila oferecia exatamente
 * duas coisas (tocar e remover), e a faixa TOCANDO não oferecia nenhuma.
 *
 * `TrackRow` já aceitava as cinco ações como props opcionais e já tinha
 * `active` para marcar a faixa corrente. Nada foi construído — foi ligado. E
 * `playlists.test.ts` já exige que toda tela com `<TrackRow>` passe
 * `onAddToPlaylist`, então o conserto fica preso sozinho.
 */
/**
 * `compacto`: a fila numa COLUNA estreita do player, não na folha larga.
 *
 * ⚠️ O NÚMERO QUE FORÇOU ISTO: numa coluna de 376px, o título da faixa ficava
 * com **89px** — "Bruce Springsteen" virava "Br…". A capa (48), a duração
 * (26), o ♥, o ⋮, o ✕ e a alça de arrastar (44 cada) comem 287px antes de
 * sobrar nada para o nome.
 *
 * O que fica: capa, título e ⋮. Curtir, remover e reordenar continuam no menu
 * ⋮ e na FOLHA, que é larga — nada se perde, só muda de lugar
 * (`decisoes-medidas §4.83`).
 */
export function QueuePanel({ compacto = false }: { compacto?: boolean } = {}) {
  const t = useT();
  const { queue, queueIndex, envelope, loadingMore, station } = useMusicPlayer();
  const { likedIds } = useSession();
  const addToPlaylist = useAddToPlaylist();
  // ⚠️ A LISTA INTEIRA, NÃO SÓ O QUE VEM DEPOIS — e isto é um conserto.
  //
  // RELATADO PELO FUNDADOR: *"quando uma musica da playlist termina ele sai da
  // playlist, a playlist deveria apenas andar, o foco mudar, mas a playlist
  // nao pode desaparecer"*.
  //
  // MEDIDO no navegador: com 41 faixas, deixar a primeira acabar deixava **40**
  // — a que tocou some da lista e não há como voltar a ela. A fila era
  // CONSUMIDA, não percorrida.
  //
  // A causa era este `slice(queueIndex + 1)`: o painel mostrava só o futuro, e
  // a faixa corrente era fixada à parte no topo. Uma playlist não funciona
  // assim — ela fica inteira e o DESTAQUE anda.
  //
  // ⚠️ E A ARITMÉTICA JÁ ESTAVA PRONTA PARA ISTO: `moveWithin`/`moveTo` recebem
  // um `offset` justamente para separar "espaço da linha visível" de "espaço da
  // fila". Com a lista inteira o offset é 0 — o módulo não muda, só o número
  // que ele recebe.
  const visiveis = queue;
  // A D-PAD OR KEYBOARD GETS THE ARROWS, a pointer gets the handle. A drag
  // emits no key event and no focus change, so it is unusable — and invisible —
  // to spatial navigation.
  // ⚠️ A LINHA QUE TOCA TEM DE ESTAR À VISTA, e isto é a outra metade do
  // pedido: *"a playlist deveria apenas andar, o FOCO mudar"*.
  //
  // Enquanto o painel mostrava só o futuro, a faixa corrente estava sempre no
  // topo e não havia o que rolar. Mostrando a lista inteira ela pode estar
  // em qualquer sítio — medido logo após o conserto: a faixa a tocar ficava
  // em `y=918` numa janela que acaba em `643`, ou seja, fora do ecrã.
  const linhaAtivaRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    // ⚠️ `block: 'center'`, E A ESCOLHA FOI MEDIDA — `'nearest'` não serve
    // aqui. Com `'nearest'` a rolagem para assim que o TOPO da linha entra no
    // ecrã: medido, a faixa a tocar ficava em `619-699` numa coluna que acaba
    // em `643`, ou seja, **56px cortados** e meia linha visível.
    //
    // ⚠️ E O AVISO DO `LyricsPanel` NÃO SE APLICA A ESTE PAINEL. Lá, centrar
    // arrastava o player inteiro porque o ancestral rolável mais próximo era a
    // página. Aqui a coluna da fila É o elemento rolável (`overflow-y-auto`
    // próprio), então centrar move só a lista — verificado no navegador.
    linhaAtivaRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [queueIndex]);

  const spatial = usesSpatialNavigation(useInputMode());
  const { listRef, drag, handleProps } = useDragReorder({
    rowCount: visiveis.length,
    onCommit: (from, to) => {
      const move = moveTo(visiveis.length, 0, from, to);
      if (move) player.reorderQueue(move.from, move.to);
    },
  });
  const [confirmClear, setConfirmClear] = useState(false);

  // SAVE THE QUEUE AS A PLAYLIST. The backend's create route has always taken
  // seed tracks — its docstring literally says "(e.g. 'save this queue')" —
  // and nothing ever called it that way. A station or a night of adding songs
  // is exactly the thing worth keeping, and it was unkeepable.
  //
  // Saves the WHOLE queue including what is playing, not just `upcoming`:
  // "save this queue" means the set you are listening to.
  // ⚠️ GUARDAR A FILA PERGUNTA O NOME, e isto é um conserto.
  //
  // Era `createPlaylist(t('playlist.saveQueue'), queue)` — a playlist ficava
  // com o nome do PRÓPRIO BOTÃO. Guardar três filas dava três linhas na
  // Biblioteca todas chamadas *"Save queue as playlist"*, distinguíveis só
  // pela contagem. E não havia renomear, então o erro não tinha conserto.
  //
  // ⚠️ O NOME SUGERIDO VEM DE `queueTitleFor`, que já existe e já deriva a
  // semente da estação — *"Raul Seixas"* em vez de um rótulo genérico. Usa-se
  // só o `name`, sem o prefixo "Estação ·": a playlist é da pessoa, e
  // `queueTitle.test.ts` prende exactamente essa distinção (*"chamar isso de
  // 'Estação · X' seria afirmar que o app escolheu as faixas"*).
  //
  // Sem estação (um álbum, uma lista montada à mão) `queueTitleFor` devolve o
  // genérico e o campo abre vazio, como sempre.
  const [salvandoFila, setSalvandoFila] = useState(false);
  const nomeSugerido = queueTitleFor(station).name;

  return (
    <ul className="space-y-1">
      {/* NOW PLAYING — pinned, not removable, not reorderable. It is not part
          of "what's next"; it is the thing the rest of the list follows. */}
      {/* ⚠️ A LINHA FIXADA NO TOPO SAIU — a faixa corrente agora aparece NA
          lista, no lugar dela, marcada com `active`. Enquanto o painel mostrava
          só o futuro, fixá-la era a única forma de ela aparecer (e nasceu de um
          defeito real: uma fila de uma faixa dizia "nada na fila" sobre a
          música que tocava). Mostrando a lista inteira, mantê-la seria desenhar
          a mesma faixa DUAS vezes. */}

      {/* The honest empty state: there IS a song playing, there is just nothing
          after it. Saving still makes sense, so this no longer returns early
          and hides the Save button with it.

          UNLESS MORE IS ON THE WAY, in which case "nothing queued" is false.
          The server answers a play from its stores — fast, and deliberately
          narrow, because `_CATALOGUE_MAX_SHARE` reserves most of a batch for
          neighbours that only a 19-63 second provider fan-out can supply. So
          a queue legitimately arrives short and fills in while the first song
          plays, and saying "nothing queued" during that is a lie the listener
          can disprove ten seconds later. */}
      {!visiveis.length && !loadingMore && (
        <li className="py-6 text-center text-sm text-zinc-500">{t('player.queueEmpty')}</li>
      )}

      {/* WAITING IS FINE; NOT KNOWING IS NOT. Six tracks with nothing else
          showing reads as "it found six and stopped" — the same complaint as
          "it plays one song and stops", in a milder form. The same six with a
          line saying more is coming is simply a queue that is still filling.

          `aria-live="polite"` because this appears without the listener doing
          anything: a screen reader should mention it at the next pause rather
          than interrupt, which is the same treatment the player's own status
          line gets. */}
      {loadingMore && (
        <li
          aria-live="polite"
          className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-500"
        >
          <span
            aria-hidden="true"
            className="h-3 w-3 animate-spin rounded-full border border-zinc-600 border-t-transparent motion-reduce:animate-none"
          />
          {t('player.queueLoadingMore')}
        </li>
      )}

      {/* THE DRAGGABLE ROWS GET THEIR OWN LIST, and it is measured to derive a
          row height. The outer <ul> also holds the pinned now-playing row, the
          empty state and the Save button — averaging over those would put the
          drop target a row or two off. `contents` keeps the visual layout of a
          single flat list. */}
      <li className="contents">
        <ul ref={listRef} className="space-y-1">
      {visiveis.map((env, i) => (
        <li
          key={env.id}
          ref={i === queueIndex ? linhaAtivaRef : undefined}
          className={`flex items-center gap-2 rounded-lg p-2 ${surface.hover} ${
            drag?.from === i ? 'relative z-10 opacity-90 shadow-lg' : ''
          }`}
          style={
            drag
              ? {
                  // The gap opens where the row will land. `shiftFor` is pure
                  // and tested — "the gap is in the wrong place" is the classic
                  // bug here and both directions look plausible in review.
                  transform:
                    drag.from === i
                      ? undefined
                      : `translateY(${shiftFor(i, drag.from, drag.to) * 100}%)`,
                  transition: 'transform 120ms ease-out',
                }
              : undefined
          }
        >
          {/* THE HANDLE LEADS THE ROW, and that position is the point.
              Reported: "the reorder button is on the right, close to the
              delete, the common place to have it is the right of the title".
              Correct on both counts — the grip belongs at the LEADING edge, and
              putting a drag target next to a destructive one is how a mis-tap
              removes a track instead of moving it.

              DRAG WITH A POINTER, ARROWS WITHOUT ONE — both, because neither
              alone covers the devices this ships to.

              The founder is right that a handle is the convention. But a
              pointer drag emits no key events and no focus change, so on the
              APK's D-pad (and for any keyboard user) it is a DEAD control:
              `useSpatialFocus` and `useRovingRow` are both blind to pointer
              events. The arrows are the only reorder path those inputs have.

              They are also mutually exclusive in PRACTICE, which is what makes
              showing one at a time honest rather than a hedge — and it buys
              back the row width a fourth 44px target would have cost:
              measured on a 384px phone, handle+remove leaves 248px for the
              title where up+down+remove left 204px and adding a handle to
              those would have left 160px.

              Why this is now safe to build when the previous note said it was
              not: the gesture conflicts it warned about are real and are each
              handled — see `useDragReorder` for the swipe, the scroll axis and
              the cancel path, and `dragReorder.ts` for the arithmetic. */}
          {/* ⚠️ REORDENAR SAI DA COLUNA ESTREITA. A alça custa 44px e o par
              de setas do D-pad custa 88 — numa coluna de 376px isso é metade
              do nome da faixa. A folha continua reordenável, e é lá que se
              arruma a fila; a coluna existe para VER o que vem depois. */}
          {compacto ? null : spatial ? (
            (['up', 'down'] as const).map((dir) => {
              const move = moveWithin(visiveis.length, 0, i, dir === 'up' ? -1 : 1);
              const Icon = dir === 'up' ? ChevronUp : ChevronDown;
              return (
                <button
                  key={dir}
                  type="button"
                  disabled={!move}
                  onClick={() => move && player.reorderQueue(move.from, move.to)}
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
          {/* ⚠️ A LINHA É `TrackRow`, não um botão de título. Era isso que
              deixava a fila sem curtir, enfileirar, tocar-a-seguir e
              adicionar-a-lista: o componente que carrega essas ações não
              estava aqui.

              `min-w-0` é obrigatório no empacotador: sem ele o flex não deixa
              o filho encolher e o título para de truncar, empurrando a alça e
              o X para fora numa tela de 384px. */}
          <div className="min-w-0 flex-1">
            <TrackRow
              envelope={env}
              // ⚠️ O DESTAQUE É O QUE ANDA. A faixa corrente não sai da lista
              // nem é desenhada à parte — ela é esta linha, marcada. É o
              // pedido do fundador: *"a playlist deveria apenas andar, o foco
              // mudar"*.
              //
              // Comparado por ÍNDICE e não por id: uma fila pode ter a mesma
              // faixa duas vezes, e por id as duas acenderiam.
              active={i === queueIndex}
              liked={likedIds.has(env.id)}
              onPlay={(e) => player.jumpTo(e.id)}
              // ⚠️ A FAIXA QUE TOCA NÃO SE ENFILEIRA A SI MESMA, e isto é a
              // mesma regra que o `NowPlayingScreen` aplica ao seu `⋮`.
              //
              // MEDIDO no player: "Tocar a seguir" sobre a faixa corrente
              // punha-a em `queueIndex + 1` — a fila ia de 50 para 51 e a
              // mesma música aparecia duas vezes seguidas. E a duplicata não
              // se desfaz: `removeFromQueue` filtra por id e tiraria as duas.
              //
              // A regra já estava escrita nesta base, no comentário da linha
              // fixada que este painel tinha antes de mostrar a fila inteira:
              // *"ela não é parte do 'o que vem depois', é o que a lista
              // segue"*. Guardar numa lista continua a valer — é sobre a
              // música, não sobre a ordem.
              onEnqueue={i === queueIndex ? undefined : player.enqueue}
              onPlayNext={i === queueIndex ? undefined : player.playNext}
              onToggleLike={compacto ? undefined : (e) => void toggleLike(e)}
              onAddToPlaylist={addToPlaylist.open}
            />
          </div>
          {/* ⚠️ O ✕ SAI NA COLUNA: 44px de 376 para uma ação que o ⋮ ao lado
              já oferece, e que a FOLHA — larga — continua mostrando. */}
          {!compacto && (
            <button
              type="button"
              onClick={() => player.removeFromQueue(env.id)}
              aria-label={`${t('player.removeFromQueue')}: ${env.title}`}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
            >
              <X size={14} className="text-zinc-500" />
            </button>
          )}
        </li>
      ))}
        </ul>
      </li>
      {envelope && queue.length > 0 && (
        <li className="pt-2">
          <button
            type="button"
            onClick={() => setSalvandoFila(true)}
            disabled={salvandoFila}
            className={`mb-1 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg text-xs text-zinc-300 ${surface.hover} ${focusRing} disabled:opacity-50`}
          >
            <ListPlus size={14} />
            {t('playlist.saveQueue')}
          </button>
        </li>
      )}
      {/* ⚠️ A FILA INTEIRA, incluindo a que toca — `playlists.test.ts` prende
          isso: *"save this queue" means the set you are listening to*. */}
      {salvandoFila && (
        <AddToPlaylistSheet
          envelopes={queue}
          nomeSugerido={nomeSugerido}
          onClose={() => setSalvandoFila(false)}
        />
      )}
      {envelope && visiveis.length > 0 && (
        <li className="pt-2">
          <button
            type="button"
            onClick={() => {
              // ASK ONCE. This wipes the whole queue with no undo, and it sits
              // directly under a row of per-track Remove buttons — the comment
              // below records that it once even shared their label.
              if (confirmClear) {
                player.clearQueue();
                setConfirmClear(false);
              } else {
                setConfirmClear(true);
              }
            }}
            // ⚠️ `min-h-[44px]` — MEDIDO a 337x32, e é a única acção
            // DESTRUTIVA desta coluna. 32px fica abaixo do alvo mínimo, e
            // errar aqui com o polegar é apagar a fila inteira (ou, na
            // segunda toque, confirmar o apagar sem querer). O texto fica
            // `text-xs` de propósito: ela não deve CHAMAR a atenção, só tem
            // de ser acertável quando se quer mesmo.
            className={`min-h-[44px] w-full rounded-lg py-2 text-xs text-zinc-500 ${surface.hover} ${focusRing}`}
          >
            {/* Its own key. This clears the WHOLE queue but reused
                `player.removeFromQueue` — the same single word as the per-row
                X directly above — so in every locale a destructive,
                unrecoverable action read as one more "Remove". */}
            {confirmClear ? t('player.clearQueueConfirm') : t('player.clearQueue')}
          </button>
        </li>
      )}
      {/* ⚠️ A FOLHA PRECISA SER MONTADA, senão `onAddToPlaylist` abre o nada.
          É o par que `useAddToPlaylist` devolve, e as outras três telas já o
          montam do mesmo jeito. */}
      {addToPlaylist.sheet}
    </ul>
  );
}
