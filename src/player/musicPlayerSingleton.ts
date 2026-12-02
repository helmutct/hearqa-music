/**
 * The music player. A module singleton, deliberately OUTSIDE React.
 *
 * WHY NOT REACT STATE / CONTEXT / A STORE LIBRARY
 * ===============================================
 * The website player carries a comment recording the incident that produced
 * this design: a React Provider remounted and killed audio mid-track. For a
 * music app, the player outliving every remount is not a nicety — it IS the
 * product. A module-level object cannot be remounted. Spotify Web does the
 * same. Zustand would add a dependency for what ~40 lines of subscribe/emit
 * already does, and would not survive a Provider remount either.
 *
 * Components read it through `useSyncExternalStore` (see `react/useMusicPlayer`),
 * which is also what deletes the old app's 9-to-14-prop drilling: any component
 * can subscribe directly instead of being handed state from `App.tsx`.
 *
 * Ported from `hearqa-website/src/features/home/player/homePlayerSingleton.ts`,
 * keeping the parts that were expensively learned:
 *   - `playGen` stale-build guard, so two fast skips can't leave two engines
 *     alive both playing (the single hardest bug in an async-adapter player).
 *   - `toggle()` reading OUR state, not `media.paused` — for YouTube the host
 *     element is a dummy whose `paused` is always true, so a naive toggle
 *     would never pause.
 *   - Radio refill with an `epoch` guard and an `inflight` join, so a batch
 *     resolving after a station switch can't contaminate the new station and
 *     concurrent triggers don't stack.
 *   - Error → next-candidate → skip ladder, so one dead video can't wedge a
 *     station.
 *   - Session persistence with a bounded queue slice and a 24h expiry.
 */

import { recordPlayed, searchMusic } from '../lib/api';
import { diagError } from '../lib/diag';
import type { MediaEnvelope, PlaybackTier } from '../lib/types';
import { tierOf } from '../lib/types';
import { onNativeRemoteCommand } from './adapters/NativeAudioAdapter';
import {
  abandonAudioFocus,
  ensureNotificationPermission,
  onAudioFocusChange,
} from './adapters/audioFocusBridge';
import { focusAction, nextFocusState, type FocusState } from './audioFocus';
import { BUFFER_STALL_MS, shouldEscalate } from './bufferWatchdog';
import { ehLoop, novoEstado, type EstadoDoLoop } from './loopWatchdog';
import {
  applyMediaSessionMetadata,
  attachMediaSessionHandlers,
  detachMediaSessionHandlers,
  syncPositionState,
} from './mediaSession';
import { autoplayBlockedError, stationEmptyError } from './playbackError';
import { recoveryFor, replacementFor } from './recovery';
import type { PlaybackError } from './playbackError';
import type { PlayerHandle } from './PlayerHandle';
import { readPlayerPrefs, writePlayerPrefs, type RepeatMode } from './playerPrefs';
import {
  dedupeIntoQueue,
  endOfQueueOutcome,
  nextIndexFor,
  planQueue,
  type QueueSource,
  type QueueState,
} from './queueLogic';
import { pushRecentTrack, recentTrackIds } from './recentTracks';
import { shuffleOf } from './shuffle';
import { indexOfPlaying } from './queueEdits';
import { selectAdapter } from './selectAdapter';

export interface MusicPlayerSnapshot {
  envelope: MediaEnvelope | null;
  queue: MediaEnvelope[];
  /** Index of `envelope` within `queue`, or -1 when playing outside a queue. */
  queueIndex: number;
  station: { seed: string; genre: boolean } | null;
  playing: boolean;
  buffering: boolean;
  ready: boolean;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  repeatMode: RepeatMode;
  shuffle: boolean;
  /** Whether the CURRENT track can play with the screen off. */
  tier: PlaybackTier | null;
  error: PlaybackError | null;
  /** A station batch is in flight — more tracks are on the way.
   *
   *  WHY THE UI NEEDS THIS. The server answers a play from its stores, which
   *  is fast and deliberately narrow: `_CATALOGUE_MAX_SHARE` reserves most of
   *  a batch for NEIGHBOURS, and those only come from a provider fan-out that
   *  takes 19-63 seconds. So a queue legitimately arrives short and grows
   *  while the first song plays.
   *
   *  Without a signal, that reads as broken. Six tracks with nothing else
   *  showing looks like the app found six and stopped — which is exactly the
   *  "it plays one song and stops" complaint, in a milder form. A queue that
   *  says "finding more" is the same queue with an explanation. */
  loadingMore: boolean;
  /** O servidor RECUSOU escolher e ofereceu opções — nada toca até alguém tocar
   *  numa delas.
   *
   *  ⚠️ NÃO É UM ERRO, e tratá-lo como um foi o defeito. `abstained` significa
   *  "não tenho certeza, escolha você": a resposta traz até três músicas de
   *  verdade. `SearchScreen` já honrava isso (`setAmbiguous`); o caminho da
   *  estação não olhava e mostrava "Couldn't start that station" por cima de
   *  três escolhas prontas. */
  escolhas: MediaEnvelope[];
}

const prefs = readPlayerPrefs();

const DEFAULT_STATE: MusicPlayerSnapshot = {
  envelope: null,
  escolhas: [],
  queue: [],
  queueIndex: -1,
  station: null,
  playing: false,
  buffering: false,
  ready: false,
  positionSeconds: 0,
  durationSeconds: 0,
  volume: prefs.volume,
  muted: prefs.muted,
  repeatMode: prefs.repeatMode,
  shuffle: prefs.shuffle,
  tier: null,
  error: null,
  loadingMore: false,
};

// Bounded so an endless station can't grow the back-stack without limit.
const HISTORY_CAP = 50;

// Bounded so a self-refilling queue can't blow the ~5MB localStorage quota.
const PERSIST_QUEUE_CAP = 50;

const SESSION_KEY = 'hearqa-music-session-v1';
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PERSIST_THROTTLE_MS = 3000;

interface Singleton {
  state: MusicPlayerSnapshot;
  listeners: Set<() => void>;
  media: HTMLAudioElement | null;
  handle: PlayerHandle | null;
  /** Pico de posição da reprodução atual — ver `loopWatchdog`. */
  loop: EstadoDoLoop | null;
  /** Monotonic build counter. Every async adapter build captures it and
   *  discards itself if another play started meanwhile. */
  playGen: number;
  /** The search query that produced the current track, when it came from
   *  one. Lets a permanent playback failure tell the server WHICH stored
   *  resolution went bad — without it the server would have to guess, and
   *  a wrong guess evicts a good entry. Null for station and playlist
   *  tracks, which were never resolved from a query. */
  fromQuery: string | null;
  history: MediaEnvelope[];
  radio: {
    seed: string;
    genre: boolean;
    country: string | null;
    lang: string | null;
    familiarity: string | null;
    page: number;
    /** Bumped on every station switch; a refill resolving late compares
     *  against it and drops its batch rather than polluting the new station. */
    epoch: number;
    /** Concurrent refill triggers JOIN this promise instead of stacking. */
    inflight: Promise<void> | null;
    /** Set when the last refill THREW (network / backend down), as opposed to
     *  returning an empty batch. Lets `next()` say why the music stopped
     *  instead of just going quiet. */
    refillFailed?: boolean;
  } | null;
  lastPersistMs: number;
}

