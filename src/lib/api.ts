/**
 * The ONE API client for music.hearqa.com.
 *
 * THREE ROUTES ANSWER NOW, and everything else is on the device:
 *
 *     GET /v1/music/queue    a human YouTube playlist -> the queue  (1 search)
 *     GET /v1/music/lyrics   synced lyrics from LRCLIB
 *     POST /v1/voice/*       the wake word and the spoken intent
 *
 * ⚠️ NO IDENTITY, AND THAT IS THE POINT. Every request used to carry a Bearer
 * token because every `/v1/home/*` route spent YouTube search quota — a hard,
 * unpurchasable 100 calls/day shared with paying users — so an anonymous loop
 * could take music down for everybody. One search per station instead of four
 * covers ~97 stations a day instead of ~24, and likes, history and lists moved
 * into IndexedDB, so the account protected nothing the budget does not.
 *
 * The station engine's routes (`/v1/home/stations`, `radio`, `artist`,
 * `playback-failed`, `/v1/prefs/content`) are gone with it — see
 * `decisoes-medidas §4.47`.
 */

import { getAccessTokenOrNull } from './webAuth';
import * as library from './library';
import type { LyricsResponse, MediaEnvelope, PlayResponse, PlaylistMeta } from './types';

/**
 * Where the backend lives. Three routes answer now: the queue, the lyrics and
 * the voice intent — see `hearqa-ai/src/hearqa_ai/music/router.py`.
 *
 * `VITE_AI_BASE` overrides it, which is what makes a local run work: the
 * previous value was the production host hardcoded, so `npm run dev` talked to
 * a deployed server or to nothing at all.
 */
export const AI_BASE =
  (import.meta.env?.VITE_AI_BASE as string | undefined) ??
  // ⚠️ RELATIVE IN DEV, so the Vite proxy in `vite.web.config.ts` serves the
  // API from the same origin and the browser never asks about CORS. The old
  // value was the production host hardcoded, so a local run talked to a
  // deployed server or to nothing.
  (import.meta.env?.DEV ? '' : 'https://ai.hearqa.com');

/**
 * Which i18n key a failed response deserves.
 *
 * Exported so tests exercise the SHIPPED rule rather than a copy of it — a
 * re-implemented classifier in a test passes whatever the real code does.
 */
export function apiErrorKey(_status: number): string {
  // ⚠️ 401 AND 403 NO LONGER HAPPEN. They used to mean "music requires an
  // account", because every `/v1/home/*` route spent YouTube quota shared with
  // paying users. One search per station instead of four removed the reason,
  // and there is no account to be signed out of — so every failure left is an
  // outage, and saying anything more specific would be a guess.
  return 'error.api.unknown';
}

/** The English fallback that pairs with `apiErrorKey`. */
export function apiErrorMessage(_status: number): string {
  return 'Something went wrong. Please try again.';
}

/** Thrown for a non-2xx response. `status` lets callers distinguish
 *  "not signed in" (401) and "not permitted" (403) from a real outage. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /**
     * i18n key for the user-facing wording, with `message` as the English
     * fallback — the same key+fallback shape `PlaybackError` already uses,
     * because this class is also constructed outside React where `t()` cannot
     * be called.
     */
    readonly messageKey: string = 'error.api.unknown',
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** How long any one request may hang before it is abandoned.
 *
 *  Past a slow-but-working mobile round trip, far short of a user deciding the
 *  app is broken. A hung connection never throws on its own — Chrome waits
 *  about five minutes — and every caller here commits its loading state before
 *  awaiting, so without this the spinner simply never stops. */
const REQUEST_TIMEOUT_MS = 15_000;

