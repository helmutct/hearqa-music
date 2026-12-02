/**
 * Wire types for music.hearqa.com.
 *
 * These MIRROR the backend's `hearqa_ai/home/schemas.py` field-for-field. That
 * is deliberate: the previous `Track` type diverged from the wire and carried a
 * `youtubeId` field that the client stuffed a *search phrase* into when it
 * didn't know the real id — which is what forced the whole fragile
 * resolve-then-guess cascade at playback time. A `MediaEnvelope.src` is always
 * a real, playable id/URL because the backend ranker resolved it.
 */

/** What a result is. The music app only ever asks for `music`, but the wire
 *  type is shared with the Home pipeline that serves six other kinds. */
export type MediaKind =
  | 'music'
  | 'podcast'
  | 'audiobook'
  | 'movie'
  | 'tv'
  | 'live_tv'
  | 'sports';

/** Which playback engine handles this envelope. */
export type AdapterKind = 'youtube' | 'direct' | 'hls' | 'dash';

/**
 * Where a track can play, and therefore whether it survives backgrounding.
 *
 * This is THE product-defining distinction in the app:
 *
 *  - `embed`  — a YouTube iframe. Plays only while the app is in the
 *               foreground. YouTube's Terms of Service forbid background /
 *               audio-only playback of embedded content and forbid extracting
 *               stream URLs, so this is a hard ceiling, not a bug to fix.
 *  - `stream` — a direct audio URL we are licensed to play (Jamendo /
 *               Internet Archive / LibriVox). Can be handed to a native
 *               MediaSessionService for true lock-screen playback.
 *
 * Never infer a tier from anything but the adapter, and never let an `embed`
 * envelope reach the native engine — see `selectAdapter`.
 */
export type PlaybackTier = 'embed' | 'stream';

export interface ProviderRef {
  id: string;
  label: string;
}

/** One playable result. The single currency of the whole app. */
export interface MediaEnvelope {
  id: string;
  kind: MediaKind;
  adapter: AdapterKind;
  title: string;
  /** Artist / channel. */
  subtitle?: string | null;
  artwork?: string | null;
  /** For `youtube` this is the 11-char videoId; otherwise the stream URL. */
  src: string;
  /** Real duration from the backend's YouTube `videos.list` enrichment.
   *  `null` means genuinely unknown — never substitute a made-up default; the
   *  old app's hardcoded 240s is exactly why every track "ended" at 4:00. */
  durationSeconds?: number | null;
  isLive?: boolean;
  provider: ProviderRef;
  /** Human-readable rationale for the result badge ("Official channel"). */
  reason?: string | null;
  /**
   * What KIND of upload this is, from the backend's `_classify_version`.
   *
   * `'official_video'` means a real music video — worth SHOWING, where the
   * other values ('lyric_video', 'official_audio', 'audio_only', 'unknown')
   * are a still image with sound and are better served by the artwork card.
   * Measured over the stored catalogue, ~7% are official videos.
   *
   * Optional and advisory: absent (every row cached before the field existed)
   * means "treat it as audio", which is the behaviour everywhere today.
   */
  version?: string | null;
}

/** Does this envelope have a real video worth showing instead of artwork? */
export function isOfficialVideo(envelope: Pick<MediaEnvelope, 'version'>): boolean {
  return envelope.version === 'official_video';
}

/**
 * VAI MONTAR UM IFRAME DE VÍDEO NESTA FAIXA?
 *
 * Diferente de `isOfficialVideo`, e a diferença é entre um RÓTULO e um FATO.
 *
 * O QUE FOI MEDIDO, na tabela de produção
 * =======================================
 * `version` — o rótulo — estava ausente em **6.102 de 6.102** linhas do
 * índice, porque o allowlist de escrita nunca o copiava. Corrigido no backend,
 * mas corrigir só reclassifica os títulos, e a classificação lê convenções que
 * a maioria dos títulos não tem: **87% dos 9.830 candidatos dão `unknown`**.
 * "Chitãozinho & Xororó - Evidências" é um clipe da VEVO e cai nesses 87%.
 *
 * Então o rótulo NUNCA vai decidir bem a forma da moldura. E não precisa: se o
 * adapter é `youtube`, um iframe 16:9 vai aparecer ali — isso não é uma opinião
 * sobre o conteúdo, é o que a página vai conter. Era essa a origem das tarjas
 * pretas que o fundador viu: vídeo 16:9 servido numa caixa quadrada.
 *
 * `isOfficialVideo` continua existindo e continua certo para a pergunta DELE —
 * "vale a pena MOSTRAR isto?" — que é sobre conteúdo. Esta responde outra:
 * "que forma tem a caixa?".
 */
export function mountsVideoFrame(
  envelope: Pick<MediaEnvelope, 'adapter'>,
): boolean {
  return envelope.adapter === 'youtube';
}

/** Whether an envelope can play in the background. */
export function tierOf(envelope: Pick<MediaEnvelope, 'adapter'>): PlaybackTier {
  return envelope.adapter === 'youtube' ? 'embed' : 'stream';
}

/** A home-page shelf. Carries a SEED, never tracks — tracks are always ranked
 *  live by the backend, so a shelf can't go stale or reference a dead video. */
export interface Station {
  /** Which of the requested countries this station was placed under, set by
   *  the server. `null`/absent for universal shelves. Not derivable here: a
   *  station's own `countries` list can name six markets. */
  market?: string | null;
  id: string;
  /** i18n key, not a display string — the client owns language. */
  labelKey: string;
  seed: string;
  genre: boolean;
  group: 'genre' | 'rock' | 'metal' | 'mood' | 'decade' | 'regional';
  familiarity?: string | null;
  countries: string[];
}