const G: Singleton = {
  loop: null,
  state: { ...DEFAULT_STATE },
  listeners: new Set(),
  media: null,
  handle: null,
  playGen: 0,
  fromQuery: null,
  history: [],
  radio: null,
  lastPersistMs: 0,
};

// ── Store plumbing ───────────────────────────────────────────────────────────

function emit(): void {
  for (const fn of G.listeners) fn();
}

function setState(patch: Partial<MusicPlayerSnapshot>): void {
  G.state = { ...G.state, ...patch };
  emit();
  maybePersist();
}

export function subscribe(fn: () => void): () => void {
  G.listeners.add(fn);
  return () => G.listeners.delete(fn);
}

export function getSnapshot(): MusicPlayerSnapshot {
  return G.state;
}

// ── Host element ─────────────────────────────────────────────────────────────

/**
 * The host `<audio>` lives on `document.body`, never inside a React tree.
 * That is the whole point of the singleton: React can remount freely and the
 * element (and its audio) is untouched.
 */
function ensureMedia(): HTMLAudioElement {
  if (G.media) return G.media;
  const el = document.createElement('audio');
  el.setAttribute('data-hearqa-music', '');
  el.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none;';
  el.crossOrigin = 'anonymous';
  el.volume = G.state.volume;
  el.muted = G.state.muted;
  document.body.appendChild(el);
  G.media = el;
  return el;
}

// ── Session persistence ──────────────────────────────────────────────────────

interface SavedSession {
  envelope: MediaEnvelope;
  positionSeconds: number;
  queue: MediaEnvelope[];
  station: { seed: string; genre: boolean } | null;
  /**
   * How the station was ROUTED, kept apart from `station` because that shape is
   * also the public snapshot the UI renders and does not need these.
   *
   * Without them a restored station silently changed character: `restore()`
   * rebuilt `G.radio` with `country: null, lang: null, familiarity: null`, so a
   * Sertanejo station started in pt-BR came back after an app restart searching
   * an unbiased (effectively English) catalogue. The station kept its NAME,
   * which is what made it hard to see — it was still "Sertanejo", just no
   * longer Brazilian.
   */
  radio: {
    country: string | null;
    lang: string | null;
    familiarity: string | null;
  } | null;
  savedAt: number;
}

function maybePersist(): void {
  const now = Date.now();
  if (now - G.lastPersistMs < PERSIST_THROTTLE_MS) return;
  G.lastPersistMs = now;
  persistNow();
}

/** Write immediately — used on pagehide / app-pause, where a throttled write
 *  would simply never happen. */
export function persistNow(): void {
  const { envelope, positionSeconds, queue, station } = G.state;
  try {
    if (!envelope) {
      window.localStorage.removeItem(SESSION_KEY);
      return;
    }
    const payload: SavedSession = {
      envelope,
      positionSeconds,
      queue: queue.slice(0, PERSIST_QUEUE_CAP),
      station,
      // Read from `G.radio`, not `G.state`: the routing lives on the radio
      // handle and never reaches the public snapshot.
      radio: G.radio
        ? {
            country: G.radio.country,
            lang: G.radio.lang,
            familiarity: G.radio.familiarity,
          }
        : null,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    /* quota / private mode — non-fatal */
  }
}

/**
 * Restore the last session's track, position and queue WITHOUT auto-playing.
 * Auto-resuming audio on launch is hostile; the user presses play, and the
 * stored position is then handed to the adapter as a start offset.
 */
export function restoreSession(): void {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as SavedSession;
    if (!saved?.envelope || Date.now() - saved.savedAt > SESSION_MAX_AGE_MS) {
      window.localStorage.removeItem(SESSION_KEY);
      return;
    }
    const queue = Array.isArray(saved.queue) ? saved.queue : [];
    setState({
      envelope: saved.envelope,
      queue,
      queueIndex: queue.findIndex((e) => e.id === saved.envelope.id),
      positionSeconds: saved.positionSeconds || 0,
      durationSeconds: saved.envelope.durationSeconds ?? 0,
      station: saved.station ?? null,
      tier: tierOf(saved.envelope),
      ready: true,
      playing: false,
    });
    if (saved.station) {
      G.radio = {
        seed: saved.station.seed,
        genre: saved.station.genre,
        // Restored from the saved session. These were hardcoded to null, which
        // meant a station kept its name but lost its market after a restart —
        // a pt-BR Sertanejo station came back searching an English catalogue.
        // `?? null` covers sessions written before `radio` was persisted.
        country: saved.radio?.country ?? null,
        lang: saved.radio?.lang ?? null,
        familiarity: saved.radio?.familiarity ?? null,
        page: 0,
        epoch: 0,
        inflight: null,
      };
    }
  } catch {
    /* corrupt payload — start clean */
  }
}

// ── Playback ─────────────────────────────────────────────────────────────────

/** Play one envelope. `keepQueue` preserves the station/queue context (used by
 *  queue advance); a bare call from search clears it.
 *
 *  `queueSource` IS REQUIRED, and that is the whole point.
 *
 *  It used to be two optional fields — `siblings` and `source` — and four of
 *  the five play call-sites passed neither: `ArtistScreen`, both
 *  `LibraryScreen` rows and `PlaylistScreen` all called `playEnvelope(env)`
 *  bare. Forgetting was not a type error and broke no test; it produced a
 *  queue of one and silence after the first track, which is why the same bug
 *  was reported and fixed repeatedly and every new screen re-opened it.
 *
 *  Required and non-defaultable, a future screen cannot forget: it will not
 *  compile. See `QueueSource` for the three variants and why even the laziest
 *  one (`derive`) still produces a full queue. */
/**
 * Play a track that is ALREADY IN THE QUEUE — advance, back, resume, repeat.
 *
 * These callers are not building a queue; they are moving within one, so
 * demanding a `QueueSource` from them would be noise that teaches the next
 * reader the wrong thing. `keepQueue` is implied and the source is ignored.
 *
 * Kept separate from `playEnvelope` so the required parameter there stays
 * meaningful: every call that DOES start something must still say where its
 * queue came from.
 */
export function playFromQueue(
  envelope: MediaEnvelope,
  opts: { startAt?: number; autoContinue?: boolean } = {},
): Promise<void> {
  return playEnvelope(
    envelope,
    // Never read — `keepQueue` returns before `planQueue` runs.
    { kind: 'derive', seed: '', genre: false },
    { ...opts, keepQueue: true },
  );
}