/** Quanto tempo a MONTAGEM DA PLAYLIST pode levar, por rodada.
 *
 *  Nada a ver com o limite acima, que existe para conexão pendurada. Aqui o
 *  servidor está trabalhando de verdade — lendo o índice, aprofundando um
 *  canal, comprando o que falta — e ninguém está esperando: a música toca
 *  desde o primeiro segundo e a fila cresce por trás.
 *
 *  Um prazo curto aqui não entrega a fila mais tarde; ele a DESCARTA, porque
 *  `refillRadio` trata o abort como falha — e a rodada gasta busca do balde de
 *  ~100/dia, então o que se joga fora foi pago.
 *
 *  DOIS MINUTOS é a regra do produto: "20 assíncronas provavelmente vai passar
 *  de 30 segundos de vez em quando, e isso é normal, até 2 minutos pode". Era
 *  60s, e o teto real era ainda menor — o `origin_read_timeout` do CloudFront
 *  ficava no padrão de 30s e cortava primeiro. Os três prazos da cadeia agora
 *  estão ordenados: Lambda 300s > CloudFront 120s > este.
 *
 *  Continua sendo um TETO para conexão pendurada, não uma expectativa: medido
 *  em produção, p90 = 4,1s. */
const PLAYLIST_TIMEOUT_MS = 120_000;

/**
 * ⚠️ NÃO HÁ MAIS TETO DE FAIXAS, e o que havia era META DE ESFORÇO, não
 * promessa de tamanho.
 *
 * O 20 nasceu no motor antigo, onde a regra era *"precisa ser sempre 20, ele
 * precisa procurar e achar até fechar as 20"* — porque achar música que
 * correspondesse ao pedido era DIFÍCIL. O cliente perseguia esse número rodada
 * após rodada contra `/v1/home/radio`. Medido antes dessa perseguição existir:
 * Queen 8, The Cranberries 8, John Lennon 9.
 *
 * Uma playlist humana não tem esse problema. MEDIDO contra a rota nova:
 *
 *     anos 80       95 faixas        classic rock  92
 *     enka          75               fado          65
 *     sertanejo     49
 *
 * Cortar em 20 jogava fora 75 faixas de "anos 80" — já buscadas, já filtradas
 * por duração, já distintas, e já PAGAS: a busca do YouTube custou o mesmo.
 * Era eu copiando um número que servia a outro motor.
 *
 * O que decide o tamanho agora é a playlist que alguém montou, que é a fonte
 * inteira do produto.
 */

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs?: number,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body) headers.set('Content-Type', 'application/json');

  const token = await getAccessTokenOrNull();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  // A HANG MUST NOT LAST FOREVER.
  //
  // There was no timeout anywhere in this file, and a hung TCP connection —
  // a captive portal, a tablet roaming between access points — never throws.
  // Chrome's own default is around five minutes, and every caller here
  // commits its loading state BEFORE awaiting:
  //
  //   startStation   sets `buffering: true`, so the spinner runs for minutes
  //                  with no way to cancel. The comment there says it fixed
  //                  "a spinner that never stops" for the THROW path — a hang
  //                  never throws, so that fix never covered this.
  //   next()         awaits a refill, so the queue simply stops advancing.
  //   fetchStations  leaves an empty home screen with no error at all.
  //
  // 15s is past a slow-but-working mobile round trip and far short of a user
  // deciding the app is broken. A timeout surfaces as the same offline error
  // a dropped connection does, which is what it looks like to the person.
  //
  // The caller's own signal still wins where one is given (search passes one
  // so a superseded query can be abandoned) — `AbortSignal.any` means the
  // first of either to fire aborts the request.
  //
  // E O PRAZO É POR CHAMADA, porque nem toda espera a mesma coisa. Os 15s são
  // um limite de HANG — ninguém trabalhando do outro lado, alguém olhando um
  // spinner. Montar a playlist é o oposto: trabalho real e longo, com ninguém
  // esperando, porque a música já toca desde o primeiro segundo. Ver
  // `PLAYLIST_TIMEOUT_MS`.
  const timeout = AbortSignal.timeout(timeoutMs ?? REQUEST_TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetch(`${AI_BASE}${path}`, {
      ...init,
      headers,
      credentials: 'include',
      signal,
    });
  } catch (err) {
    // AN ABORT IS NOT AN OUTAGE. This bare `catch` swallowed the DOMException
    // and rethrew everything as "Couldn't reach HearQA" — so a request the APP
    // ITSELF cancelled (a superseded voice command, a superseded search) told
    // the user their connection was broken. Measured on a real device: three
    // such messages in one session, none of them a network fault.
    //
    // Rethrowing the original preserves `name === 'AbortError'`, which is the
    // only reliable way for a caller to tell "I cancelled this" from "the
    // network failed".
    if ((err as Error)?.name === 'AbortError') throw err;
    // Plain-English only — no HTTP codes or acronyms in anything a user reads.
    throw new ApiError(
      "Couldn't reach HearQA. Check your connection.",
      0,
      'error.api.offline',
    );
  }

  if (!res.ok) {
    // The server's `detail` is NOT shown to the user. It used to be rendered
    // verbatim, which broke this file's own promise a few lines above — it
    // carries stack fragments, provider names and HTTP jargon, in English
    // regardless of the user's locale, in an app shipping 8 of them.
    //
    // It is still read, and attached to `.cause` so it reaches the console and
    // any error reporting — diagnostics keep the detail, the user gets a
    // sentence they can act on.
    let detail = '';
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') detail = body.detail;
    } catch {
      /* non-JSON error body */
    }
    // A 401 IS NOT AN OUTAGE — it is an instruction.
    //
    // Music now requires an account (every one of these routes spends YouTube
    // search quota, a hard 100/day shared with paying users). Rendering
    // "Something went wrong. Please try again." for that would be doubly
    // wrong: it hides the real reason, and "try again" is advice that cannot
    // possibly work. 403 is the account-lacks-permission case and needs its
    // own wording for the same reason.
    const err = new ApiError(
      apiErrorMessage(res.status),
      res.status,
      apiErrorKey(res.status),
    );
    if (detail) err.cause = detail;

    // A 401 needs a SIGN-IN SCREEN, not an error message.
    //
    // Announced as an event rather than handled here because this module is
    // framework-free and runs outside React. `App.tsx` listens and opens the
    // sign-in sheet, so every call site gets the right behaviour without each
    // one having to remember to check `.status`.
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('hearqa:signin-required'));
    }
    throw err;
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ── Anonymous-friendly: pure functions of (query, country, lang) ─────────────


