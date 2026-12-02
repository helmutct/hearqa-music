import { Loader2, Mic, MicOff, Sparkles } from 'lucide-react';
import { useT } from '../lib/useT';
import { MicOrb } from './MicOrb';
import { VoiceOverlay } from './VoiceOverlay';
import { VoiceStatus } from './VoiceStatus';
import { useAmbient } from '../lib/voice/useAmbient';
import { hint } from './hint';
import { accent, focusRing, surface } from './tokens';

/**
 * The one control that turns listening on.
 *
 * OPT-IN, ALWAYS. An app that opens the microphone on launch is one a person
 * cannot trust, however good the intent — so nothing here starts until this is
 * tapped, and tapping it again releases the microphone and clears the OS
 * indicator.
 *
 * THE CLICK HANDLER IS THE GESTURE CHAIN. `useAmbient.start()` calls
 * `acquireMicStream()` as its first statement, before any await, because the
 * browser requires a direct user gesture for the first `getUserMedia` on an
 * origin. Introducing an `await` above that call — a permission check, a token
 * fetch, anything — breaks it, and the symptom is the maddeningly unhelpful
 * "Not supported".
 */
interface Props {
  /** Opens the sign-in screen. Voice needs an account (see below). */
  /** Land a spoken search on the search screen — the same surface a typed one
   *  reaches, with the same picker. Passed straight to `useAmbient`. */
  onSearch?: (query: string) => void;
  /** Abrir a tela de reprodução quando a voz começa a tocar — ver
   *  `useAmbient`. */
  onOpenNowPlaying?: () => void;
}

