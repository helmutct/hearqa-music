import { useCallback, useEffect, useRef, useState } from 'react';

import { acquireMicStream } from '../audio/captureStreams';
import { diag, diagError } from '../diag';
import { askVoice, searchMusic } from '../api';
import { getSnapshot } from '../../player/musicPlayerSingleton';
import { toggleLike } from '../sessionStore';
import { getLocale } from '../i18n';
import {
  controls,
  duckForVoice,
  playEnvelope,
  unduckForVoice,
} from '../../player/musicPlayerSingleton';
import { isNative, isStandalone } from '../../webShell/platform';
import { shouldOfferAmbient, shouldOfferPushToTalk } from './ambientAvailability';
import { ensureMicPermission } from '../../player/adapters/audioFocusBridge';
import { AmbientClient, type AmbientPhase } from './AmbientClient';
import { routeIntent } from './routeIntent';
import type { VoiceIntent } from '../api';

/**
 * "Adi, play X" — the whole loop, bound to React.
 *
 * THE WAKE WORD IS DECIDED ACOUSTICALLY NOW, by the same model that reads the
 * command. `matchWakePhrase` is gone: it matched a STRING, so it could only be
 * as good as the transcript, and the transcript was the bug — a Portuguese
 * command came back in Cyrillic and the wake match then discarded a perfectly
 * good request. (Its hardcoded Cyrillic name forms were papering over exactly
 * that.) The model hears "Adi" in the audio instead.
 *
 * WHAT HAPPENS TO SPEECH THAT IS NOT ADDRESSED TO US, stated honestly because
 * this changed and the reassuring version would now be false: the audio IS
 * sent to the intent model, which is what decides `addressed`. Unaddressed
 * speech is discarded here the instant that comes back false — never stored,
 * never searched, never acted on — but it did leave the device first. That was
 * already true (it went to our ASR to be transcribed for the same decision);
 * what changed is the vendor and the form. A wake word that sends nothing
 * until it fires needs a licensed acoustic engine, which this app does not
 * have.
 */

export interface AmbientState {
  phase: AmbientPhase;
  /** The last thing heard, wake word stripped. For the indicator only. */
  heard: string | null;
  error: string | null;
  /** A plain-English sentence from the server — see `VoiceStatus.notice`. */
  notice: string | null;
  /**
   * An offer to open another app, when the ask belongs there.
   *
   * THIS APP PLAYS MUSIC AND ONLY MUSIC. Asked for something that belongs to
   * another HearQA surface, it does not pretend to play it — it says where the
   * thing lives and offers to open that app. The server names the app and the
   * URL (`shared/open_app.py`); nothing here hardcodes a destination. Held as
   * STATE rather than navigated immediately: the user decides, and on a voice
   * surface they may not be looking at the screen when the answer arrives.
   */
  offer: { label: string; url: string } | null;
  supported: boolean;
}

/**
 * A subscribable box for the microphone level.
 *
 * DELIBERATELY NOT REACT STATE. The level updates ~10 times a second; routing
 * that through `setState` would re-render this hook's whole subtree — the
 * player, the queue, the rails — ten times a second for a decoration. Only the
 * one element that draws the level subscribes, and it writes to a style
 * property rather than re-rendering at all.
 */
class LevelBox {
  private value = 0;
  private listeners = new Set<(v: number) => void>();

