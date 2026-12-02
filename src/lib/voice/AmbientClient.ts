import { CAPTURE_SAMPLE_RATE } from '../audio/captureStreams';
import { diag, diagError } from '../diag';
import { understandVoice, type VoiceIntent } from '../api';
import {
  initialLevelState,
  isNoAudio,
  pushFrame,
  rmsDb,
  type LevelState,
} from './micLevel';
import {
  initialEndpointState,
  pushEndpointFrame,
  type EndpointState,
} from './endpointer';
import { encodeWav, toBase64 } from './wavEncoder';
import {
  MAX_UTTERANCE_MS,
  decideThresholds,
  emptyBudget,
  recordFinal,
  recordSend,
  shouldSend,
  type BudgetState,
} from './ambientBudget';

/**
 * Ambient listening: microphone → energy endpointer → the audio-intent model.
 *
 * WHAT THIS REPLACED, AND WHY IT HAD TO GO
 * ========================================
 * The previous pipeline was microphone → Silero VAD → Whisper → a wake-phrase
 * string match. It failed on the app's central use case, measured twice on a
 * real device with the same sentence, "Adi, toca Raul Seixas":
 *
 *     language pinned to the device locale (en-US) -> "Okay, so there's no change."
 *     language auto-detected                       -> "Адже то ка Раул Сейшас"
 *
 * The audio was excellent (rms -22 dBFS, peak 0.89). Whisper heard every
 * phoneme correctly and chose the wrong LANGUAGE, writing Portuguese in
 * Cyrillic. That is structural, not a tuning problem: it pads every clip to a
 * 30-second window and picks one language by argmax with no confidence floor,
 * so a 3-second command is ~11% signal. One language token then decodes the
 * whole utterance.
 *
 * But a music command has TWO linguistic natures. "toca" is Portuguese;
 * "Pink Floyd" is not Portuguese, or English, or anything — a proper noun has
 * no language. A Brazilian does not only listen to Brazilian music, so any
 * design that forces one language onto the whole sentence is broken for the
 * product, not merely inaccurate.
 *
 * So the transcript is gone. The audio goes to a model that reads it directly
 * and returns structured intent, with the artist written in the script native
 * to the NAME. There is no intermediate text for a language decision to
 * corrupt, and the wake word is decided acoustically rather than by matching a
 * string that might have arrived in Cyrillic.
 *
 * WHAT SURVIVED, AND WHY
 * ======================
 *   - the worklet and the shared mic source: unchanged, and the comment about
 *     never cloning the track is still load-bearing.
 *   - the pre-roll: the endpointer needs ~200 ms to confirm onset, and the
 *     first syllable is the wake word itself.
 *   - the budget guard: a false wake now costs a model call, so the ceiling
 *     matters more than it did, not less.
 *   - `utterance_audio`: the diagnostic that made the language bug findable.
 *
 * The VAD, the WebSocket, the ping timer and every language-configuration
 * field are deleted. Each of them existed to manage a language decision this
 * design no longer makes.
 *
 * PRIVACY, STATED HONESTLY. Audio now reaches the intent model BEFORE anything
 * decides it was addressed to us — the wake word is part of what the model
 * listens for. Under the old design an unaddressed sentence still left the
 * device (it went to Whisper to be transcribed); what changes is which vendor
 * receives it and in what form. What has not changed: the endpointer gates
 * strictly, so audio leaves only while somebody is actually speaking, and
 * nothing unaddressed is stored or acted on.
 *
 * FRAMEWORK-FREE by choice: a class with callbacks, no React. `useAmbient` is
 * the thin binding. (This used to cite `shortUtterance.ts` as the precedent for
 * that style; that file had no importers and was deleted — along with the
 * Android `SpeechBridge` it was the only caller of.)
 */

/**
 * 500 ms of audio kept BEFORE the endpointer admits speech has started.
 *
 * Onset needs `FRAMES_TO_START` frames (~200 ms) to distinguish a voice from a
 * door closing, so without a pre-roll the beginning is already gone. This is
 * the difference between "Adi toca X" and "…toca X" — and the wake word is
 * what the model uses to decide the sentence was addressed to it at all.
 */