/** A track as `/v1/music/queue` returns it. */
interface WireFaixa {
  videoId: string;
  title: string;
  channelTitle: string;
  durationSeconds: number | null;
  /** A capa do vídeo, servida pelo YouTube. Opcional: uma resposta antiga, ou
   *  um vídeo sem miniatura, não a traz — e aí o `Artwork` do cliente cai no
   *  quadrado gerado do id, como fazia para todas até agora. */
  artwork?: string | null;
}

/** One queue row -> the envelope the player already knows how to play. */
function toEnvelope(f: WireFaixa): MediaEnvelope {
  return {
    id: f.videoId,
    kind: 'music',
    adapter: 'youtube',
    title: f.title,
    subtitle: f.channelTitle,
    // ⚠️ THE BARE VIDEO ID, never a watch URL — `src` is documented as "the
    // 11-char videoId for youtube", and `YouTubeAdapter` feeds it straight to
    // the iframe player.
    src: f.videoId,
    durationSeconds: f.durationSeconds,
    // ⚠️ A CAPA DO VÍDEO, que já vinha paga e era deitada fora. O `snippet`
    // que o servidor pede para saber a DURAÇÃO traz as miniaturas na mesma
    // resposta — custo zero de cota — e cinco componentes deste app já
    // desenhavam `envelope.artwork` há tempo, caindo no quadrado de cor
    // gerado do id porque o campo nunca chegava (`decisoes-medidas §4.80`).
    //
    // `|| null` e não `?? null`: uma string vazia do servidor significa "este
    // vídeo não tem miniatura", e deixá-la passar daria um `<img src="">`, que
    // o navegador trata como pedido à PÁGINA ATUAL — um 404 e um ícone
    // quebrado onde o quadrado de cor serviria.
    artwork: f.artwork || null,
    provider: { id: 'youtube', label: 'YouTube' },
  };
}