export async function playEnvelope(
  envelope: MediaEnvelope,
  queueSource: QueueSource,
  opts: {
    keepQueue?: boolean;
    startAt?: number;
    fromQuery?: string;
    /** The market the results were found in. Carried into the continuation
     *  station so a pt-BR search does not drift into an English catalogue
     *  after the first track. */
    country?: string | null;
    lang?: string | null;
    /** True when playback started WITHOUT a gesture on this screen — the app
     *  advanced on the listener's behalf (a track ended, a station refilled),
     *  or a REMOTE told it to (a voice command from Alexa, the phone remote).
     *  A blocked autoplay is invisible on a cold load but ENDS THE SESSION in
     *  all of those, so it is the case that has to say so.
     *
     *  The remote case was missed at first and produced the worst symptom of
     *  the three: measured on the device, a voice command reported success,
     *  the app showed "trying another version", and every version was blocked
     *  the same way — because the block is the BROWSER's, not the track's, so
     *  changing track can never fix it. */
    autoContinue?: boolean;
  } = {},
): Promise<void> {
  const gen = ++G.playGen;
  // Remembered so a permanent playback failure can tell the server which
  // stored resolution went bad. Only search results carry this; a track
  // picked from a station or a playlist has no originating query.
  G.fromQuery = opts.fromQuery ?? null;

  if (!opts.keepQueue) {
    G.radio = null;
    // ONE DECISION, MADE IN A PURE FUNCTION. What the queue is, where the
    // played track sits in it, and whether anything still has to be fetched
    // all come from `planQueue` — so the rule is testable without a DOM and
    // the singleton keeps only the effects.
    const plan = planQueue(envelope, queueSource);
    setState({ queue: plan.queue, queueIndex: plan.index, station: null });

    // REGISTER THE STATION, so the queue screen can name what is playing.
    //
    // ⚠️ NOTHING IS FETCHED HERE ANY MORE. This used to kick off
    // `fillRadioToTarget` (or `attachContinuation` as a fallback), because the
    // server answered a play from its stores — fast and deliberately narrow,
    // measured at six tracks for Queen — and the client had to grow the queue
    // round after round while the first song played.
    //
    // `/v1/music/queue` returns the whole playlist in one call, so the queue
    // that arrives IS the queue. Registering the seed is all that is left.
    if (queueSource.kind === 'server') {
      setState({ station: { seed: queueSource.seed, genre: queueSource.genre } });
    }
  }

  const media = ensureMedia();
  if (G.handle) {
    try {
      G.handle.destroy();
    } catch {
      /* already gone */
    }
    G.handle = null;
  }

  setState({
    envelope,
    positionSeconds: opts.startAt ?? 0,
    durationSeconds: envelope.durationSeconds ?? 0,
    buffering: true,
    ready: false,
    playing: false,
    error: null,
    tier: tierOf(envelope),
    queueIndex: G.state.queue.findIndex((e) => e.id === envelope.id),
  });

  let handle: PlayerHandle;
  try {
    const factory = selectAdapter(envelope);
    handle = await factory({
      media,
      envelope,
      startAt: opts.startAt,
      onError: (err) => handleError(err, gen),
    });
  } catch {
    handleError({ kind: 'unknown', messageKey: 'error.playback.unknownNext', message: "That didn't play. Trying the next track.", recoverable: true }, gen);
    return;
  }

  // A newer play() started while we were building — discard this handle
  // rather than letting two engines run at once.
  if (G.playGen !== gen) {
    try {
      handle.destroy();
    } catch {
      /* ignore */
    }
    return;
  }

  G.handle = handle;
  // ⚠️ POR REPRODUÇÃO: o pico de posição só faz sentido dentro de UMA faixa.
  const loop: EstadoDoLoop = novoEstado();
  G.loop = loop;
  handle.setVolume(G.state.volume);
  handle.setMuted(G.state.muted);

  handle.onTimeUpdate?.((currentTime, duration) => {
    if (G.playGen !== gen) return;
    setState({ positionSeconds: currentTime, durationSeconds: duration || G.state.durationSeconds });
    if (!handle.ownsMediaSession) syncPositionState(currentTime, duration, G.state.playing);
    // ⚠️ UMA FAIXA QUE REBOBINA SOZINHA ESTÁ EM LOOP — ver `loopWatchdog`.
    //
    // Um Short do YouTube recomeça em vez de terminar, então `ENDED` nunca
    // chega e o ouvinte fica preso. Relatado: a estação de `sertanejo` abriu
    // "Telefone Mudo" num Short de 61s e nunca saiu dele.
    if (ehLoop(loop, currentTime, duration, {
      repeatOne: G.state.repeatMode === 'one',
      agora: Date.now(),
    })) {
      loop.pico = 0;
      void handleEnded();
    }
  });
  handle.onPlayingChange?.((playing) => {
    if (G.playGen !== gen) return;
    setState({ playing, ready: true, buffering: false });
  });
  handle.onBufferingChange?.((buffering) => {
    if (G.playGen !== gen) return;
    setState({ buffering });
    // STALL DETECTION FOR EVERY ENGINE, not just the native one.
    //
    // `NativeAudioPlugin` gives up after 20s of buffering; the YouTube adapter
    // had no timeout at all, so the path nearly every track takes could spin
    // forever while the error→next-candidate ladder sat unused. Keying off
    // `onBufferingChange` here covers all three engines at once instead of
    // leaving the same hole open in the next one added.
    clearStallTimer();
    if (!buffering) return;
    const startedAt = Date.now();
    stallTimer = window.setTimeout(() => {
      // `playGen` guards the whole chain: a timer armed for a track the user
      // has already skipped past must not kill the one now playing.
      if (G.playGen !== gen) return;
      if (!shouldEscalate(startedAt, Date.now())) return;
      handleError(
        {
          kind: 'network',
          messageKey: 'error.playback.stalled',
          message: "That track wouldn't load. Trying the next one.",
          recoverable: true,
        },
        gen,
      );
    }, BUFFER_STALL_MS);
  });
  handle.onEnded?.(() => {
    if (G.playGen !== gen) return;
    void handleEnded();
  });

  // ⚠️ O ADAPTADOR ESTÁ MONTADO, ENTÃO A ESPERA ACABOU — e sem esta linha o
  // botão de play ficava em SPINNER ETERNO com a música tocando. Relatado
  // pelo fundador na primeira vez que o app foi aberto num navegador de
  // verdade: *"funcionou está reproduzindo, mas o botao de play está em
  // spinner eterno"*.
  //
  // A CAUSA: `startStation` publica `buffering: true` antes de montar nada, e
  // NINGUÉM aqui o desliga — o desligamento dependia inteiramente de o YouTube
  // emitir `onPlayingChange` ou `onBufferingChange` DEPOIS de os callbacks
  // acima serem ligados. Quando o iframe chega a PLAYING antes disso, o evento
  // que limparia o estado já passou, e nada mais o emite.
  //
  // E o watchdog de stall não socorre: ele é armado DENTRO de
  // `onBufferingChange`, que nunca rodou — por isso o spinner era eterno em
  // vez de virar "a faixa não carregou" em 25s.
  //
  // Isto não inventa `playing`: só declara que a montagem terminou. Quem diz
  // se o som saiu continua sendo o adaptador.
  if (G.state.buffering) setState({ buffering: false });

  if (!handle.ownsMediaSession) {
    attachMediaSessionHandlers(controls);
    applyMediaSessionMetadata(envelope);
    // DO NOT TAKE NATIVE FOCUS FOR THE WEBVIEW ENGINE. This was
    // `void requestAudioFocus()` and it silently broke voice playback.
    //
    // MEASURED ON A REAL DEVICE. Chromium requests audio focus ITSELF the
    // moment the YouTube iframe starts playing. Android then revokes the
    // focus our native plugin was holding and delivers
    // `onAudioFocusChange(-1)` = AUDIOFOCUS_LOSS, which `audioFocus.ts`
    // correctly maps to "another app took over — pause". Except the other app
    // was US. Captured in logcat:
    //
    //   requestAudioFocus() from uid 10457 ... org.chromium.content.browser
    //   propagateFocusLossFromGain ... com.hearqa.music.player.AudioFocusP...
    //   dispatching onAudioFocusChange(-1) to ...AudioFocusPlugin
    //
    // So the track loaded, `handle.play()` RESOLVED (no autoplay block — the
    // error path never fired), and then the app paused its own player a
    // fraction of a second later. From the outside: "the auto play didn't
    // happened".
    //
    // The existing comment already had the right principle — two requesters
    // in one process fight over the same stream — it just did not notice that
    // Chromium is the second requester for this engine. It is the one that
    // owns the sound, so it is the one that should own the focus.
    //
    // Native engines (ExoPlayer) are unaffected: they take the `else` branch,
    // where `abandonAudioFocus()` already hands ours back.
  } else {
    // Switching from an iframe track to a native one: hand focus back, or we
    // hold a request for an engine that is no longer playing.
    void abandonAudioFocus();
    // ASK FOR NOTIFICATIONS THE FIRST TIME A NATIVE TRACK PLAYS.
    //
    // This is the only engine whose controls depend on it: on API 33+ no
    // notification means no foreground service and no lock-screen transport.
    // Here rather than at launch, because a prompt with no context is how a
    // permanent denial happens — and a denial costs those controls for good.
    void ensureNotificationPermission();
    // And hand the OS CONTROLS back too. Handlers registered by a previous
    // WebView track stay live otherwise — there was no detach at all — so a
    // lock-screen press could reach both this layer and the native Media3
    // session at once.
    detachMediaSessionHandlers();
  }

  try {
    await handle.play();
    // ⚠️ `play()` RESOLVIDO SIGNIFICA QUE O SOM COMEÇOU — e não dizer isso era
    // o botão mostrando ▶ sobre música tocando. Relatado pelo fundador:
    // *"esta aparecendo o botao com icone de play, mas já esta reproduzindo"*,
    // e reproduzido na tela: Cartola em 0:38 de 3:58, letra acompanhando,
    // botão dizendo Play.
    //
    // A ARMADILHA É A ORDEM, e ela é sutil: `YouTubeAdapter.play()` só resolve
    // quando o player ATINGE `PLAYING` (ver a promessa que ele monta em
    // `play`). Nesse instante o `onStateChange` que anunciaria a transição já
    // disparou — ele roda ANTES, é o que faz a promessa resolver — e nunca
    // mais dispara, porque não há mais mudança. Então `playing` dependia de um
    // evento que, por construção, sempre acontece cedo demais.
    //
    // Ler o estado ao REGISTRAR o callback não basta: ali o vídeo ainda está
    // em UNSTARTED, porque `play()` só é chamado aqui embaixo. O lugar certo
    // é este — depois da confirmação, que é o único momento em que o app sabe
    // que o som saiu.
    setState({ ready: true, playing: true });
  } catch {
    // Autoplay blocked. On a COLD LOAD this is normal and self-explanatory —
    // the user came to press play, the track is loaded, their next tap starts
    // it, and an error banner would be noise.
    //
    // MID-STATION IT IS NOT. `handleEnded -> next -> playEnvelope` is not a
    // user gesture, so a browser that has decided this tab may not autoplay
    // silently ends the listening session: the queue advances, the title
    // changes, and no sound ever comes. That is the founder's report —
    // "when music finishes i guess the next other only starts if i have focus
    // on the window" — and until now nothing distinguished it from a normal
    // cold start, because YouTube's `playVideo()` never rejected at all.
    //
    // `autoContinue` is true exactly when we advanced on the listener's
    // behalf, so it is the honest signal for "tell them why it stopped".
    setState({
      ready: true,
      playing: false,
      buffering: false,
      // `autoplayBlockedError()` rather than an inline object: the KIND is
      // what `recoveryFor` reads, and an inline `kind: 'unknown'` made this
      // look recoverable — so the ladder advanced the queue against a refusal
      // that has nothing to do with the track, failing identically on every
      // one. One constructor, one kind, one meaning.
      ...(opts?.autoContinue ? { error: autoplayBlockedError() } : {}),
    });
  }

  // Feed the don't-repeat window, locally and server-side.
  pushRecentTrack(envelope.id);
  recordPlayed([envelope]);
}

