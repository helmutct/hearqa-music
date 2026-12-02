/**
 * syncOffset — the platform's learned per-recording lyric offset.
 *
 * WHY THIS EXISTS IN THE MUSIC APP TOO
 * ====================================
 * The karaoke stage has fetched, applied, nudged and reported these offsets
 * since the sync work. The music surfaces render the SAME LRCLIB cue sheets
 * against the SAME YouTube uploads, so they inherit the same defect: cues are
 * anchored to one master recording, and uploads of that recording pad or trim
 * the lead-in differently (measured spreads of 40s to 198s across uploads of a
 * single title).
 *
 * An offset is a property of the RECORDING, not of a room — so a correction a
 * karaoke party already made applies here for free, under the same key
 * (`videoId`, which is the envelope's `src`). No new storage, no new endpoint.
 *
 * THE SIGN
 * ========
 * `sync_store.py`: "if a particular upload's audio starts 4.5s LATER than its
 * lyric set says". A positive offset means the words must arrive later —
 * equivalently, cues are compared against a position rolled BACK by the offset.
 * Getting this backwards DOUBLES the drift instead of removing it, and is
 * invisible in review because both directions typecheck identically. Pinned by
 * `syncOffset.test.ts`.
 */

// ⚠️ A MESMA BASE DO `api.ts`, e não uma segunda cópia. Esta era
// `'https://ai.hearqa.com'` cravada — o host de produção, que está morto —
// então a correção de sincronia falhava em silêncio no desenvolvimento e
// apontava para lugar nenhum em qualquer outro ambiente.
import { AI_BASE } from './api';

/** Matches the server's clamp (`sync_store._clamp`). A cue sheet off by more
 *  than half a minute is the WRONG cue sheet, not a nudge-able one. */
const MAX_OFFSET_SECONDS = 30;

export function clampOffset(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return Math.max(-MAX_OFFSET_SECONDS, Math.min(MAX_OFFSET_SECONDS, seconds));
}

/** The position to compare cue timestamps against. */
export function correctedPosition(positionSeconds: number, offsetSeconds: number): number {
  if (!Number.isFinite(positionSeconds)) return 0;
  return positionSeconds - clampOffset(offsetSeconds);
}

/**
 * The learned offset for a recording, or 0.
 *
 * Unauthenticated on purpose — the endpoint serves global catalogue data, not
 * user data, so a signed-out listener gets the correction too. Never throws: an
 * unreachable store degrades to "no correction", exactly as it does on the TV.
 */
export async function fetchSyncOffset(videoId: string): Promise<number> {
  const id = videoId.trim();
  if (!id) return 0;
  try {
    const res = await fetch(
      `${AI_BASE}/v1/party/sync-offset?videoId=${encodeURIComponent(id)}`,
    );
    if (!res.ok) return 0;
    const body = (await res.json()) as { offsetSeconds?: number };
    const raw = body?.offsetSeconds;
    return typeof raw === 'number' ? clampOffset(raw) : 0;
  } catch {
    return 0;
  }
}