export interface StationsResponse {
  items: Station[];
  lang?: string | null;
  /** Every market that HAS regional shelves — the country picker's candidate
   *  list. Served rather than hardcoded here so the two can never disagree
   *  about which countries are worth offering. */
  markets?: string[];
}

export interface PlayResponse {
  /**
   * ⚠️ UMA CHAVE DE TRADUÇÃO, NÃO UMA FRASE — e isso já vazou para a tela.
   *
   * Relatado pelo fundador ao pedir "anos 80": a letra crua `search.outOfBudget`
   * apareceu no painel. O `VoiceOverlay` imprime este campo directamente
   * (`{notice}`), e o `SearchScreen` ignorava-o e usava a sua própria frase.
   *
   * Quem renderizar isto TEM de traduzir. O portão `check-i18n` não apanha:
   * ele varre chamadas de tradução escritas com literal, e estas chaves viajam
   * dentro de um campo de dados.
   *
   * ⚠️ E escrever aqui o exemplo da chamada fez o próprio portão acusar o
   * comentário — quarta vez nesta base que um comentário vira falso positivo,
   * e `api.ts` já registra a mesma armadilha.
   */
  message: string;
  /**
   * A cota de buscas do dia acabou?
   *
   * ⚠️ UM FATO SEPARADO, NÃO UMA FRASE. Ele vivia apenas codificado dentro de
   * `message`, então quem precisasse DECIDIR (e não só mostrar) tinha de
   * comparar strings de tradução. `startStation` precisa dele para dizer "a
   * cota acabou" em vez de "confira a sua rede", que é o que dizia.
   *
   * É o mesmo colapso de três estados que a rota já desfez com `temOrcamento`
   * (`decisoes-medidas §4.70`) e o painel de letra com `disponivel`.
   */
  semOrcamento?: boolean;
  envelope?: MediaEnvelope | null;
  /** Populated instead of `envelope` when the ranker's top two results were
   *  within 5% — the user disambiguates rather than us guessing. */
  candidates: MediaEnvelope[];
  /** Non-empty when the query named a VIBE (genre / mood / era) rather than a
   *  thing — carries the seed to start a station with.
   *
   *  A genre has no single right answer, and answering it like a title is how
   *  "samba" returned a Romanian pop song while the station engine returned
   *  Alcione, Arlindo Cruz and Cartola for the same word. `envelope` is still
   *  populated, so ignoring this field keeps the old behaviour. */
  station?: string;
  /** The server DECLINED to pick, rather than finding nothing.
   *
   *  When set, `candidates` holds up to 3 genuinely DIFFERENT songs and
   *  nothing should play until the user taps one. Never substitute
   *  `candidates[0]` for a winner here — the server withheld one precisely
   *  because it was not confident. */
  abstained?: boolean;
  /** What plays AFTER `envelope`, in order — the up-next list.
   *
   *  NOT `candidates`. That field is a QUESTION ("did you mean one of
   *  these?"); this is the ANSWER's continuation.
   *
   *  WHY THE SERVER SENDS IT NOW. Every queue used to be built here, by a
   *  second un-awaited request that four of five play call-sites never made —
   *  so playing anything often produced a queue of ONE and silence after the
   *  first track, repeatedly "fixed" and repeatedly back. Built by the station
   *  engine, so it is judged, fame-ordered and shuffled within quality bands;
   *  the client cannot produce that and should not try.
   *
   *  Optional because an older server does not send it: the client falls back
   *  to deriving one, which is the pre-existing path kept as a safety net. */
  queue?: MediaEnvelope[];
  /** What `queue` was built from, so a refill knows its station without
   *  re-deriving the seed from a subtitle (an empty artist used to mean no
   *  queue at all). */
  queueSeed?: string;
  /** True when `queueSeed` names a TAG rather than an artist, so page 2 of the
   *  refill uses the same engine page 1 did. */
  queueGenre?: boolean;
}

export interface RadioResponse {
  items: MediaEnvelope[];
}

export interface ArtistResponse {
  name: string;
  tracks: MediaEnvelope[];
  /** Related artist NAMES; tapping one starts a new station. */
  related: string[];
}

export interface LyricsLine {
  time: number;
  text: string;
}

export interface LyricsResponse {
  found: boolean;
  synced: LyricsLine[];
  plain: string;
  /**
   * O LRCLIB RESPONDEU? Três estados, não dois:
   *
   *     found=true                     tem letra
   *     found=false, disponivel=true   respondeu: não há letra
   *     found=false, disponivel=false  não deu para perguntar — tente de novo
   *
   * ⚠️ O SERVIDOR SEMPRE MANDOU ISTO e o cliente nunca leu, então uma recusa
   * temporária era pintada como ausência permanente — o dano que
   * `LyricsUnavailable` foi criado para evitar, reintroduzido na outra ponta.
   *
   * O conserto da RECUPERAÇÃO não é daqui: o 429 é do lrclib.net contra o
   * servidor, e quem espera o `Retry-After` é `_TransporteQueEspera`
   * (`hearqa-ai/docs/decisoes-medidas.md §4.70` — reenviar do navegador foi
   * medido e recuperou zero). O que este campo decide é o que a pessoa LÊ:
   * "esta música não tem letra" é um fato; "não deu para buscar agora" é outro,
   * e dizer o primeiro quando é o segundo é mentir sobre a música.
   */
  disponivel?: boolean;
}

export interface PlaylistMeta {
  id: string;
  name: string;
  count: number;
  updatedAt?: number;
}

/** Convenience accessor — the backend calls the artist `subtitle`. */
export function artistOf(envelope: MediaEnvelope): string {
  return (envelope.subtitle || '').trim();
}