/** The failure ladder: try the next queued track rather than dead-ending. */
function handleError(err: PlaybackError, gen: number): void {
  // Whatever happens next (retry, skip, stop) supersedes the stall timer.
  clearStallTimer();
  if (G.playGen !== gen) return;
  setState({ error: err, buffering: false, playing: false });

  // ⚠️ A DEAD VIDEO IS NO LONGER REPORTED, and there is nowhere to report it
  // to. `reportPlaybackFailure` told the server that a removed, private or
  // embed-blocked video was permanently unplayable, so its TTL-free query ->
  // videoId index would stop serving the dead result to the next person. That
  // index was the engine's; a playlist is read fresh from YouTube every time,
  // and `videos.list` simply does not return a video that no longer exists
  // (`decisoes-medidas §4.47`).
  //
  // THE RECOVERY STAYS — it is what the listener actually experiences. The
  // rules live in `./recovery`; this function owns only the effects.
  const action = recoveryFor(err, {
    queueLength: G.state.queue.length,
    fromQuery: G.fromQuery,
  });
  if (action.kind === 'next') {
    void next();
  } else if (action.kind === 'retry-query') {
    void retryFromQuery(action.query, gen);
  }
}

/**
 * Resolve a spoken query and PLAY it. The remote-control entry point.
 *
 * WHY THIS EXISTS. `App.tsx` handed the receiver `routeToSearch`, so an Alexa
 * "toca Metallica" opened the search screen and stopped there — measured on a
 * real phone: the command arrived (`presence=delivered`), the results appeared,
 * and nothing played. A voice command that renders a list and waits for a tap
 * is the opposite of what "toca" means, and on a television nobody is holding
 * the remote at all.
 *
 * Reuses `searchMusic` + `replacementFor` — the same resolution the retry path
 * uses — so a spoken name becomes a track by exactly one rule.
 *
 * Returns whether something started, so the caller can fall back to showing
 * the search results rather than leaving the listener with silence.
 */