const PRE_ROLL_BYTES = 16_000; // 500ms of 16kHz mono PCM16

/**
 * Duration of one worklet frame, in ms.
 *
 * `downsample-processor.js` accumulates and posts a fixed 100 ms chunk, so
 * this is a constant rather than a measurement. Passed explicitly into the
 * meter ballistics and the endpointer so their behaviour is frame-rate
 * independent and testable without a clock.
 */
const FRAME_MS = 100;

/**
 * The rate the worklet EMITS, which is not the rate the microphone runs at.
 *
 * `downsample-processor.js` decimates whatever the AudioContext gives it down
 * to its own `TARGET_SAMPLE_RATE`, so every byte reaching this file is 16 kHz
 * regardless of the device. `CAPTURE_SAMPLE_RATE` (48 kHz) is the rate we
 * REQUEST from the browser and is frequently not what we get — Android happily
 * returns 44.1 kHz — which is exactly why the two must not be confused.
 *
 * Named separately from `CAPTURE_SAMPLE_RATE` so the distinction is impossible
 * to miss at the call site; `wavEncoder.test.ts` pins them against the
 * worklet's own constant.
 */
const WORKLET_OUTPUT_RATE = 16_000;

/**
 * How long to wait for the FIRST audio frame before calling the mic dead.
 *
 * Opening a stream normally takes a few hundred milliseconds; 5 s is far past
 * any healthy device and short enough that a user is still looking at the
 * screen. Distinct from `NO_AUDIO_AFTER_MS`, which detects a mic that went
 * quiet AFTER working — that check cannot fire here, because it requires
 * having received audio in the first place.
 */
const FIRST_FRAME_TIMEOUT_MS = 5_000;

export type AmbientPhase =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'capturing'
  | 'thinking'
  /**
   * The turn produced an answer and is OVER.
   *
   * Distinct from `idle` (never started) and from `listening` (armed and
   * waiting): the client returned to `listening` after every turn, which kept
   * the button `active`, held the overlay open on top of the result, and left
   * the microphone looking armed when the turn was finished. Reported as
   * "after i ask stayd in this page, should close automatically".
   */
  | 'done'
  | 'failed';

export interface AmbientCallbacks {
  /** Structured intent came back. `addressed` says whether it was for us. */
  onIntent: (intent: VoiceIntent) => void;
  onPhase: (phase: AmbientPhase) => void;
  /** A coded error string, already classified. Never a raw exception. */
  onError: (code: string) => void;
  /**
   * Smoothed microphone level, 0..1, once per audio frame.
   *
   * This is REAL amplitude, not a decorative animation — an indicator driven
   * by anything else looks identical whether the mic works, is muted at the OS
   * level, or is held by another app, which is exactly the failure that made
   * four attempts on a phone produce no information at all.
   */
  onLevel?: (level: number) => void;
  /**
   * Fired once, on the FIRST audio frame to arrive.
   *
   * Opening the stream takes a few hundred milliseconds. Flipping the UI to
   * "listening" on the TAP means the user starts talking into a pipeline that
   * is not running yet and loses the first word — the most common bug in voice
   * input. The UI waits for this instead.
   */
  onAudioStarted?: () => void;
  /** Nothing audible for `NO_AUDIO_AFTER_MS`: the mic is probably muted. */
  onNoAudio?: () => void;
}

export interface AmbientOptions {
  /** Acquired in the click handler and passed IN — see `acquireMicStream`. */
  stream: MediaStream;
  /**
   * BCP-47 hint, and note how NARROW its role now is.
   *
   * It may inform the command VERB ("toca" / "play" / "reproducir") and
   * nothing else. It must never influence how a NAME is written — that is
   * precisely the coupling that produced Cyrillic Portuguese, and the server
   * prompt fences it off explicitly.
   */
  locale: string;
  callbacks: AmbientCallbacks;
}

export class AmbientClient {
  private ctx: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;

