/**
 * Identity, preferences and library state.
 *
 * Deliberately SEPARATE from the player singleton. The player emits on every
 * position tick (~4Hz); a combined store would re-render the nav rail four
 * times a second for no reason. This one is event-driven and cold.
 *
 * Boot sequence: paint immediately, then restore the session in the background
 * — a network round-trip to the BFF must never block the first frame.
 *
 * THIS FILE USED TO SAY "signing in only ADDS likes, playlists and
 * cross-device history", and that stopped being true when every `/v1/home/*`
 * route moved to `get_user_sub` (anonymous callers were spending unpurchasable
 * YouTube quota against no account that could be billed or banned). Music now
 * REQUIRES an account.
 *
 * The stale premise had a real cost: screens branched on `!user` as though the
 * signed-out state were an ordinary way to browse, so during the restore a
 * signed-in user was shown the signed-out screen. Use `authPhaseOf` — which
 * distinguishes "we do not know yet" from "there is no session" — rather than
 * testing `user` directly.
 */

import { useSyncExternalStore } from 'react';
import { fetchLiked, fetchPlaylists, toggleLiked } from './api';
import type { MediaEnvelope, PlaylistMeta } from './types';
import type { WebUser } from './webAuth';

export interface SessionSnapshot {
  user: WebUser | null;
  /** True until the first restore attempt settles — lets the UI avoid
   *  flashing a "Sign in" button at someone who IS signed in. */
  authPending: boolean;
  /**
   * Markets whose music this user wants to browse, in display order.
   *
   * A LIST because a person can want music from several places at once. For a
   * signed-in user this mirrors `musicCountries` on their account, so the
   * choice follows them to any device; anonymous users keep it locally.
   */
  countries: string[];
  lang: string | null;
  /** Envelope ids the user has liked, for instant heart state. */
  likedIds: Set<string>;
  playlists: PlaylistMeta[];
}

/**
 * What the UI is allowed to conclude about the session right now.
 *
 * THE BUG THIS EXISTS FOR, reported directly: "i clicked library and asked me
 * to sign in, which doesn't make sense ... of course i signed in to enter it."
 *
 * `LibraryScreen` branched on `if (!user)`, and `user` is null for the whole of
 * `bootSession()` — which awaits a network refresh against the BFF, measured at
 * ~0.45s. So a signed-in user opening Library during that window was shown the
 * signed-out screen. `authPending` was added for exactly this and then never
 * read by anything.
 *
 * A bare boolean is the wrong thing for a screen to branch on, because there
 * are THREE states and `!user` collapses two of them:
 *
 *   restoring  — we do not know yet. Never show a sign-in prompt.
 *   anonymous  — we asked, and there is no session. The prompt is correct.
 *   signedIn   — show the thing they came for.
 *
 * Pure and snapshot-in, so it is testable without React — the same shape as
 * `shouldHoldWakeLock` and `apiErrorKey`.
 */
export type AuthPhase = 'restoring' | 'anonymous' | 'signedIn';

export function authPhaseOf(s: Pick<SessionSnapshot, 'user' | 'authPending'>): AuthPhase {
  if (s.user) return 'signedIn';
  return s.authPending ? 'restoring' : 'anonymous';
}

const PREFS_KEY = 'hearqa-music-user-prefs-v1';

interface StoredPrefs {
  countries: string[];
  lang: string | null;
}

function readPrefs(): StoredPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs> & { country?: string | null };
      // Accept the older single-`country` shape so an existing browser keeps
      // its choice instead of silently resetting to the locale guess.
      const countries = Array.isArray(parsed.countries)
        ? parsed.countries
        : parsed.country
          ? [parsed.country]
          : [];
      return { countries, lang: parsed.lang ?? null };
    }
  } catch {
    /* ignore */
  }
  // Fall back to the browser's own locale/region rather than hardcoding a
  // market — the old app defaulted everyone to Brazil.
  //
  // Only when the locale actually CARRIES a region: `pt-BR` gives BR, but a
  // bare `pt` gives nothing, because guessing that `pt` means Portugal rather
  // than Brazil is exactly the coin-flip that made the old default wrong. An
  // empty list is a valid state — the server returns the universal shelves —
  // and a signed-in user's stored countries overwrite it moments later.
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en';
  const [lang, region] = locale.split('-');
  return { countries: region ? [region.toUpperCase()] : [], lang: lang || null };
}