export async function playFromQuery(query: string): Promise<boolean> {
  const q = (query || '').trim();
  if (!q) return false;
  try {
    const res = await searchMusic(q);
    // NEVER SUBSTITUTE A GUESS FOR A WINNER. This was
    // `res.envelope ?? res.candidates?.[0]`, which is exactly what
    // `types.ts` forbids and what `retryFromQuery` below already avoids via
    // `replacementFor`: when the server ABSTAINED it returned three options
    // precisely because it was not confident, and playing the first is the
    // coin flip it refused to make.
    //
    // Amazon's own voice guidance names this as an error — "do not make an
    // assumption and select for them when there's more than one plausible
    // match" — and this is the voice path.
    const pick = (res.abstained ? null : res.envelope) as MediaEnvelope | undefined | null;
    if (!pick) return false;
    await playEnvelope(
      pick,
      // THE SERVER'S QUEUE, when it sent one. `/v1/home/play` now returns the
      // up-next list already judged and ordered, so there is no second round
      // trip and no queue of one while it is in flight.
      res.queue?.length
        ? {
            kind: 'server',
            queue: res.queue,
            seed: res.queueSeed || q,
            genre: Boolean(res.queueGenre),
          }
        : { kind: 'derive', seed: q, genre: false },
      {
        fromQuery: q,
        // NOBODY TOUCHED THIS SCREEN. The command arrived over the control
        // room, so the browser's autoplay policy can refuse it — and the
        // listener is in another room being told by a speaker that music is
        // playing.
        autoContinue: true,
      },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-resolve the query that produced a dead track, and play what comes back.
 *
 * Only reached when there is nothing in the queue to fall back to. Silent on
 * failure by design: `handleError` has already set a user-visible error, and
 * replacing it with a second one would just flicker.
 */
async function retryFromQuery(query: string, gen: number): Promise<void> {
  const deadSrc = G.state.envelope?.src;
  try {
    const res = await searchMusic(query);
    // Another play started while this was in flight — that one wins.
    if (G.playGen !== gen) return;

    // Honours `abstained` (the server declined to pick — never substitute a
    // guess) and never re-plays the id that just died. Both rules live in
    // `./recovery` so they are tested rather than asserted in a comment.
    const replacement = replacementFor(res, deadSrc) as MediaEnvelope | null;
    if (replacement)
      await playEnvelope(
        replacement,
        { kind: 'derive', seed: query, genre: false },
        { fromQuery: query },
      );
  } catch {
    /* the error from handleError still stands */
  }
}

async function handleEnded(): Promise<void> {
  if (G.state.repeatMode === 'one' && G.state.envelope) {
    void playFromQueue(G.state.envelope, { autoContinue: true });
    return;
  }
  await next(true);
}

// ── Queue ────────────────────────────────────────────────────────────────────

function pushHistory(envelope: MediaEnvelope): void {
  G.history.push(envelope);
  if (G.history.length > HISTORY_CAP) G.history.shift();
}

/** Advance to the next track, refilling a station when it runs low. */
export async function next(autoContinue = false): Promise<void> {
  const { envelope } = G.state;
  if (envelope) pushHistory(envelope);

  // The DECISIONS live in `queueLogic` (pure, tested); this function only
  // performs the effects. Both queue bugs fixed this session were decisions —
  // see that module's header.
  const snapshot = (): QueueState => ({
    queue: G.state.queue,
    queueIndex: G.state.queueIndex,
    shuffle: G.state.shuffle,
    repeatMode: G.state.repeatMode,
    hasStation: Boolean(G.radio),
  });

  // `recentTrackIds()` feeds the shuffle bag so a shuffled queue does not
  // replay something the listener just heard. Ids only — a title-based fold
  // here would recreate the client-side identity bug the backend now owns.
  let nextIndex = nextIndexFor(snapshot(), Math.random, recentTrackIds());

  if (nextIndex === null) {
    // ⚠️ NO REFILL. This awaited `refillRadio()` and re-asked, because the
    // queue arrived short and grew round by round. The whole playlist now
    // arrives at once, so reaching the end IS the end — and an honest end is
    // what the founder already chose over a padded one.
    {
      const outcome = endOfQueueOutcome(snapshot(), {
        refillAttempted: false,
        refillFailed: false,
      });

      if (outcome.kind === 'loop') {
        nextIndex = 0;
      } else if (outcome.kind === 'stop') {
        setState({
          playing: false,
          ...(outcome.message
            ? {
                error: {
                  kind: 'unknown' as const,
                  messageKey: outcome.messageKey ?? 'error.playback.unknown',
                  message: outcome.message,
                  recoverable: true,
                },
              }
            : {}),
        });
        return;
      } else {
        // ⚠️ INALCANÇÁVEL DE VERDADE AGORA. Este ramo existia para o `refill`,
        // e o comentário afirmava que ele não chegava aqui — mas chegava, em
        // TODA fila com estação, porque `refillAttempted: false` é o que se
        // passa desde que o refil saiu. O resultado era a música parar em
        // silêncio. `EndOfQueueOutcome` perdeu o `refill`, então o que sobra
        // são `loop` e `stop`, ambos tratados acima.
        setState({ playing: false });
        return;
      }
    }
  }

  const target = G.state.queue[nextIndex];
  if (!target) {
    // THE ONE PATH THAT ESCAPED `endOfQueueOutcome`. Every other way the music
    // can end routes through that module and gets honest copy; this branch set
    // `playing: false` and returned, so the app went quiet with no explanation
    // — the exact failure the module was built to eliminate.
    //
    // Reachable when `nextIndexFor` returns an index the queue no longer has:
    // a refill that resolved against a longer queue, or a station switch that
    // replaced it mid-flight. Rare, but silence is the worst possible symptom
    // because it is indistinguishable from the app simply breaking.
    setState({
      playing: false,
      error: {
        kind: 'unknown',
        messageKey: 'error.station.exhausted',
        message: "That's everything on this station for now — try another.",
        recoverable: false,
      },
    });
    return;
  }
  // `autoContinue` propagates the REASON we are playing this: `next()` is
  // called both by a tap on the skip button and by a track ending. Only the
  // latter needs to explain itself if the browser refuses to autoplay, and
  // `handleEnded` is the only caller that sets it.
  void playFromQueue(target, { autoContinue });

}

/** Spotify's 3-second rule: within the first 3s, go back a track; after that,
 *  restart the current one. */
export function previous(): void {
  if (G.state.positionSeconds > 3 && G.state.envelope) {
    seek(0);
    return;
  }
  const prev = G.history.pop();
  if (prev) {
    void playFromQueue(prev);
    return;
  }
  seek(0);
}

/** Add to the END of the queue. If nothing is playing, start it immediately —
 *  "add a song" on an idle player has to just play.
 *
 *  Without that branch this was a SILENT no-op on a cold app: the queue starts
 *  `[]` with `queueIndex: -1`, so appending built a list nothing would ever
 *  advance. The user taps +, hears nothing, and gets no feedback at all. The
 *  website's player has always handled this (`homePlayerSingleton.ts`); this
 *  app forked before that fix existed. */
/**
 * Play a whole list — a playlist, liked songs, an artist's tracks.
 *
 * WHY THIS IS IN THE SINGLETON and not composed in a screen. The obvious
 * version is `playEnvelope(list[0]); list.slice(1).forEach(enqueue)`, and it is
 * wrong twice over: every `enqueue` is its own `setState`, so one tap emits N
 * updates and re-renders the queue panel and nav N times; and `playEnvelope`
 * without `keepQueue` resets the queue to `[first]`, so the appends race the
 * reset. The queue invariant — `queueIndex` pointing at the playing track —
 * belongs to this module, which is why `queueEdits.ts` exists at all.
 *
 * `source: 'queued'`: the listener asked for exactly these songs, so the queue
 * stays FINITE. Reaching the end is the expected outcome, not a gap to fill
 * with a station they never started.
 *
 * SHUFFLE HERE IS NOT `toggleShuffle`. That is the persistent playback MODE;
 * this is a one-shot ordering of one list. Conflating them would leave shuffle
 * silently latched on after a single tap of a button labelled "Shuffle".
 */
export function playAll(envelopes: MediaEnvelope[], opts: { shuffle?: boolean } = {}): void {
  // ⚠️ UMA FAIXA SEM `src` NÃO É UMA FAIXA, e deixá-la entrar fazia o app
  // mentir sobre o que aconteceu. Relatado pelo fundador: *"cliquei em uma
  // playlist e entao em shuffle e deu o erro: That's the end of the list."*
  //
  // O que acontecia: cada faixa falhava ao tocar, `recoveryFor` pulava para a
  // próxima, e ao esgotar a lista `endOfQueueOutcome` dava a sua resposta
  // CORRETA para o estado que recebeu — "a lista acabou". Só que ela não
  // tinha tocado; tinha falhado inteira. A mensagem certa para o estado
  // errado.
  //
  // `src` é o id de 11 caracteres do YouTube, e sem ele o adaptador não tem o
  // que carregar. Filtrar aqui é mais barato e mais honesto que ensinar o fim
  // da fila a adivinhar por que ela esvaziou.
  const tocaveis = envelopes.filter((e) => (e.src ?? '').trim());
  if (!tocaveis.length) return;
  const list = opts.shuffle ? shuffleOf(tocaveis) : tocaveis;
  // `keepQueue` so `playEnvelope` does not first collapse the queue to one
  // track (and attach a station behind it) only for us to overwrite it.
  G.radio = null;
  // `user-list` IS the finite rule, expressed in the type instead of in a
  // `source` string plus a manual `setState` plus `keepQueue`. `planQueue`
  // commits the list and the index, so the three-step dance is gone.
  // ⚠️ `autoContinue: true` PORQUE ISTO FOI UM TOQUE, e sem ele uma recusa de
  // autoplay era ENGOLIDA EM SILÊNCIO. Relatado pelo fundador: *"cliquei em
  // shuffle e nao iniciou a reproducao"* — sem erro, sem aviso, sem som.
  //
  // A razão de o silêncio existir é boa e continua valendo para o que ela
  // cobria: `playEnvelope` sem este sinal trata um bloqueio como "quem acabou
  // de abrir o app veio apertar play de qualquer jeito". Mas `playAll` só roda
  // de um botão — "Play all" ou "Shuffle" —, e aí a pessoa JÁ apertou. Calar
  // a recusa transforma um gesto direto em nada.
  void playEnvelope(
    list[0],
    { kind: 'user-list', queue: list, startIndex: 0 },
    { autoContinue: true },
  );
}

export function enqueue(envelope: MediaEnvelope): void {
  if (!G.state.envelope) {
    // A person building a queue asked for exactly these songs, so it stays
    // finite. Reaching its end is the expected outcome, not a gap to fill
    // with a station they never started.
    void playEnvelope(envelope, { kind: 'user-list', queue: [envelope], startIndex: 0 });
    return;
  }
  setState({ queue: [...G.state.queue, envelope] });
}

/** Insert so it plays right after the current track. Same idle rule as
 *  `enqueue`: "play next" with nothing playing means "play". */
export function playNext(envelope: MediaEnvelope): void {
  if (!G.state.envelope) {
    void playEnvelope(envelope, { kind: 'user-list', queue: [envelope], startIndex: 0 });
    return;
  }
  const queue = [...G.state.queue];
  queue.splice(G.state.queueIndex + 1, 0, envelope);
  setState({ queue });
}

export function removeFromQueue(id: string): void {
  const idx = G.state.queue.findIndex((e) => e.id === id);
  if (idx < 0) return;
  const queue = G.state.queue.filter((e) => e.id !== id);

  // RE-DERIVE THE INDEX FROM THE PLAYING TRACK, don't arithmetic on it.
  //
  // The old rule was `idx < queueIndex ? queueIndex - 1 : queueIndex`, which
  // is wrong in two ways:
  //
  //   * removing the CURRENTLY PLAYING track (idx === queueIndex) left the
  //     index untouched, so it then pointed at what used to be the NEXT
  //     track — and the following `next()` skipped a song.
  //   * `filter` removes EVERY entry with that id while `idx` is only the
  //     first match. `enqueue`/`playNext` do not dedupe, so a song added
  //     twice makes the arithmetic off by two.
  //
  // Finding the playing envelope in the new array cannot drift: it is the
  // definition of what `queueIndex` means. -1 is correct when the playing
  // track was the one removed — the queue no longer contains it.
  setState({ queue, queueIndex: indexOfPlaying(queue, G.state.envelope?.id) });
}

export function reorderQueue(from: number, to: number): void {
  const queue = [...G.state.queue];
  const [moved] = queue.splice(from, 1);
  if (!moved) return;
  queue.splice(to, 0, moved);
  // `indexOfPlaying`, not an inline findIndex. The inline version returned -1
  // for a missing envelope only because `findIndex` happens not to match
  // `undefined` — by luck rather than by rule, which is the drift this helper
  // exists to stop.
  setState({ queue, queueIndex: indexOfPlaying(queue, G.state.envelope?.id) });
}

export function jumpTo(id: string): void {
  const target = G.state.queue.find((e) => e.id === id);
  if (target) {
    void playFromQueue(target);
    return;
  }

  // A STALE TAP MUST NOT BE SILENCE.
  //
  // `QueuePanel` renders from a `useSyncExternalStore` snapshot, so a station
  // refill or a removal between paint and tap makes the id stale — and this
  // used to `return` with no `else`: no playback, no state change, no
  // feedback at all. On a tablet the list is longer and the gap between
  // reading and tapping is bigger, so the user taps a song and the app simply
  // ignores them.
  //
  // The queue has already moved on, so there is nothing correct to play.
  // Saying so is the honest outcome; `error` is what the UI already surfaces.
  setState({
    error: {
      kind: 'unknown',
      messageKey: 'error.playback.gone',
      message: 'That song is no longer in the queue.',
      recoverable: false,
    },
  });
}

export function clearQueue(): void {
  const current = G.state.envelope;
  setState({ queue: current ? [current] : [], queueIndex: current ? 0 : -1 });
}

// ── Stations ─────────────────────────────────────────────────────────────────

export interface StationParams {
  seed: string;
  genre: boolean;
  /** The queue the search already returned. */
  batch?: MediaEnvelope[];
  /** A cota de buscas do dia acabou? Decide o que um lote VAZIO diz à pessoa:
   *  "volte amanhã" ou "tente outra escrita" — nunca "confira a sua rede". */
  semOrcamento?: boolean;
  /** Accepted and ignored; they steered the old ranker. Kept so the one call
   *  site needs no edit. */
  country?: string | null;
  lang?: string | null;
  familiarity?: string | null;
}

/**
 * Start a station from a queue that has already been fetched.
 *
 * ⚠️ THIS USED TO BE 467 LINES AND FOUR MORE FUNCTIONS. `attachContinuation`,
 * `refillRadio`, `fillRadioToTarget` and `saturatedArtists` all existed for
 * one reason: `/v1/home/play` answered with whatever was already banked —
 * it could not spend four to eight searches in front of the first track — so
 * the client got a SHORT queue and had to grow it against `/v1/home/radio`,
 * round after round, chasing 20. Measured before that chase existed: Queen 8,
 * The Cranberries 8, John Lennon 9.
 *
 * `/v1/music/queue` returns the whole human playlist in one call — measured
 * 50 to 95 playable tracks for five of six scenes, all distinct
 * (`decisoes-medidas §4.47`). There is nothing left to grow, no watermark to
 * watch, no epoch to guard against a station switched mid-flight, and no
 * artist saturation to compute: a list somebody made does not stack nine
 * uploads of one song.
 *
 * What survives is this: put the batch in the queue and play the first track.
 */
export async function startStation(params: StationParams): Promise<void> {
  const batch = params.batch ?? [];
  setState({
    station: { seed: params.seed, genre: params.genre },
    queue: [],
    queueIndex: -1,
    // A previous station may have left choices on screen; starting another
    // makes them obsolete immediately.
    escolhas: [],
    buffering: true,
  });

  if (!batch.length) {
    // AN HONEST EMPTY, never a spinner that never stops. `buffering: true` is
    // already committed above and the caller has already opened the
    // full-screen player, so leaving it set would show "Your queue is empty"
    // behind a spinner with no error, no retry and no explanation.
    //
    // ⚠️ E "HONESTO" PASSOU A SER VERDADE. Isto era `networkError()`, que diz
    // **"Lost the connection. Check your network and try again."** — relatado
    // pelo fundador ao pedir "anos 80", com a rede perfeitamente boa. O que
    // tinha acabado era a cota de buscas do dia. Mandar conferir a rede quando
    // a rede está boa é pior que não dizer nada: a pessoa mexe no wi-fi,
    // reinicia o app, tenta de novo — e tudo falha igual, porque o problema é
    // outro e ninguém o nomeou (`decisoes-medidas §4.78`).
    setState({ buffering: false, error: stationEmptyError(Boolean(params.semOrcamento)) });
    return;
  }

  const fresh = dedupeIntoQueue([], batch);
  setState({ queue: fresh, queueIndex: 0 });
  await playFromQueue(fresh[0]);
}

// ── Transport ────────────────────────────────────────────────────────────────

export function toggle(): void {
  // Read OUR state, never `media.paused`: for YouTube and native the host
  // element is a dummy whose `paused` is permanently true, so a naive toggle
  // could never pause.
  if (G.state.playing) {
    G.handle?.pause();
    setState({ playing: false });
    return;
  }

  // Optimistic, then RECONCILED. `void handle.play()` used to set
  // `playing: true` unconditionally, so a rejected play (autoplay policy, a
  // dead element) left a pause button over silence — the UI claiming the
  // opposite of what the user can hear, with no way back except pressing the
  // wrong-looking control.
  //
  // `playEnvelope` already handles this correctly; `toggle` simply never
  // adopted the pattern.
  // NO HANDLE MEANS NOTHING IS BUILT YET — BUILD IT.
  //
  // `restoreSession` deliberately does not autoplay, so after a cold boot the
  // state holds an envelope and `ready: true` while `G.handle` is still null.
  // `G.handle?.play()` on null RESOLVES — it does not throw — so the `catch`
  // below never ran and `playing: true` stuck forever.
  //
  // The symptom was the app's first interaction for every returning user:
  // open it the next morning, the mini-player shows yesterday's track, tap
  // Play, the button becomes Pause, the scrubber sits at the saved position,
  // and no sound ever comes out. No error, and the only escape is finding the
  // track again in search.
  //
  // Resuming from the saved position is what the user asked for by pressing
  // play on a restored track.
  if (!G.handle && G.state.envelope) {
    const resumeAt = G.state.positionSeconds;
    void playFromQueue(G.state.envelope, { startAt: resumeAt });
    return;
  }

  // CLEAR THE ERROR ON THE ATTEMPT, restore it only if it fails again. The
  // autoplay-blocked banner exists to tell the listener to press play; leaving
  // it up AFTER they did, and it worked, is the message contradicting the
  // sound — the same class of lie the optimistic `playing: true` used to be.
  setState({ playing: true, error: null });
  void (async () => {
    try {
      await G.handle?.play();
    } catch (err) {
      // WAS A BARE `catch {}`. A rejected play left a paused player and no
      // explanation anywhere — reported as "autoplay didn't work" after a
      // voice command that otherwise succeeded end to end. The rejection
      // reason is the only thing that distinguishes an autoplay-policy block
      // (needs a gesture) from a dead source (needs a different track), and it
      // was being discarded.
      diagError('player', 'play_rejected', err);
      setState({ playing: false });
    }
  })();
}

export function seek(seconds: number): void {
  // O ouvinte arrastou a barra: a rebobinada que vem a seguir é dele, não de
  // uma faixa em loop. Ver `loopWatchdog`.
  if (G.loop) G.loop.seekEm = Date.now();
  G.handle?.seek(seconds);
  setState({ positionSeconds: seconds });
}

export function setVolume(level: number): void {
  const volume = Math.max(0, Math.min(1, level));
  G.handle?.setVolume(volume);
  writePlayerPrefs({ volume });
  setState({ volume });
}

export function setMuted(muted: boolean): void {
  G.handle?.setMuted(muted);
  writePlayerPrefs({ muted });
  setState({ muted });
}

export function setRepeatMode(repeatMode: RepeatMode): void {
  writePlayerPrefs({ repeatMode });
  setState({ repeatMode });
}

export function toggleShuffle(): void {
  const shuffle = !G.state.shuffle;
  writePlayerPrefs({ shuffle });
  setState({ shuffle });
}

export function stop(): void {
  G.playGen++;
  clearStallTimer();
  G.handle?.destroy();
  G.handle = null;
  // Give the speaker back. Holding focus after we have stopped keeps other
  // apps ducked for a player that is no longer playing anything.
  void abandonAudioFocus();
  setState({ ...DEFAULT_STATE, volume: G.state.volume, muted: G.state.muted });
}

/** The transport surface handed to MediaSession and the native remote. */
export const controls = {
  play: () => {
    if (!G.state.playing) toggle();
  },
  pause: () => {
    if (G.state.playing) toggle();
  },
  next: () => void next(),
  previous,
  seek,
  stop,
};

/** Armed while a track is buffering; cleared the moment it plays, errors, or
 *  is replaced. A leaked timer would fire against a LATER track — which is
 *  what the `playGen` check inside it defends against as well. */
let stallTimer: number | undefined;

function clearStallTimer(): void {
  if (stallTimer !== undefined) window.clearTimeout(stallTimer);
  stallTimer = undefined;
}

/** Volume before the OS asked us to duck, so `restore` cannot strand the user
 *  on a quiet track. Null when not ducked. */
let duckedFrom: number | null = null;

/** Whether a transient focus loss (a call) is what paused us — see
 *  `audioFocus.ts`. Module-level for the same reason the player is: it must
 *  outlive every React remount. */
let focusState: FocusState = { pausedByTransientLoss: false };

/** How far to duck for a navigation prompt. Matches the ambient-voice duck so
 *  the app only ever has one "quiet but audible" level. */
const DUCK_VOLUME = 0.15;

/**
 * Duck for a voice command, and restore afterwards.
 *
 * THE BUG THIS REPLACES. The voice hook used to duck by calling the exported
 * `setVolume`, which **persists to localStorage** — so a duck that was never
 * undone left the user's music at 15% forever, surviving app restarts, with
 * nothing on screen connecting it to voice. And it restored to a hardcoded
 * 1.0, silently discarding whatever volume the user had actually chosen.
 *
 * Both problems were already solved eight lines below, for audio focus: duck
 * through `G.handle` (transient, never written to prefs) and remember the real
 * volume in `duckedFrom`. The comment above even says the two ducks are meant
 * to be one mechanism. They now are.
 *
 * Idempotent in both directions: ducking twice keeps the FIRST remembered
 * volume (so a second command cannot record 0.15 as "normal"), and restoring
 * without a duck is a no-op.
 */
export function duckForVoice(): void {
  if (voicePausedPlaying !== null) return;
  // ⚠️ PAUSA, NÃO ABAIXA — pedido do fundador: *"quando eu clicar no botao
  // turn on voice, a musica deve pausar automaticamente pra eu falar"*.
  //
  // Antes isto baixava para 15% (`DUCK_VOLUME`). O fundador já tinha relatado
  // uma vez que *"não parou a música adequadamente"*, e o conserto de então
  // foi apenas ANTECIPAR o abaixamento para o toque. Continuava a tocar por
  // baixo da fala.
  //
  // ⚠️ E GUARDA SE ESTAVA MESMO A TOCAR. Retomar incondicionalmente faria a
  // música COMEÇAR quando alguém usa a voz com o player parado — ligar o
  // microfone não é um pedido para tocar.
  voicePausedPlaying = G.state.playing;
  if (G.state.playing) {
    G.handle?.pause();
    setState({ playing: false });
  }
}

export function unduckForVoice(): void {
  if (voicePausedPlaying === null) return;
  const retomar = voicePausedPlaying;
  voicePausedPlaying = null;
  if (!retomar) return;
  // ⚠️ RECONCILIADO, como o `toggle` faz: um `play()` recusado (política de
  // autoplay, elemento morto) deixaria um botão de pausa sobre o silêncio.
  void Promise.resolve(G.handle?.play())
    .then(() => setState({ playing: true }))
    .catch(() => setState({ playing: false }));
}

/** Estava a tocar quando a voz assumiu? `null` = a voz não assumiu.
 *  Módulo-escopo para sobreviver a remontagens do React, como `focusState`. */
let voicePausedPlaying: boolean | null = null;

// ── Lifecycle ────────────────────────────────────────────────────────────────

let installed = false;

/** Wire process-level listeners. Called once from `main.tsx`. */
export function installPlayerLifecycle(): void {
  if (installed) return;
  installed = true;

  restoreSession();

  // `pagehide` fires reliably on mobile Safari where `beforeunload` does not.
  window.addEventListener('pagehide', persistNow);
  window.addEventListener('beforeunload', persistNow);

  // RECONCILE ON RETURN. `PlayerHandle.ts` has always documented that `tier` is
  // read "on `visibilitychange` to decide pause-vs-continue" — and no such
  // handler existed anywhere in the app.
  //
  // The consequence is specific to the foreground-only engine: Android
  // suspends a backgrounded WebView, so a YouTube track's audio simply dies
  // while `G.state.playing` stays `true`. Come back to the app and the
  // transport shows a pause button over silence — the UI lying about what is
  // happening, which is worse than the stop itself.
  //
  // This does NOT try to resume. Resuming without a gesture is what browsers
  // block, and for an embed track it would also be the background playback
  // YouTube's policies forbid. It only makes the button tell the truth, so the
  // user's next tap does the obvious thing.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      persistNow();
      return;
    }
    const handle = G.handle;
    if (!handle || !G.state.playing) return;
    // Ask the ENGINE what it is actually doing, rather than trusting the flag
    // we set before we were suspended. `media.paused` is the element's own
    // truth and cannot drift the way our state can.
    try {
      if (handle.media?.paused) setState({ playing: false, buffering: false });
    } catch {
      /* an engine torn down while hidden: the next play() rebuilds it */
    }
  });

  // Lock-screen / headset buttons drive the JS queue, which owns the order.
  //
  // ONLY next/previous ARRIVE THIS WAY, and that is correct rather than a gap:
  // a lock-screen play/pause acts on the native player directly and comes back
  // as a `status` event, which `NativeAudioAdapter` already mirrors into our
  // `playing` state. Next/previous cannot work that way — ExoPlayer holds one
  // MediaItem and has nothing to skip to — so the service intercepts those two
  // and forwards the PRESS here, where the queue lives.
  onNativeRemoteCommand((action) => {
    if (action === 'next') void next();
    else if (action === 'previous') previous();
    else if (action === 'play') controls.play();
    else if (action === 'pause') controls.pause();
    else if (action === 'stop') stop();
  });

  // AUDIO FOCUS FOR THE ENGINE THAT DOES NOT HANDLE IT ITSELF.
  //
  // ExoPlayer ducks, pauses for calls and stops on unplug for free. The
  // YouTube iframe — which is what nearly every track plays through — did
  // none of it, so a phone call talked over the music and pulling headphones
  // blasted the phone speaker.
  //
  // The DECISION is pure and tested in `audioFocus.ts`; this only performs it.
  onAudioFocusChange((change) => {
    const action = focusAction(change, focusState);
    focusState = nextFocusState(change, focusState, G.state.playing);
    if (action.kind === 'pause') {
      G.handle?.pause();
      setState({ playing: false });
    } else if (action.kind === 'duck') {
      // Remember the real volume so `restore` cannot strand the user quiet.
      duckedFrom = G.state.volume;
      G.handle?.setVolume?.(DUCK_VOLUME);
    } else if (action.kind === 'restore') {
      if (duckedFrom !== null) {
        G.handle?.setVolume?.(duckedFrom);
        duckedFrom = null;
      }
      if (action.resume) controls.play();
    }
  });
}