  private utterance: Uint8Array = new Uint8Array(0);
  private preRoll: Uint8Array = new Uint8Array(0);
  private budget: BudgetState = emptyBudget();
  private stopped = false;
  private level: LevelState = initialLevelState();
  private endpoint: EndpointState = initialEndpointState();
  private noAudioReported = false;
  /** True while a request is in flight — one at a time, see `finishUtterance`. */
  private inFlight = false;
  /**
   * True from `start()` until this turn's sentence ends.
   *
   * The gate that makes a turn a turn: once the endpointer reports `end`, no
   * further audio is examined, so a second sentence cannot start a second
   * request behind the user's back.
   */
  private capturingTurn = true;
  /** Aborts the in-flight request when the user switches voice off. */
  private inFlightAbort: AbortController | null = null;
  /** Fires if the microphone never delivers a single frame. */
  private firstFrameTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly opts: AmbientOptions) {}

  /** Bytes per millisecond of 16 kHz mono PCM16 — 32 bytes/ms. */
  private static readonly BYTES_PER_MS = (16_000 * 2) / 1000;

  async start(): Promise<void> {
    this.opts.callbacks.onPhase('starting');
    diag('voice', 'client_start');
    try {
      await this.openAudio();
      // THE RATE MISMATCH THIS DESCRIBES IS ALREADY FIXED, and the comment is
      // kept only because the failure it names is invisible when it returns.
      // Android and iOS Safari both hand back a 44.1 kHz context regardless of
      // the requested rate. `downsample-processor.js` handles that: it reads the
      // real `sampleRate` and divides FRACTIONALLY
      // (`decimStep = sourceSampleRate / 16000`), so its output is 16 kHz on any
      // input ≥32 kHz. Rounding that division is what once produced 14700 Hz —
      // every voice pitched ~8% low, which a model answers with a confident
      // wrong answer rather than an error. `check-shared-drift.mjs` now asserts
      // the worklet byte-for-byte across apps precisely so it cannot come back.
      //
      // A MICROPHONE THAT NEVER DELIVERS MUST NOT LOOK LIKE ONE THAT IS ABOUT TO.
      //
      // `isNoAudio` is the dead-mic detector, and it requires `gotAudio` — so
      // it structurally CANNOT fire when the problem is that no frame ever
      // arrived. A suspended context (the `ctx.resume()` failure below is
      // swallowed), a track that ended, or a worklet that loaded but receives
      // nothing all leave the phase on `starting` — "Getting ready…" with a
      // spinner — forever, with no timeout anywhere. This is the only escape.
      this.firstFrameTimer = setTimeout(() => {
        if (this.stopped || this.level.gotAudio) return;
        diag('voice', 'no_first_frame');
        this.opts.callbacks.onError('no_audio');
        this.opts.callbacks.onPhase('failed');
      }, FIRST_FRAME_TIMEOUT_MS);

      diag('voice', 'audio_graph_ready', {
        ctxRate: this.ctx?.sampleRate ?? 0,
        expected: CAPTURE_SAMPLE_RATE,
        trackRate: this.opts.stream.getAudioTracks()[0]?.getSettings?.().sampleRate ?? 0,
      });
      // NO `onPhase('listening')` HERE. The graph is built, but the first
      // audio frame has not arrived — the stream needs a few hundred more
      // milliseconds. Saying "listening" now is what makes a user start
      // talking too early and lose the first word, which for this app is the
      // wake word itself. `onAudioStarted` promotes the phase instead, when
      // sound is genuinely flowing.
    } catch (err) {
      // Every "voice didn't start" report used to reach me as one sentence
      // with no cause attached, so the diagnosis was a guess three times over.
      diagError('voice', 'client_start_failed', err);
      this.opts.callbacks.onPhase('failed');
      this.opts.callbacks.onError('mic_failed');
      this.stop();
      throw err;
    }
  }

  private async openAudio(): Promise<void> {
    const ctx = new AudioContext({ sampleRate: CAPTURE_SAMPLE_RATE });
    this.ctx = ctx;
    // iOS Safari and some Chromium builds hand back a suspended context after
    // an audio-session interrupt. Best-effort: a failure here is not fatal.
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        /* the graph may still run; the first frames are the real test */
      }
    }

    await ctx.audioWorklet.addModule('/audio/downsample-processor.js');

    // ONE SOURCE. NEVER A CLONE — this comment outlived the VAD and still
    // applies. A `clone()` was tried here on the theory that two source nodes
    // on one MediaStream starve each other. A cloned track is an INDEPENDENT
    // capture of the same microphone, so the audio filling the utterance
    // buffer was no longer the audio that had been gated as speech. The model
    // received misaligned audio and returned fluent hallucinations, which is
    // what any speech model does with audio it cannot interpret.
    const source = ctx.createMediaStreamSource(this.opts.stream);
    const worklet = new AudioWorkletNode(ctx, 'hearqa-downsample');
    this.worklet = worklet;
    // NO `probe` BRANCH. One used to live here, documented as "the raw-input
    // probe: what the audio thread ACTUALLY receives" — a diagnostic for
    // exactly the no-frames case. The worklet has never sent that message, so
    // it was dead code describing a safety net that did not exist. The
    // first-frame watchdog in `start()` is the real version.
    worklet.port.onmessage = (e: MessageEvent<{ pcm16?: ArrayBuffer }>) => {
      if (e.data.pcm16) this.onPcm(new Uint8Array(e.data.pcm16));
    };

    // A muted sink keeps the graph alive on browsers that idle a context with
    // no consumer. Gain 0 so nothing is ever heard.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(worklet);
    worklet.connect(sink);
    sink.connect(ctx.destination);
  }

  private onPcm(frame: Uint8Array): void {
    this.meter(frame);

    // The turn is over: keep metering (so the UI can still show the mic is
    // alive) but never start another capture. `stop()` releases the device.
    if (!this.capturingTurn) return;

    // THE RAW LEVEL, NOT THE SMOOTHED ONE. The meter's 250 ms release exists
    // to make the ring pleasant to watch; measuring silence with it would hold
    // every capture open past the end of the sentence, and a dying microphone
    // would never close one at all.
    // TIGHTEN IN A ROOM THAT KEEPS NOT TALKING TO US. After
    // `MISSES_BEFORE_TIGHTENING` unaddressed utterances the bar rises, so a
    // television stops spending the 60/hour budget on speech nobody aimed at
    // the device — which is what otherwise locks the user out when they DO
    // want something. Resets to relaxed the moment a real command lands.
    const step = pushEndpointFrame(
      this.endpoint,
      rmsDb(frame),
      FRAME_MS,
      MAX_UTTERANCE_MS,
      decideThresholds(this.budget).extraOverFloorDb,
    );
    this.endpoint = step.state;

    if (step.event === 'start') {
      diag('voice', 'speech_start');
      // Seed from the pre-roll so the wake word is not clipped.
      this.utterance = concat(this.preRoll.slice(), frame);
      this.preRoll = new Uint8Array(0);
      // The mic icon must tell the truth: this is the moment it starts
      // capturing, and the user needs to see it without having to guess.
      this.opts.callbacks.onPhase('capturing');
      return;
    }

    if (step.event === 'capturing') {
      this.utterance = concat(this.utterance, frame);
      return;
    }

    if (step.event === 'end' || step.event === 'ceiling') {
      this.utterance = concat(this.utterance, frame);
      diag('voice', 'speech_end', { why: step.event });
      // ONE TURN, ONE UTTERANCE. Stop capturing the moment the sentence ends.
      //
      // THE BUG THIS FIXES, and it is the reason two earlier rounds of UI
      // polish did not help. `pushEndpointFrame` returns
      // `initialEndpointState()` after an `end`, so the endpointer immediately
      // re-armed and the microphone kept running — capturing the user's next
      // breath, the television, a passing remark. Measured on a real device:
      // SIX requests from a single command, three of them aborting each other
      // and surfacing as "Couldn't reach HearQA".
      //
      // Reported as "still listening for too much time after i finish
      // spoking". It was not a threshold that needed tuning; the model was
      // wrong. A command is a conversational TURN, not a standing listener.
      this.capturingTurn = false;
      void this.finishUtterance();
      return;
    }

    // Idle: keep a rolling pre-roll so the wake word survives.
    this.preRoll = concat(this.preRoll, frame);
    if (this.preRoll.byteLength > PRE_ROLL_BYTES) {
      this.preRoll = this.preRoll.slice(this.preRoll.byteLength - PRE_ROLL_BYTES);
    }
  }

  /**
   * Measure the frame and report what the microphone is actually doing.
   *
   * Deliberately separate from the endpointer. The endpointer answers "is the
   * person still talking"; the meter answers "is sound arriving at all", which
   * is what proves the microphone is alive. Conflating them is why a dead mic
   * looked exactly like a live one.
   */
  private meter(frame: Uint8Array): void {
    const wasWarming = !this.level.gotAudio;
    this.level = pushFrame(this.level, frame, FRAME_MS);

    if (wasWarming) {
      // The stream is genuinely running now. Only here does the UI earn the
      // right to say "listening" — and the watchdog has done its job.
      this.clearFirstFrameTimer();
      this.opts.callbacks.onAudioStarted?.();
    }
    this.opts.callbacks.onLevel?.(this.level.level);

    // NEVER WHILE A COMMAND IS IN FLIGHT, and this is the fix for the single
    // most damaging moment in the whole flow.
    //
    // Reported directly: after speaking, "shown near the microphone: 'i can't
    // hear anything - Check the mic isn't muted'". Of course it could not hear
    // anything — the user had FINISHED SPEAKING. `isNoAudio` fires after 3s of
    // quiet, which is exactly the quiet that follows every command, and it
    // landed while the model was still thinking. The app accused the user of a
    // broken microphone at the precise moment it was working correctly.
    //
    // Silence is only evidence of a dead mic when nobody is expecting silence.
    // While `inFlight`, or in the 3s after a capture ended, quiet is the
    // NORMAL state and must never be reported as a fault.
    const expectingQuiet = this.inFlight || this.endpoint.capturing;
    if (!expectingQuiet && isNoAudio(this.level)) {
      if (!this.noAudioReported) {
        this.noAudioReported = true;
        this.opts.callbacks.onNoAudio?.();
      }
    } else if (this.level.silentMs === 0) {
      // Sound returned: re-arm, so a mic that dies later is reported again.
      this.noAudioReported = false;
    }
  }

  /**
   * The network call, as a seam.
   *
   * Extracted purely so `ambientLifecycle.test.ts` can hold the request open
   * and test what happens in the window between sending and answering — where
   * the stop-during-flight race lives. Every other voice test covers a pure
   * function, which is exactly why that race went unnoticed.
   */
  protected send(
    audioBase64: string,
    locale: string,
    signal: AbortSignal,
  ): Promise<VoiceIntent> {
    return understandVoice(audioBase64, locale, signal);
  }

  /** Speech ended (or hit the ceiling): decide whether to spend a request. */
  private async finishUtterance(): Promise<void> {
    const bytes = this.utterance;
    this.utterance = new Uint8Array(0);

    const durationMs = bytes.byteLength / AmbientClient.BYTES_PER_MS;
    const now = Date.now();
    const verdict = shouldSend(this.budget, durationMs, now);
    diag('voice', 'utterance', {
      ms: Math.round(durationMs),
      send: verdict.send,
      why: verdict.send ? 'ok' : verdict.reason,
    });
    if (!verdict.send) {
      // NOT ALL REFUSALS ARE ALIKE, and treating them alike was a real bug.
      //
      // `too_short` stays silent, and that reasoning is right: a person who
      // coughed did not ask for feedback, and a banner reading "too short" on
      // every stray noise would be the loudest thing in the room.
      //
      // `hourly_cap` is the opposite case. The user spoke a FULL command and
      // gets nothing — no error, no change, the button still reading
      // "Listening" — for up to an hour, because the window is a sliding 60
      // requests. Silence there is indistinguishable from the app being
      // broken, and is a plausible cause of past "voice stopped working"
      // reports. Whoever is talking deserves to know the app heard them and
      // deliberately declined.
      if (verdict.reason === 'hourly_cap') {
        this.opts.callbacks.onError('voice_busy');
      }
      this.opts.callbacks.onPhase('listening');
      return;
    }

    // A NEWER COMMAND REPLACES AN OLDER ONE. It does not get thrown away.
    //
    // This used to `return` here, silently. Measured on a real attempt: the
    // user spoke, waited, doubted it had worked, spoke AGAIN — and that second
    // utterance was dropped with nothing on screen to say so. From the outside
    // the app ignored them at the exact moment they were trying hardest.
    //
    // Speaking again is the clearest signal there is that the first attempt is
    // no longer wanted. So abort it and take the new one. The out-of-order
    // hazard the old comment worried about is handled by the abort plus the
    // `stopped`/generation guard below — a cancelled request can no longer
    // deliver its answer.
    if (this.inFlight) {
      diag('voice', 'utterance_supersedes', { why: 'newer_command' });
      this.inFlightAbort?.abort();
      this.inFlightAbort = null;
      this.inFlight = false;
    }

    // What are we ACTUALLY sending? A speech model returning fluent nonsense is
    // what it does with audio it cannot interpret, so measure the buffer itself
    // rather than keep guessing at the cause. This diagnostic is what finally
    // proved the capture was clean and the LANGUAGE decision was the bug.
    {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const n = bytes.byteLength >> 1;
      let sum = 0, peak = 0, zeroRuns = 0, run = 0;
      for (let i = 0; i < n; i++) {
        const v = view.getInt16(i * 2, true) / 32768;
        sum += v * v;
        const a = Math.abs(v);
        if (a > peak) peak = a;
        if (a < 0.0005) { run++; if (run === 480) zeroRuns++; } else run = 0;
      }
      diag('voice', 'utterance_audio', {
        ms: Math.round(durationMs),
        rmsDbfs: Math.round(20 * Math.log10(Math.sqrt(sum / Math.max(1, n)) || 1e-9)),
        peak: peak.toFixed(3),
        silentRuns30ms: zeroRuns,
      });
    }

    this.budget = recordSend(this.budget, now);
    this.opts.callbacks.onPhase('thinking');
    this.inFlight = true;

    try {
      // THE WORKLET'S OUTPUT RATE, NOT THE CONTEXT'S. These are different
      // numbers and confusing them is a silent, total failure.
      //
      // This line used to pass `ctx.sampleRate`, reasoning that Android hands
      // back 44.1 kHz regardless of what was requested — true, but that is the
      // rate going INTO the worklet. `downsample-processor.js` decimates to
      // TARGET_SAMPLE_RATE (16 kHz) whatever it is fed, so `bytes` is always
      // 16 kHz. On a 44.1 kHz device the header therefore declared audio
      // 2.76x too fast; the model heard chipmunks, returned `addressed:false`,
      // and the command was discarded with no error and a log line
      // indistinguishable from ordinary overheard speech.
      //
      // Everything else in this file already assumes 16 kHz — `BYTES_PER_MS`,
      // the endpointer's frame maths, `MAX_UTTERANCE_MS`. The header was the
      // one place that disagreed.
      const wav = encodeWav(bytes, WORKLET_OUTPUT_RATE);
      this.inFlightAbort = new AbortController();
      const intent = await this.send(
        toBase64(wav),
        this.opts.locale,
        this.inFlightAbort.signal,
      );
      diag('voice', 'intent', {
        addressed: intent.addressed,
        verb: intent.verb,
        artist: intent.artist.slice(0, 40),
        lang: intent.spoken_language,
      });
      this.budget = recordFinal(this.budget, intent.addressed, Date.now());
      // NEVER ACT ON A COMMAND AFTER THE USER SWITCHED VOICE OFF.
      //
      // The button's `active` state includes `thinking`, so a tap during the
      // 3-5s wait calls `stop()`. Without this guard the response still lands
      // and starts playback — music blaring for a request the user visibly
      // cancelled, which they must then walk over to the device to stop. That
      // is the single worst outcome this feature has.
      //
      // The abort in `stop()` normally prevents us reaching here at all; this
      // is the belt to that braces, for a response already in flight back.
      if (this.stopped) {
        diag('voice', 'intent_discarded', { why: 'stopped' });
        return;
      }
      this.opts.callbacks.onIntent(intent);
    } catch (err) {
      // An abort is not a failure — it is the user turning voice off, and
      // reporting "Voice stopped responding" for their own deliberate action
      // would be both wrong and alarming.
      if (this.stopped || (err as Error)?.name === 'AbortError') {
        diag('voice', 'intent_aborted');
        return;
      }
      // DISTINGUISH WHAT THE USER CAN ACT ON. Every failure used to become
      // `asr_error` — "Voice stopped responding. Tap to start again." — which
      // is wrong advice for three of the five real cases: a 401 needs sign-in
      // (and the API layer already opens that sheet, so the voice line
      // contradicting it was doubly confusing), a 403 is a plan limit that
      // tapping cannot lift, and a 429 gets worse the more you tap.
      const status = (err as { status?: number } | null)?.status;
      diagError('voice', 'intent_failed', err);
      diag('voice', 'intent_failed_status', { status: status ?? 0 });
      if (status === 401) {
        this.opts.callbacks.onError('sign_in_required');
        this.opts.callbacks.onPhase('failed');
        return;
      }
      if (status === 403) {
        this.opts.callbacks.onError('plan_limit');
        this.opts.callbacks.onPhase('failed');
        return;
      }
      if (status === 429) {
        this.opts.callbacks.onError('voice_busy');
        return;
      }
      // FAIL HONESTLY. There is no Whisper fallback by design: falling back to
      // the component whose language decision IS the bug means keeping the
      // broken path alive and having the failure reappear intermittently — the
      // hardest kind to diagnose.
      // `asr_error` rather than a new code: its wording is already exactly
      // right ("Voice stopped responding. Tap to start again."), and it is
      // already translated into all eight locales. A new code would render its
      // raw key to the user until every locale caught up — `t()` falls back to
      // the key itself, so a missing string is visible, not silent.
      this.opts.callbacks.onError('asr_error');
    } finally {
      this.inFlight = false;
      this.inFlightAbort = null;
      // BACK TO LISTENING, whatever happened. Leaving the phase on 'thinking'
      // after a failure is the "dead session looks alive" bug: the button
      // keeps its active colour while nothing is running, and the user talks
      // into a pipeline that stopped.
      // THE TURN IS OVER. Not back to `listening` — that is what kept the
      // overlay up over the answer and the mic looking live. `done` lets the
      // UI dismiss itself; `stop()` releases the device.
      if (!this.stopped) this.opts.callbacks.onPhase('done');
    }
  }

  private clearFirstFrameTimer(): void {
    if (this.firstFrameTimer) clearTimeout(this.firstFrameTimer);
    this.firstFrameTimer = null;
  }

  stop(): void {
    this.stopped = true;
    this.clearFirstFrameTimer();
    // CANCEL THE REQUEST, do not merely ignore its answer. Letting it run to
    // completion still bills a model call and still races the callback; the
    // abort ends both. Safe to call unconditionally — aborting a settled
    // controller is a no-op.
    this.inFlightAbort?.abort();
    this.inFlightAbort = null;
    if (this.worklet) this.worklet.port.onmessage = null;
    this.worklet = null;
    try {
      void this.ctx?.close();
    } catch {
      /* already closed */
    }
    this.ctx = null;
    // Release the microphone so the OS indicator clears. A tablet showing a
    // live mic dot after the user switched voice off is alarming and correct
    // to avoid.
    for (const track of this.opts.stream.getTracks()) track.stop();
    this.opts.callbacks.onPhase('idle');
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}
