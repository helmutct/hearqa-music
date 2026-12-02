/**
 * Client-side don't-repeat ring.
 *
 * The backend keeps a durable play history, but this local ring is the second
 * line of defence and the ONLY one that works instantly: it is sent as the
 * `exclude` list on every station refill, so a song can't come back around
 * within a sitting even before the server write lands.
 *
 * Ported from `hearqa-website/src/features/home/rails/recentTracksStore.ts`.
 */

const KEY = 'hearqa-music-recents-v1';

// Roughly a long listening session. Big enough that a station never feels
// repetitive; small enough to stay a cheap request payload.
const CAP = 150;

function read(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function write(ids: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* quota / private mode — non-fatal */
  }
}

/** Ids to exclude from the next station refill. */
export function recentTrackIds(): string[] {
  return read();
}

/** Record a track as heard. Most-recent-first, deduped, capped. */
export function pushRecentTrack(id: string): void {
  if (!id) return;
  const next = [id, ...read().filter((x) => x !== id)].slice(0, CAP);
  write(next);
}

export function clearRecentTracks(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