const initialPrefs = readPrefs();

let state: SessionSnapshot = {
  user: null,
  authPending: true,
  countries: initialPrefs.countries,
  lang: initialPrefs.lang,
  likedIds: new Set(),
  playlists: [],
};

const listeners = new Set<() => void>();

function setState(patch: Partial<SessionSnapshot>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribeSession(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getSessionSnapshot(): SessionSnapshot {
  return state;
}

export function useSession(): SessionSnapshot {
  return useSyncExternalStore(subscribeSession, getSessionSnapshot, getSessionSnapshot);
}


/** Load the signed-in user's library and preferences. No-op when anonymous. */
/**
 * Read the device's library into the store.
 *
 * ⚠️ NO SESSION GATE. This began with `if (!state.user) return;`, because the
 * library was server rows behind a login — so with the account gone it loaded
 * NOTHING and the lists section of the library screen stayed empty while
 * IndexedDB held three lists. Found by opening the app, not by the suite.
 *
 * The market preferences went too: they were `/v1/prefs/content`, a server
 * round trip for the country picker that left with the engine's shelves.
 */
export async function loadLibrary(): Promise<void> {
  const [liked, playlists] = await Promise.allSettled([fetchLiked(), fetchPlaylists()]);
  setState({
    likedIds:
      liked.status === 'fulfilled' ? new Set(liked.value.items.map((e) => e.id)) : state.likedIds,
    playlists: playlists.status === 'fulfilled' ? playlists.value.items : state.playlists,
  });
}

export function markLiked(env: MediaEnvelope, liked: boolean): void {
  const likedIds = new Set(state.likedIds);
  if (liked) likedIds.add(env.id);
  else likedIds.delete(env.id);
  setState({ likedIds });
}

/**
 * Like or unlike a track, from anywhere. Returns the new liked state.
 *
 * ONE IMPLEMENTATION, ON PURPOSE. This logic — optimistic flip, write, revert
 * on failure — lived inside `LibraryScreen`, which was also the only screen
 * that rendered a heart. Adding hearts to Search, Home, Artist, the queue and
 * the player would have meant five copies of it, plus a sixth for the voice
 * "like this song" command.
 *
 * `TrackRow`'s own docstring records where that ends: "the heart on the
 * now-playing screen kept its own separate state that was lost on unmount".
 * The fix then was to put liked state in the store; the fix now is to put the
 * ACTION there too, so a heart cannot disagree with the thing it toggles.
 *
 * Optimistic because a heart that waits for the network reads as broken. The
 * revert is what makes that safe — and it is the half that gets dropped when
 * this is retyped per screen.
 */
/**
 * Re-read the playlist list into the store.
 *
 * Every mutation goes through here rather than patching `state.playlists`
 * locally: the server owns `trackCount` and `updatedAt`, and a client that
 * guesses them drifts the moment two devices are in play.
 */
/**
 * Reler as listas do aparelho, depois de criar ou apagar uma.
 *
 * ⚠️ ISTO ABRIA COM `if (!state.user) return;` e NUNCA RODAVA — não há conta,
 * então `user` é sempre `null`. O fundador viu o efeito: *"deletei uma
 * playlist, mas ela nao desapareceu, tive que dar refresh na pagina pra ela
 * sumir"*. A lista saía do IndexedDB na hora; o que não saía era da MEMÓRIA,
 * e só um recarregamento relia tudo do zero.
 *
 * É o mesmo porteiro que `loadLibrary` tinha, e eu consertei lá sem olhar o
 * irmão ao lado — a armadilha que este projeto registra como *"a mesma
 * decisão em dois lugares"*.
 */
export async function refreshPlaylists(): Promise<void> {
  try {
    const res = await fetchPlaylists();
    setState({ playlists: res.items });
  } catch {
    /* keep what we have — a failed refresh must not empty the list */
  }
}

export async function toggleLike(env: MediaEnvelope): Promise<boolean> {
  const next = !state.likedIds.has(env.id);
  markLiked(env, next);
  try {
    await toggleLiked(env);
    return next;
  } catch {
    markLiked(env, !next);
    return !next;
  }
}