export function AmbientMicButton({ onSearch, onOpenNowPlaying }: Props) {
  const t = useT();
  const { phase, supported, error, heard, notice, offer, start, stop, levelBox } = useAmbient({ onSearch, onOpenNowPlaying });

  if (!supported) return null;

  // NOTHING TO PREWARM ANY MORE. This used to start a ~15.8 MB fetch of the
  // Silero VAD on hover/focus/touch, because downloading it inside the click
  // handler froze the app for seconds on first use. The model is gone —
  // endpointing is now arithmetic on the audio level — so the fetch, the
  // prewarm and the APK's asset-staging step all went with it.

  // FOUR STATES THAT USED TO BE ONE.
  //
  // `starting` (opening the stream) rendered identically to `listening`, so a
  // user talked during the ~300ms warm-up and lost the first word — here, the
  // wake word itself. `thinking` must differ in KIND from listening, not just
  // degree, or people keep talking into a microphone that has already stopped
  // collecting.
  //
  // `capturing` is the one added with the endpointer, and it is the one the
  // user most needs: nobody taps to finish a command, so the app decides when
  // they stopped talking. If that decision is invisible, a capture that ended
  // early is indistinguishable from one still running — which is exactly the
  // "it interrupts me before I finish speaking" report, experienced with no
  // feedback at all. Now the state visibly changes the moment capture starts
  // and the moment it ends.
  const warming = phase === 'starting';
  const listening = phase === 'listening';
  const capturing = phase === 'capturing';
  const thinking = phase === 'thinking';
  // `aria-pressed` covers the whole on-state: from the user's point of view
  // voice is switched on for all three, and the toggle must not appear to flip
  // itself off while a command is being processed.
  // `done` keeps the overlay mounted for its short confirmation dwell — it
  // dismisses itself, and unmounting on the same frame the answer lands would
  // flash rather than confirm.
  const active = warming || listening || capturing || thinking || phase === 'done';

  return (
    <div className="flex flex-col items-center gap-1">
    <button
      type="button"
      // A TAP WHILE THINKING CANCELS. `active` already includes `thinking`, so
      // this works — what was missing is that the user had no reason to believe
      // it would. The label below now says so explicitly, because an escape
      // hatch nobody knows about is not an escape hatch: "i could click
      // anywhere, and i was tempted to it, because i thought it didn't work".
      onClick={() => (active ? stop() : void start())}
      aria-pressed={active}
      {...hint(t(active ? 'voice.stopListening' : 'voice.startListening'))}
      // ⚠️ O `title` DO `hint` É O NOME DO BOTÃO, NÃO UM CANAL DE ERRO — e a
      // distinção importa, porque aqui havia um aviso a dizer "NO `title`".
      // Ele continua válido no que dizia: um telefone não tem hover, então
      // reportar uma FALHA por `title` deixa-a invisível no dispositivo que
      // esta funcionalidade serve. Quem reporta falha é a linha de estado
      // abaixo, e continua a ser. O que o `hint` acrescenta é o rótulo, para
      // quem usa rato não ter de adivinhar o ícone.
      //
      // ⚠️ SEM PADDING NEM GAP ENQUANTO NÃO HÁ RÓTULO, e isto é o que faz o
      // cabeçalho caber num telefone pequeno. O rótulo já era
      // `hidden sm:inline`, mas o `px-3` e o `gap-2` ficavam na mesma — o
      // botão ocupava **68px** onde os vizinhos ocupam 44, para mostrar um
      // ícone e espaço vazio.
      //
      // MEDIDO a 356px de largura: o cabeçalho precisava de 352px e tinha
      // 308, então o flex esmagava o ÚNICO item que podia encolher — o
      // `Close` caía a **22x44**, metade do alvo mínimo, e é o botão de sair
      // do player. Com o padding e o gap só a partir de `sm` (onde o rótulo
      // aparece e eles passam a servir para alguma coisa), os sete botões
      // somam 308 e cabem sem esmagar ninguém.
      //
      // O `min-w-[44px]` é que garante o alvo — não o padding.
      className={`press-scale inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-sm font-medium transition-colors sm:gap-2 sm:px-3 ${focusRing} ${
        capturing
          // BRIGHTER THAN LISTENING, because this is the only moment the
          // user's words are actually being collected. Armed-and-waiting and
          // hearing-you-now are different things and must not look alike.
          ? 'bg-emerald-500 text-white'
          : listening
          ? `${accent.solid} text-white`
          : thinking
            // A DIFFERENT COLOUR, not a dimmer one. Processing is a different
            // activity from listening, and showing it as a weaker version of
            // the same state is what makes people keep talking into a closed
            // microphone.
            ? 'bg-violet-500/90 text-white'
            : warming
              // Visibly not-yet-ready. Muted on purpose: an indicator that
              // looks live before audio flows is the warm-up bug itself.
              ? 'bg-zinc-700/80 text-zinc-300'
              : phase === 'failed'
            // FAILED USED TO RENDER PIXEL-IDENTICALLY TO IDLE, so a denied
            // mic, an expired session and a failed model all looked like
            // "not started yet" — nothing to act on, nothing to report.
                ? 'bg-rose-500/15 text-rose-300'
                : `${surface.raised} text-zinc-300`
      }`}
    >
      {/* The ring reads real amplitude. When it is still, the mic is silent —
          which is the point: a decorative pulse would look identical on a
          microphone that is not working at all. */}
      <MicOrb phase={phase} levelBox={levelBox}>
        {warming ? (
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
        ) : thinking ? (
          // MOTION, not a static glyph. This was a still `Sparkles` for the
          // entire round trip — measured at 14 SECONDS on a real device — and
          // a frozen icon is indistinguishable from a frozen app. Reported as
          // "nothing happened for many seconds... i had gave up".
          //
          // `animate-pulse` rather than a spinner: a spinner promises a short,
          // bounded wait, and this one genuinely is not. A slow pulse reads as
          // "working" without implying it is nearly done.
          <Sparkles size={18} className="animate-pulse" aria-hidden="true" />
        ) : phase === 'failed' ? (
          // THE ONLY PLACE A STRUCK-THROUGH MIC BELONGS. It means "this
          // microphone is not available" — a denied permission, a device held
          // by another app — which is exactly what `failed` is.
          <MicOff size={18} aria-hidden="true" />
        ) : (
          // A PLAIN MIC AT REST, and this is the tap-to-talk fix.
          //
          // Idle used to render `MicOff`. That made sense when the button armed
          // a STANDING listener: off meant not-listening, on meant listening.
          // But a tap is now the addressing, so the resting state is not "off",
          // it is "ready" — and a slashed mic is the universal symbol for MUTED
          // or BROKEN. Seen on the device: the control a user must press to
          // speak was advertising itself as disabled.
          <Mic size={18} aria-hidden="true" />
        )}
      </MicOrb>
      {/* The label is what teaches the feature exists. An icon alone reads as
          "record", which is the wrong idea entirely — nothing is recorded. */}
      <span className="hidden sm:inline">
        {t(
          thinking
            ? 'voice.tapToCancel'
            : capturing
              ? 'voice.capturing'
              : listening
                ? 'voice.listening'
                : 'voice.wakeHint',
        )}
      </span>
    </button>
      <VoiceStatus phase={phase} error={error} heard={heard} notice={notice} offer={offer} />
      {/*
        THE TURN OWNS THE SCREEN while it lasts. Rendered from `active` — the
        same state the button uses — so the overlay and the button can never
        disagree about whether a command is running.
      */}
      {active && (
        <VoiceOverlay
          phase={phase}
          heard={heard}
          error={error}
          notice={notice}
          offer={offer}
          levelBox={levelBox}
          onClose={stop}
          statusText={t(
            phase === 'starting'
              ? 'voice.status.starting'
              : phase === 'capturing'
                ? 'voice.status.capturing'
                : phase === 'thinking'
                  ? 'voice.status.thinking'
                  : phase === 'done'
                    ? 'voice.status.done'
                    : 'voice.status.listening',
          )}
        />
      )}
    </div>
  );
}