/**
 * Ask for music. One search, one human playlist, a queue back.
 *
 * ⚠️ THE SIGNATURE IS UNCHANGED ON PURPOSE. Five call sites use this — the
 * search screen, the voice route, the player singleton and two more — and the
 * shape they consume (`PlayResponse`) still fits: the first playable track is
 * the winner and the rest is the queue.
 *
 * What CANNOT happen any more is abstention. `abstained` meant the ranker's
 * top two were within 5% and it withheld a winner rather than guess; there is
 * no ranker, so a request either returns a queue or returns nothing.
 *
 * `country`, `lang`, `alternatives` and `llmAlternatives` are accepted and
 * ignored — they steered the ranker. The playlist search takes the words as
 * typed or spoken, in any language, which is what made it answer "musica pra
 * dormir" and "rock gaucho" at all.
 */
export function searchMusic(
  query: string,
  opts: {
    limit?: number;
    /** Abort a superseded query — a slow first search must not land after a
     *  fast second one and overwrite what the listener is reading. */
    signal?: AbortSignal;
    /** Accepted and ignored; see the note above. Kept so the five call sites
     *  need no edit, and so removing them is a separate, reviewable change. */
    country?: string | null;
    lang?: string | null;
    alternatives?: readonly string[];
    llmAlternatives?: readonly string[];
  } = {},
): Promise<PlayResponse> {
  const qs = `?q=${encodeURIComponent(query)}`;
  return request<{ fila: WireFaixa[]; temOrcamento: boolean }>(
    `/v1/music/queue${qs}`,
    { signal: opts.signal },
    PLAYLIST_TIMEOUT_MS,
  ).then((r) => {
    // `limit` continua sendo respeitado quando alguém o pede de propósito;
    // o que saiu é o teto POR PADRÃO.
    const bruto = r.fila ?? [];
    const items = (opts.limit ? bruto.slice(0, opts.limit) : bruto).map(toEnvelope);
    return {
      // ⚠️ TWO FACTS, TWO MESSAGES: an empty queue means "nothing found" OR
      // "the day's 100 searches are gone", and the listener needs to hear
      // "try something else" in one case and "come back tomorrow" in the other.
      // ⚠️ CHAVES QUE EXISTEM DE VERDADE. Eu inventei `error.api.outOfBudget`
      // e `error.api.noResults` aqui, e NENHUMA das duas estava em locale
      // nenhum — então quem pedisse algo inexistente por voz ouvia o painel
      // mostrar `error.api.noResults` como texto cru.
      //
      // O portão `check-i18n` não pegava isto: ele varre as chamadas de
      // tradução escritas com literal, e estas viajam no campo `message` da
      // resposta até `VoiceStatus`, que as imprime. (E escrever aqui o exemplo
      // da chamada fez o próprio portão acusar o comentário — terceira vez
      // nesta sessão que um comentário vira um falso positivo.)
      message: items.length
        ? ''
        : r.temOrcamento === false
          ? 'search.outOfBudget'
          : 'search.empty',
      // ⚠️ O FATO, AO LADO DA FRASE. Quem precisa DECIDIR (o player, para não
      // dizer "confira a sua rede" com a rede boa) não pode ter de comparar
      // strings de tradução para saber o que aconteceu.
      semOrcamento: r.temOrcamento === false,
      envelope: items[0] ?? null,
      candidates: items,
      // ⚠️ THE WHOLE QUEUE TRAVELS WITH THE WINNER, and leaving it out is why
      // a search played ONE track: `SearchScreen` hands `queue` to
      // `startStation` as its opening batch, and with it empty the player fell
      // through to `fetchRadio` — a route that no longer exists. Measured in
      // the browser: the queue held 1 of the 50 the request returned.
      station: query,
      queue: items.slice(1),
      queueSeed: query,
      queueGenre: true,
    };
  });
}

/**
 * Structured intent read straight from the AUDIO — no transcript in between.
 *
 * Mirrors `hearqa-ai`'s `VoiceIntent`. The field that matters is `artist`: it
 * comes back in the script native to the NAME, so a Brazilian saying "toca
 * Pink Floyd" gets "Pink Floyd" and a Russian saying "включи Pink Floyd" gets
 * "Pink Floyd" too — never a transliteration of either.
 */