  set(v: number) {
    this.value = v;
    for (const fn of this.listeners) fn(v);
  }
  get() {
    return this.value;
  }
  subscribe(fn: (v: number) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}


/**
 * The ambient-support inputs, logged.
 *
 * WHY: on a real phone the mic button did not render at all, and nothing said
 * why — `shouldOfferAmbient` takes four inputs and any one of them being false
 * hides the feature silently. Diagnosing that from the outside is guesswork;
 * one log line makes it a fact.
 */
let loggedSupport = false;

function ambientContext() {
  const ctx = {
    isNative: isNative(),
    isStandalone: isStandalone(),
    isCoarsePointer: window.matchMedia?.('(pointer: coarse)').matches === true,
    hasMic: Boolean(navigator.mediaDevices?.getUserMedia),
  };
  // ONCE PER SESSION. This ran on every render — measured at FOUR LOGS PER
  // SECOND, forever, on a real device, which buried the voice trace it was
  // added to help read. The inputs are effectively static (platform, pointer
  // type, mic presence), so repeating the line adds nothing.
  if (!loggedSupport) {
    loggedSupport = true;
    // AS DUAS RESPOSTAS, porque elas divergem de propósito: num laptop o
    // toque é oferecido e a escuta contínua não.
    diag('voice', 'ambient_support', {
      ...ctx,
      pushToTalk: shouldOfferPushToTalk(ctx),
      ambient: shouldOfferAmbient(ctx),
    });
  }
  return ctx;
}

export interface AmbientOptions {
  /** Show a query on the search screen — the SAME surface typing lands on.
   *  Given by `App`, which owns the route. */
  onSearch?: (query: string) => void;
  /**
   * Abrir a tela de reprodução, quando a voz REALMENTE começa a tocar.
   *
   * ⚠️ SEM ISTO A VOZ TOCAVA MINIMIZADA. Relatado pelo fundador na primeira
   * vez que a voz funcionou: *"abriu a musica minimizada, queria que abrisse
   * na tela de reproducao"*. A busca digitada chama `onOpenNowPlaying()`
   * depois de tocar; a voz chamava `playEnvelope` e parava aí — o mesmo
   * backend, o mesmo player, duas chegadas diferentes.
   *
   * E a voz é onde isto mais importa: quem fala de longe não está com a mão
   * no aparelho para maximizar.
   */
  onOpenNowPlaying?: () => void;
}

export function useAmbient({ onSearch, onOpenNowPlaying }: AmbientOptions = {}) {
  const levelBox = useRef(new LevelBox()).current;
  const [state, setState] = useState<AmbientState>({
    phase: 'idle',
    heard: null,
    error: null,
    notice: null,
    offer: null,
    // ⚠️ A PERGUNTA AQUI É "DÁ PARA FALAR", NÃO "DEVE FICAR ESCUTANDO".
    //
    // Isto era `shouldOfferAmbient`, e `AmbientMicButton` faz
    // `if (!supported) return null` — então a decisão sobre ESCUTA CONTÍNUA
    // apagava o botão de TOQUE junto. O fundador achou abrindo o app no Mac:
    // *"nao vejo o botao de ativar voz no meu mac pra chamar pra pedir por
    // microfone"*. E `ambientAvailability` já prometia o contrário por escrito:
    // *"push-to-talk voice SEARCH is unaffected and stays everywhere"*.
    //
    // Ligar o botão NÃO liga escuta contínua: não há efeito que inicie captura
    // sozinho neste hook — `start()` só roda no toque (`start_tapped`), e
    // `ensureMicPermission` resolve na hora fora do APK.
    supported:
      typeof window !== 'undefined' &&
      shouldOfferPushToTalk(ambientContext()),
  });
  const clientRef = useRef<AmbientClient | null>(null);

  const unduck = useCallback(() => {
    // NO `duckedRef` GUARD ANY MORE, and that is the fix. The old version bailed
    // out when the ref was false — but the ref was set AFTER `setVolume`, so a
    // throw left it false while the volume was already down, and every later
    // unduck returned early. The music stayed at 15% permanently, persisted to
    // localStorage, across restarts.
    //
    // `unduckForVoice` is itself idempotent and owns the remembered volume, so
    // there is nothing left here to get out of step.
    try {
      unduckForVoice();
    } catch {
      /* the player may have been torn down */
    }
  }, []);

  const handleIntent = useCallback(
    (intent: VoiceIntent) => {
      const { addressed, verb, artist, title } = intent;
      const query = intent.query.trim();
      // WHERE THIS GOES IS A VALUE, not a chain of `if`s down this function.
      // See `routeIntent.ts`: the source-text guards written for the inline
      // version stayed green when the branch was disabled AND when it fell
      // through to the music search. A pure decision can be tested for real.
      const route = routeIntent(intent);
      diag('voice', 'intent_handled', {
        addressed,
        verb,
        q: query.slice(0, 40),
        conf: intent.confidence,
      });
      if (route.kind === 'not_heard') {
        // SAY SO. This used to `return` silently: no error, no notice, `heard`
        // never set — the overlay just sat there while the user waited for
        // something that was never coming.
        //
        // It mattered most when a wake word was required, because forgetting
        // "Adi" landed here. That requirement is gone, but this path has NOT
        // gone with it: a pocket tap, a silent room or a television still
        // reach it, and "I didn't catch that" is the honest answer to all
        // three. Silence is the one answer that teaches the user nothing.
        setState((s) => ({ ...s, error: 'not_heard', heard: null, notice: null }));
        return;
      }

      // CLEAR THE PREVIOUS RESULT BEFORE ACTING ON THIS ONE.
      //
      // `VoiceStatus` states that an error outranks a phase, so a stale
      // `error` is the ONLY thing rendered — "I couldn't tell which song you
      // meant" stayed on screen while the next song played, and the user could
      // not tell whether voice was still listening. `heard` had the mirror
      // problem: the previous query was echoed back during a new command.
      //
      // Both are cleared here, on every addressed command, so what is on
      // screen always describes the utterance in hand.
      setState((s) => ({ ...s, heard: query || null, error: null, notice: null, offer: null }));

      // DUCK ON WAKE, NOT ON EVERY VAD FIRE. Ducking whenever the microphone
      // hears anything would make the music stutter continuously in a noisy
      // room — the failure mode is constant and obvious, while the thing it
      // would buy (marginally better recognition of the command that follows)
      // is not worth it. Only a real wake ducks.
      try {
        duckForVoice();
      } catch {
        /* volume control is optional on some adapters */
      }

      // AN ASK THAT IS NOT PLAYBACK GOES TO ADI, NOT TO THE MUSIC SEARCH.
      //
      // This is the bug this whole escalation exists to fix: "what does my
      // contract say?" used to fall through to `searchMusic(query)` below and
      // look for those words on YouTube. The six transport verbs are a
      // vocabulary, not the limit of what someone says to a microphone.
      //
      // `other_request` is a SEPARATE field rather than a seventh verb,
      // deliberately — the verb list is the transport vocabulary, and putting a
      // non-verb in it invites the model to return it for ordinary playback.
      //
      // Everything below stays untouched for "next", "pause" and "play X":
      // they never reach here, so the fast path keeps the latency and cost it
      // was measured and tuned for.
      if (route.kind === 'ask') {
        diag('voice', 'escalate', { q: query.slice(0, 40) });
        // The DUCK IS RELEASED HERE and not in a `finally` around the await:
        // a tool loop can run for seconds, and holding the music quiet that
        // whole time — for an ask that may not even touch playback — is the
        // wrong default. If the answer does start something, `playEnvelope`
        // owns the volume from that point.
        unduck();
        void askVoice(query, getLocale())
          .then((answer) => {
            diag('voice', 'escalate_result', {
              tools: answer.toolsUsed.length,
              actions: answer.actions.length,
              replied: Boolean(answer.reply),
            });
            // THE SERVER'S OWN WORDS, through `notice`. That channel renders
            // raw precisely because it carries a sentence the server wrote —
            // already in the user's language, already plain English by the
            // repo's own rule. Passing it through `error` would send it to the
            // `voice.error.*` i18n table, where it has no key and would render
            // as the key itself.
            // THE HANDOFF, rendered as a button rather than followed. The
            // server proposes; the user disposes. A silent jump into another
            // app would be exactly the "something happened that I did not ask
            // for" this whole path is careful to avoid.
            const open = answer.actions.find((a) => a.type === 'open_app');
            setState((s) => ({
              ...s,
              offer: open
                ? { label: String(open.label ?? ''), url: String(open.url ?? '') }
                : null,
              notice: answer.reply || null,
              // An empty reply with no action is the one case the user must be
              // told about: something was asked and nothing came back.
              error: answer.reply || answer.actions.length ? null : 'not_sure',
            }));
          })
          .catch((err) => {
            diagError('voice', 'escalate_failed', err);
            setState((s) => ({ ...s, error: 'not_sure', notice: null, offer: null }));
          });
        return;
      }

      // A TRANSPORT VERB WITH NOTHING NAMED IS ZERO NETWORK.
      //
      // The guard is `!query`, not the verb alone: "play Pink Floyd" also
      // arrives as verb `play`, and resuming whatever was already loaded would
      // silently ignore the request. The model is told to return `search` when
      // a name was spoken, but relying on that alone would make one prompt
      // wording the difference between playing the right song and the wrong
      // one. Checking whether anything was actually NAMED is the honest test.
      // LIKE WHAT IS PLAYING. The backend has had a `favorite` tool since the
      // chat agent shipped, but this path's verb union never had the word, so
      // every "like this song" fell through to `verb_unhandled` and did
      // nothing — silently, which is the failure mode this file exists to
      // stamp out.
      //
      // Uses the SAME `toggleLike` as every heart in the app, so a voice like
      // and a tapped like cannot disagree.
      const favoriteCurrent = async () => {
        const envelope = getSnapshot().envelope;
        if (!envelope) {
          setState((s) => ({ ...s, error: 'nothing_playing', notice: null }));
          return;
        }
        const liked = await toggleLike(envelope);
        // SAY SO, through the localised `error` channel rather than `notice`.
        // `notice` renders raw because it carries a sentence the SERVER wrote;
        // this string is ours, so it goes through `voice.error.*` and gets
        // translated like everything else the app says.
        setState((s) => ({ ...s, error: liked ? 'liked' : 'unliked', notice: null }));
      };

      if (route.kind === 'transport') {
        // A bare `play`/`pause`/`next` acts instantly. Anything else here —
        // `verb: none` — was addressed to Adi but asked nothing, so there is
        // nothing to do; inventing a response ("yes?") would need speech
        // synthesis this app does not have.
        //
        // `finally`, because a throw from any of these used to skip `unduck()`
        // entirely and leave the music quiet for good. The transport verbs are
        // the likeliest place for that: `controls.stop()` tears the handle down.
        try {
          if (verb === 'play') controls.play();
          else if (verb === 'pause') controls.pause();
          else if (verb === 'next') controls.next();
          else if (verb === 'previous') controls.previous();
          else if (verb === 'stop') controls.stop();
          else if (verb === 'favorite') void favoriteCurrent();
          else diag('voice', 'verb_unhandled', { verb });
        } catch (err) {
          diagError('voice', 'transport_failed', err);
        } finally {
          unduck();
        }
        return;
      }

      diag('voice', 'search', { q: query.slice(0, 40) });
      // THE MODEL'S READING REACHES THE PAID SEARCH. `artist` and `title` are
      // written in the name's own script, which is the whole point — when the
      // utterance itself was unreadable, these are the only strings that name
      // anything. The server keeps them separate from recogniser guesses and
      // trusts them differently.
      void searchMusic(query, { llmAlternatives: [artist, title] })
        .then((res) => {
          diag('voice', 'search_result', {
            envelope: Boolean(res.envelope),
            candidates: res.candidates?.length ?? 0,
          });
          // RESPECT THE ABSTENTION. This was `res.envelope ?? res.candidates[0]`,
          // which plays the top candidate even when the server DECLINED to pick
          // one — turning a deliberate "I am not confident" into "play something
          // wrong". Measured on the reported failure: "Adi, toca Raul Seixas"
          // returned no envelope, and this line played an archive row literally
          // titled "raul-seixas" instead of the song.
          //
          // The search screen already honours this (it shows the candidates and
          // lets the user pick). Hands-free has no picker, so the honest
          // behaviour is to play nothing and say so — a wrong song from across
          // the room is worse than silence, because the user must now find the
          // device and stop it.
          if (!res.envelope) {
            // SHOW THE PICKER INSTEAD OF APOLOGISING.
            //
            // The server declined to choose, and the search screen ALREADY
            // renders those candidates with "Did you mean one of these?".
            // Voice used to only count them for telemetry and then say it
            // could not tell — so the same query, through the same backend,
            // gave a chooser when typed and a dead end when spoken.
            //
            // That was the real cost of having two ways in. Asking out loud
            // is a search; the answer belongs on the search screen, where the
            // user can pick, correct the words, or retype. Routing there also
            // means the transcript is EDITABLE, which is what the deleted
            // second microphone was really for.
            if (onSearch && res.candidates?.length) {
              onSearch(query);
              return;
            }
            // USE THE SERVER'S OWN WORDS. It distinguishes three cases —
            // ambiguous ("Did you mean one of these?"), plan-blocked ("your
            // plan doesn't include video yet"), and nothing-found — each
            // already written in plain English, and the SEARCH SCREEN already
            // shows them. Voice collapsed all three into "I couldn't tell
            // which song you meant — try the name again", which for the
            // plan-blocked case is advice that can never work.
            setState((s) => ({
              ...s,
              notice: res.message || null,
              error: res.message ? null : 'not_sure',
            }));
            return;
          }
          // `fromQuery` is passed so a permanent playback failure can tell
          // the server which stored resolution went bad — the same signal the
          // search screen supplies. Voice searches are exactly as likely to
          // hit a dead video as typed ones.
          diag('voice', 'play', { title: (res.envelope.title ?? '').slice(0, 40) });
          // `autoContinue: true` — A VOICE COMMAND IS NOT A COLD LOAD.
          //
          // `playEnvelope` swallows a blocked play silently when this is
          // false, on the reasoning that a user who just opened the app came
          // to press play anyway. That is right for a cold start and wrong
          // here: the listener asked out loud for a song, so silence with no
          // explanation is the worst possible answer. Reported exactly that
          // way — the queue filled, the track loaded, and nothing played.
          //
          // With this set, a block surfaces "Tap play to keep listening"
          // instead of nothing.
          // RETURNED, not `void`. The `.finally(unduck)` below attaches to the
          // OUTER promise, so firing playback without awaiting it meant the
          // duck was released while the track was still starting — a race
          // between restoring the volume and the player reading it. Returning
          // the promise puts `unduck` genuinely after playback has begun.
          return playEnvelope(
            res.envelope,
            // The server's up-next list when it sent one — the voice path
            // benefits most, because nobody is looking at a screen to notice
            // that the music stopped after one track.
            res.queue?.length
              ? {
                  kind: 'server',
                  queue: res.queue,
                  seed: res.queueSeed || query,
                  genre: Boolean(res.queueGenre),
                }
              : { kind: 'derive', seed: query, genre: false },
            { fromQuery: query, autoContinue: true },
          )
            .then(() => {
              diag('voice', 'play_ok');
              // A TELA SÓ ABRE DEPOIS DE TOCAR, nunca antes: abri-la no
              // pedido mostraria o player vazio enquanto a busca corre, e um
              // pedido que não acha nada deixaria a pessoa numa tela de
              // reprodução sem reprodução.
              onOpenNowPlaying?.();
            })
            .catch((err) => diagError('voice', 'play_failed', err));
        })
        .catch(() => setState((s) => ({ ...s, error: 'search_failed' })))
        .finally(unduck);
    },
    // `onSearch` IS A DEPENDENCY. Left out, this closure keeps the first
    // render's route callback forever — which works only because `App`
    // memoises it. Declaring it here means a caller that does NOT memoise
    // still gets the current one, rather than a silently stale route.
    [unduck, onSearch, onOpenNowPlaying],
  );

  const start = useCallback(async () => {
    // THE ANDROID RUNTIME GRANT COMES FIRST, and only on the APK.
    //
    // `MainActivity`'s WebChromeClient can only grant the WebView what the app
    // PROCESS already holds — its own comment says so — and nothing ever
    // requested RECORD_AUDIO, so `getUserMedia` failed as a bare
    // NotAllowedError with no dialog ever shown. Voice was broken inside the
    // APK entirely.
    //
    // Awaiting here does NOT break the gesture chain the comment below
    // protects: that rule is a BROWSER rule about the first `getUserMedia` on
    // an origin, and inside the APK the system dialog is what gates the mic.
    // `ensureMicPermission` resolves immediately (true) off the APK, so the
    // web path is byte-for-byte unchanged.
    diag('voice', 'start_tapped', { native: isNative() });
    // ⚠️ ABAIXA O VOLUME NO TOQUE, NÃO NO FIM DA FALA.
    //
    // O duck vivia em `handleIntent`, ou seja DEPOIS da ida e volta ao
    // servidor: a música seguia em volume cheio enquanto a pessoa falava, e só
    // baixava quando a transcrição já tinha chegado. Relatado assim: "quando
    // cliquei no microfone não parou a música adequadamente do início".
    //
    // O comentário de lá — "DUCK ON WAKE, NOT ON EVERY VAD FIRE" — foi escrito
    // para a escuta AMBIENTE, onde abaixar a cada ruído faria a música tremer
    // numa sala movimentada. Este caminho é outro: a pessoa APERTOU o botão, a
    // intenção é inequívoca desde o toque, e não há ruído nenhum a filtrar.
    //
    // E há um ganho que não é de percepção: a fala é capturada, encodada e
    // enviada ANTES de o volume cair hoje, então a própria música do app entra
    // no WAV que o modelo de intenção lê. Abaixar aqui limpa o áudio que
    // decide o que a pessoa pediu.
    //
    // Seguro em todos os caminhos de saída: `duckForVoice` é idempotente e
    // `stop()` já chama `unduck()`, assim como os `finally` de cada rota.
    try {
      duckForVoice();
    } catch {
      /* volume control is optional on some adapters */
    }
    const granted = await ensureMicPermission();
    diag('voice', 'permission', { granted });
    if (!granted) {
      // `mic_failed` rather than a new `denied` kind: its copy already reads
      // "Couldn't reach the microphone", which is exactly true here, and a new
      // kind would render its raw key until eight locales caught up.
      // O DUCK DO TOQUE PRECISA VOLTAR EM TODA SAÍDA. Sem isto a música fica
      // em 15% para sempre quando a permissão é negada — um defeito pior que
      // o atraso que o duck adiantado corrige.
      unduck();
      setState((s) => ({ ...s, phase: 'failed', error: 'mic_failed' }));
      return;
    }
    // THE GESTURE CHAIN. `acquireMicStream()` must be the FIRST thing here,
    // before any await: the browser requires a direct user gesture for the
    // first getUserMedia on an origin, and an await beforehand breaks the
    // chain and surfaces as the useless message "Not supported".
    const streamPromise = acquireMicStream();
    try {
      const stream = await streamPromise;
      diag('voice', 'mic_stream', { tracks: stream.getAudioTracks().length });
      // ⚠️ NÃO HÁ PORTEIRO DE CONTA AQUI, E TIRÁ-LO FOI UM CONSERTO MEDIDO.
      //
      // Isto pedia um token e, sem ele, FALHAVA ANTES DE FALAR COM O SERVIDOR
      // — o microfone abria, a pessoa via "Sign in to use voice" e nada mais
      // acontecia. Relatado pelo fundador no Mac: *"o microfone foi ativado
      // assim que cliquei (…) mas nao funcionou"*.
      //
      // O comentário que estava aqui dizia que a "Fase 5" emitiria um token de
      // aparelho para um eletrodoméstico deslogado usar voz. Essa fase nunca
      // chegou, e agora não precisa: `/v1/voice/understand` usa
      // `get_user_sub_or_anon`, que nunca levanta (ver `decisoes-medidas
      // §4.54`). O teto de gasto continua do lado do servidor, e vale para
      // quem tem conta — que é quem pode ser cobrado.
      const client = new AmbientClient({
        stream,
        // THE APP'S LOCALE, NOT THE DEVICE'S — and note how much less this
        // now decides. `navigator.language` is the PHONE's setting, which is
        // routinely wrong about its owner: measured on a real device, the
        // phone reports `en-US` while the listener speaks Portuguese.
        // `getLocale()` is what the user actually chose in this app.
        //
        // It may inform the command VERB and nothing else. Under the old
        // design this value picked the language for the ENTIRE transcript,
        // names included, which is what turned "toca Raul Seixas" into either
        // "Okay, so there's no change." or Cyrillic. A proper noun has no
        // language, so nothing about the locale may reach it.
        locale: getLocale(),
        callbacks: {
          onIntent: handleIntent,
          onPhase: (phase) => setState((s) => ({ ...s, phase })),
          onError: (error) => setState((s) => ({ ...s, error })),
          onLevel: (level) => levelBox.set(level),
          // AUDIO IS GENUINELY FLOWING — only now is it honest to say
          // "listening". `AmbientClient.start()` deliberately does NOT set this
          // phase, because the graph is ready a few hundred milliseconds before
          // the first frame arrives, and a user who starts talking in that gap
          // loses the first word — which here is the wake word itself.
          onAudioStarted: () =>
            setState((s) => (s.phase === 'starting' ? { ...s, phase: 'listening' } : s)),
          // The mic is open and delivering digital silence: almost always
          // muted in hardware or at the OS level, which the app cannot fix but
          // CAN name. Surfaced as an error code so it renders through the same
          // visible status line as every other failure.
          onNoAudio: () => setState((s) => ({ ...s, error: 'no_audio' })),
        },
      });
      clientRef.current = client;
      await client.start();
      diag('voice', 'client_started');
    } catch (err) {
      // PRESERVE THE DOMException NAME, not just its message.
      //
      // `getUserMedia` distinguishes three failures that need three different
      // recoveries — `NotAllowedError` (blocked), `NotFoundError` (no mic at
      // all), `NotReadableError` (another app holds it) — and the name is the
      // ONLY reliable carrier: the messages are browser-specific prose. This
      // used to store `err.message`, so all three arrived as unrecognisable
      // text and collapsed into one useless "couldn't reach the microphone".
      diagError('voice', 'start_failed', err);
      const name = err instanceof DOMException ? err.name : '';
      const message = err instanceof Error ? err.message : '';
      unduck();
      setState((s) => ({
        ...s,
        phase: 'failed',
        error: name || message || 'mic_failed',
      }));
    }
    // `levelBox` is a `useRef(...).current`, so it is stable for the life of
    // the component and listing it changes nothing at runtime. Listed anyway:
    // the lint rule cannot prove that, and an exception here would have to be
    // re-justified by every future reader.
  }, [handleIntent, levelBox]);

  const stop = useCallback(() => {
    clientRef.current?.stop();
    clientRef.current = null;
    unduck();
    // `heard` too. Leaving it set meant switching voice off and on again
    // showed the PREVIOUS session's query as though it had just been spoken.
    setState((s) => ({ ...s, phase: 'idle', error: null, heard: null, notice: null, offer: null }));
  }, [unduck]);

  // Release the microphone if the component unmounts while listening. Without
  // this the OS mic indicator stays lit on a tablet nobody is talking to.
  useEffect(() => () => clientRef.current?.stop(), []);

  return { ...state, start, stop, levelBox };
}
