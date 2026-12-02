import { MoreVertical } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchLiked, fetchRecent } from '../lib/api';
import { toggleLike, useSession } from '../lib/sessionStore';
import type { MediaEnvelope } from '../lib/types';
import { useT } from '../lib/useT';
import * as player from '../player/musicPlayerSingleton';
import { PlaylistMenu } from '../ui/PlaylistMenu';
import { TrackRow } from '../ui/TrackRow';
import { useAddToPlaylist } from '../ui/useAddToPlaylist';
import { accent, focusRing, radius, surface } from '../ui/tokens';

/**
 * Liked songs, history and your lists — all read from the device
 * (`lib/library.ts` behind `api.ts`), with no account and no network.
 *
 * The old app's library was permanently empty by construction: liking mutated
 * a `tracksCatalog` array that nothing ever populated, and the heart on the
 * now-playing screen kept its own separate state that was lost on unmount.
 */
export function LibraryScreen({
  onOpenNowPlaying,
  onOpenPlaylist,
}: {
  onOpenNowPlaying: () => void;
  onOpenPlaylist: (id: string) => void;
}) {
  const t = useT();
  const addToPlaylist = useAddToPlaylist();
  const { likedIds, playlists } = useSession();
  const [items, setItems] = useState<MediaEnvelope[]>([]);
  const [recent, setRecent] = useState<MediaEnvelope[]>([]);
  const [loading, setLoading] = useState(false);
  // Qual lista tem o ⋮ aberto. Guarda `name` junto do `id` porque a folha o
  // mostra no topo — e depois de apagar a lista já não está em `playlists`.
  const [menuDe, setMenuDe] = useState<{ id: string; name: string } | null>(null);

  // ⚠️ NÃO ESPERA SESSÃO NENHUMA. Isto lia depois de `user`, e `user` era
  // null durante os ~0,45s do boot contra o BFF — então a biblioteca local,
  // que responde em milissegundos, ficava esperando uma rede que não existe
  // mais. Roda uma vez, na montagem.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchLiked()
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    // Recently played is a SEPARATE, best-effort read: it must never delay or
    // fail the liked list, which is what the screen is actually for.
    fetchRecent()
      .then((res) => {
        if (!cancelled) setRecent(res.items);
      })
      .catch(() => {
        if (!cancelled) setRecent([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const unlike = async (env: MediaEnvelope) => {
    // The optimistic flip + revert lives in `toggleLike` now, shared with every
    // other heart in the app and with the voice command. What stays here is the
    // part that is only true on THIS screen: an unliked song leaves the list.
    setItems((prev) => prev.filter((e) => e.id !== env.id));
    const liked = await toggleLike(env);
    if (liked) setItems((prev) => [env, ...prev]);
  };

  return (
    <div className="px-4 pb-[var(--music-bottom-clearance)] pt-4">
      {/* "Your library" is the CONTAINER; liked songs is one section of it.
          Both keys existed in all 8 locales for a structure that was never
          built — the screen hardcoded "Liked songs" as its page title. */}
      <h1 className="mb-4 text-xl font-semibold text-zinc-100">{t('library.title')}</h1>

      {playlists.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-medium text-zinc-400">{t('library.playlists')}</h2>
          <div className="space-y-1">
            {/* ⚠️ A LINHA DEIXOU DE SER UM BOTÃO SÓ, e a razão é estrutural:
                um `<button>` dentro de outro `<button>` é HTML inválido, e o
                navegador desfaz o aninhamento — o ⋮ saía da linha. Então a
                linha vira um contentor com DOIS botões irmãos: abrir (que
                ocupa tudo o que sobra) e o ⋮. */}
            {playlists.map((p) => (
              <div
                key={p.id}
                className={`flex min-h-[48px] items-center gap-1 rounded-xl ${surface.hover}`}
              >
                <button
                  type="button"
                  onClick={() => onOpenPlaylist(p.id)}
                  className={`flex min-h-[48px] min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-3 text-left ${focusRing}`}
                >
                  <span className="truncate text-sm text-zinc-100">{p.name}</span>
                  <span className="shrink-0 text-xs text-zinc-500">{p.count}</span>
                </button>
                {/* ⚠️ RENOMEAR E APAGAR SEM TER DE ENTRAR NA LISTA. Apontado
                    pelo fundador: *"só dá para apagar de dentro da
                    playlist"* — era preciso abrir, carregar no caixote,
                    confirmar, e ser devolvido à Home. */}
                <button
                  type="button"
                  onClick={() => setMenuDe({ id: p.id, name: p.name })}
                  aria-label={`${t('track.more')}: ${p.name}`}
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
                >
                  <MoreVertical size={16} className="text-zinc-400" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-medium text-zinc-400">{t('home.recent')}</h2>
          <div className="space-y-1">
            {recent.slice(0, 10).map((env) => (
              <TrackRow
                key={`recent-${env.id}`}
                envelope={env}
                liked={likedIds.has(env.id)}
                onPlay={(e) => {
                  // A ROW THE LISTENER PICKED FROM A LIST THEY BUILT. Recents
                  // is their own history, so the queue is that history —
                  // finite by request, not a station they never started.
                  void player.playEnvelope(e, {
                    kind: 'user-list',
                    queue: recent.slice(0, 10),
                    startIndex: 0,
                  });
                  onOpenNowPlaying();
                }}
                onEnqueue={player.enqueue}
                onPlayNext={player.playNext}
                onToggleLike={(e) => void toggleLike(e)}
                onAddToPlaylist={addToPlaylist.open}
              />
            ))}
          </div>
        </section>
      )}

      <h2 className="mb-2 text-sm font-medium text-zinc-400">{t('library.liked')}</h2>
      {/*
        PLAY THE WHOLE LIST. Without this, listening to your own library meant
        tapping every track in turn — the one thing a saved list exists to
        avoid. Hidden when empty rather than disabled: a control that cannot do
        anything is noise on a phone.
      */}
      {items.length > 0 && (
        <div className="mb-4 flex gap-2">
          <button
            type="button"
            onClick={() => player.playAll(items)}
            className={`min-h-[44px] px-5 text-sm font-medium text-white ${accent.solid} ${accent.solidHover} ${radius.control} ${focusRing}`}
          >
            {t('player.playAll')}
          </button>
          <button
            type="button"
            onClick={() => player.playAll(items, { shuffle: true })}
            className={`min-h-[44px] px-5 text-sm text-zinc-200 ${surface.raised} ${radius.control} ${focusRing}`}
          >
            {t('player.shuffleAll')}
          </button>
        </div>
      )}
      {loading && <p className="text-sm text-zinc-400">{t('common.loading')}</p>}
      {!loading && !items.length && (
        <p className="rounded-xl bg-zinc-900 p-4 text-sm text-zinc-400">{t('library.empty')}</p>
      )}
      <div className="space-y-1">
        {items.map((env) => (
          <TrackRow
            key={env.id}
            envelope={env}
            liked={likedIds.has(env.id)}
            onPlay={(e) => {
              // Their liked songs — a list they built, so it stays finite.
              void player.playEnvelope(e, {
                kind: 'user-list',
                queue: items,
                startIndex: 0,
              });
              onOpenNowPlaying();
            }}
            onEnqueue={player.enqueue}
                onPlayNext={player.playNext}
            onToggleLike={(e) => void unlike(e)}
            onAddToPlaylist={addToPlaylist.open}
          />
        ))}
      </div>
      {menuDe && (
        <PlaylistMenu id={menuDe.id} name={menuDe.name} onClose={() => setMenuDe(null)} />
      )}
      {addToPlaylist.sheet}

    </div>
  );
}