export interface VoiceIntent {
  /** Was this addressed to Adi? False for every overheard sentence. */
  addressed: boolean;
  verb: 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'search' | 'favorite' | 'none';
  /** In the name's own script. Empty when none was spoken. */
  artist: string;
  title: string;
  /** Artist and title joined — what to search. Never more than was said. */
  query: string;
  /** Telemetry only. Never used to decide anything. */
  spoken_language: string;
  confidence: number;
  /**
   * The speaker asked for something real that these six verbs cannot express —
   * a question, their documents, what is on TV, the news.
   *
   * DISTINCT FROM `addressed: false`, and the distinction is the whole point.
   * That flag means "nobody was talking to us" — a pocket tap, a television, a
   * conversation across the room. This one means "somebody asked us something
   * we do not have a verb for". They used to collapse into the same answer, so
   * "what does my contract say?" fell through to the music search and looked
   * for those words on YouTube.
   */
  other_request?: boolean;
}

/**
 * Send an utterance and get intent back.
 *
 * WHY AUDIO AND NOT TEXT. A transcript forces ONE language onto the whole
 * sentence, and a music command has two: "toca" is Portuguese, "Pink Floyd" is
 * not any language at all. Measured on a real device, Whisper heard "Adi, toca
 * Raul Seixas" correctly and wrote it in CYRILLIC — a language decision, not a
 * hearing failure. Sending the audio removes the intermediate text that
 * decision corrupts.
 *
 * `locale` may inform the command VERB and nothing else; the server prompt
 * fences it off from names explicitly.
 */
export async function understandVoice(
  audioBase64: string,
  locale: string,
  signal?: AbortSignal,
): Promise<VoiceIntent> {
  // THE RESPONSE IS WRAPPED. `/v1/voice/understand` returns
  // `{intent: {...}, gemini_latency_ms}`, mirroring the video path's latency
  // reporting — NOT a bare intent. Typing it as one made every field read
  // `undefined`, which fails silently in the worst possible way: `addressed`
  // is falsy, so every command is discarded as "not addressed to us" and voice
  // simply does nothing, with no error anywhere. Caught by driving the real
  // handler; a device test would have shown only "nothing happens".
  const res = await request<{ intent: VoiceIntent; gemini_latency_ms?: number }>(
    '/v1/voice/understand',
    {
      method: 'POST',
      signal,
      body: JSON.stringify({ audio_base64: audioBase64, media_type: 'audio/wav', locale }),
    },
  );
  return res.intent;
}

/** What Adi answered for an ask the six transport verbs cannot express. */
export interface VoiceAnswer {
  /** One or two sentences. May be empty when nothing could answer. */
  reply: string;
  /** Envelopes the client must act on — the same shapes the chat surface gets. */
  actions: Array<Record<string, unknown>>;
  toolsUsed: string[];
}

/**
 * Answer a spoken ask that is NOT playback.
 *
 * Called only when `understandVoice` returned `other_request` — so "next",
 * "pause" and "play X" never reach a tool loop and keep the latency and cost
 * that path was measured and tuned for. This is the escalation, not the default.
 *
 * SENDS THE TEXT, NOT THE AUDIO. The utterance has already been read once, by
 * the model that set `other_request`; re-uploading the WAV would pay for the
 * same seconds twice and risk two different readings of one sentence.
 */
export async function askVoice(
  query: string,
  locale: string,
  signal?: AbortSignal,
): Promise<VoiceAnswer> {
  const res = await request<{
    reply?: string;
    actions?: Array<Record<string, unknown>>;
    tools_used?: string[];
  }>('/v1/voice/ask', {
    method: 'POST',
    signal,
    body: JSON.stringify({ query, locale }),
  });
  return {
    reply: res.reply ?? '',
    actions: res.actions ?? [],
    toolsUsed: res.tools_used ?? [],
  };
}

export interface RadioParams {
  seed: string;
  country?: string | null;
  lang?: string | null;
  /** Ids the client already holds (queue + recents) so refills never repeat. */
  exclude?: string[];
  /** Currently-playing artists, so the station drifts through the similarity
   *  graph instead of looping the same seed forever. */
  evolve?: string[];
  /** Refill index — rotates the backend's seed variations. */
  page?: number;
  limit?: number;
  familiarity?: string | null;
  /** True for a TAG (genre/mood/decade); false for an artist/track station. */
  genre?: boolean;
}


/**
 * Note what actually played, in the device's own history.
 *
 * ⚠️ WAS `POST /v1/home/radio/played` — a server-side don't-repeat window for
 * the station engine. The engine is gone and so is the window: a human
 * playlist does not repeat itself, which is the whole reason it replaced the
 * engine (`decisoes-medidas §4.47`). What the write is FOR now is the
 * listener's own "recently played", which is local.
 *
 * Fire-and-forget: a failed write costs a history row, never playback.
 */
export function recordPlayed(items: MediaEnvelope[]): void {
  for (const env of items) void library.notePlayed(env).catch(() => {});
}


/**
 * ⚠️ `disponivel` VIAJA JUNTO. Sem ele o painel não distingue "não tem letra"
 * de "não deu para perguntar", e dizer o primeiro quando é o segundo faz a
 * pessoa desistir de uma música que TEM letra (`decisoes-medidas §4.70`).
 */
export function fetchLyrics(
  artist: string,
  title: string,
  // The length of the recording actually playing. LRCLIB stores several synced
  // versions per song with different timings; without this the server cannot
  // tell which one fits and the words drift. 0 = unknown.
  durationSeconds = 0,
): Promise<LyricsResponse> {
  const qs =
    `?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}` +
    (durationSeconds > 0 ? `&duration=${Math.round(durationSeconds)}` : '');
  // ⚠️ `/v1/music/lyrics`, NÃO `/v1/home/*`. A letra nunca foi código de
  // estação — é um proxy do LRCLIB — e viver sob o prefixo do motor a punha na
  // mira de qualquer varredura que apagasse o motor por prefixo de rota.
  return request<LyricsResponse>(`/v1/music/lyrics${qs}`);
}


// ── Requires sign-in: reads/writes durable per-user state ────────────────────


/**
 * THE LIBRARY IS LOCAL NOW — these eight wrappers keep their signatures and
 * read `lib/library.ts` instead of `/v1/home/*`. The shapes are unchanged on
 * purpose: `sessionStore` and every screen call them exactly as before, so the
 * login could be removed without touching a single consumer.
 *
 * Likes, history and lists were server rows behind an account, and the account
 * existed to protect the YouTube search quota. One search per station instead
 * of four covers ~97 stations a day instead of ~24, so the account protected
 * nothing the budget does not.
 */

export async function fetchLiked(): Promise<{ items: MediaEnvelope[] }> {
  return { items: await library.likedItems() };
}

export async function toggleLiked(env: MediaEnvelope): Promise<{ liked: boolean }> {
  const { likedItems, setLiked } = library;
  const jaCurtida = (await likedItems()).some((e) => e.id === env.id);
  return { liked: await setLiked(env, !jaCurtida) };
}

export async function fetchRecent(): Promise<{ items: MediaEnvelope[] }> {
  return { items: await library.recentItems() };
}

export async function fetchPlaylists(): Promise<{ items: PlaylistMeta[] }> {
  return { items: await library.lists() };
}

export function createPlaylist(
  name: string,
  items: MediaEnvelope[] = [],
): Promise<PlaylistMeta | null> {
  return library.createList(name, items);
}

export function fetchPlaylist(
  id: string,
): Promise<{ playlist: PlaylistMeta | null; items: MediaEnvelope[] }> {
  return library.listTracks(id);
}

export function addToPlaylist(id: string, items: MediaEnvelope[]): Promise<PlaylistMeta | null> {
  return library.addToList(id, items);
}

export function renamePlaylist(id: string, name: string): Promise<PlaylistMeta | null> {
  return library.renameList(id, name);
}

/** Tira UMA faixa, pela POSIÇÃO — ver `library.removeFromList` para o porquê. */
export function removeFromPlaylist(id: string, pos: number): Promise<PlaylistMeta | null> {
  return library.removeFromList(id, pos);
}

export function reorderPlaylist(
  id: string,
  from: number,
  to: number,
): Promise<PlaylistMeta | null> {
  return library.reorderList(id, from, to);
}

export function deletePlaylist(id: string): Promise<{ ok: boolean }> {
  return library.deleteList(id);
}


