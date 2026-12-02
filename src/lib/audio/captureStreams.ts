/**
 * Microphone acquisition, and nothing else.
 *
 * A NARROWED PORT of `hearqa-website/src/features/live-audio/captureStreams.ts`.
 * That module also owns `getDisplayMedia` for tab audio, screen frames and
 * screen recording — all of which belong to the interview product and none of
 * which this app has any use for. Copying them would import a surface nobody
 * here maintains.
 *
 * WHY THIS IS A SEPARATE MODULE AT ALL, rather than a `getUserMedia` call at
 * the point of use: the browser requires a DIRECT user gesture for the first
 * `getUserMedia` on an origin, and any `await` between the click and the call
 * breaks the chain. Keeping acquisition in one function makes the rule
 * enforceable — call sites acquire the stream synchronously in the handler and
 * pass it down, rather than awaiting their way into a silent failure that
 * surfaces as the useless message "Not supported".
 */

/**
 * The constraint stack, and every value in it is deliberate.
 *
 * WHO ACTUALLY RECEIVES THIS AUDIO, because the reasoning below reads as if it
 * were Whisper and in THIS app it is not. The website ports this file for the
 * interview product, which does use Whisper-class ASR; the music app posts the
 * captured WAV to `/v1/voice/understand`, which hands it to **Gemini**.
 *
 * The conclusions survive the swap, and it is worth saying why rather than
 * leaving the next reader to re-derive it:
 *
 *   - Gemini's documented native input is 16-bit little-endian PCM, 16 kHz
 *     MONO — which is exactly what `downsample-processor.js` emits. Anything
 *     multi-channel is combined by the API anyway, so mono here is not a
 *     limitation, it is the target shape.
 *   - AGC and browser NS are pre-processors tuned for a human listener on a
 *     phone call. They are lossy in the direction any speech MODEL cares about,
 *     and a multimodal model is not less sensitive to that than an ASR — it
 *     also reads prosody and non-speech sound, which NS is designed to remove.
 *   - So the rule is unchanged: hand the model the cleanest unmodified capture
 *     and let it decide. Sensitivity is tuned at the endpointer's THRESHOLD,
 *     which costs the audio nothing.
 *
 * `noiseSuppression: false` and `autoGainControl: false` look like mistakes and
 * are not. Anyone reconstructing this from memory will "fix" them, so:
 *
 *   - **AGC** continuously renormalises level, which shifts the spectral floor
 *     mid-utterance. Whisper is trained on natural dynamics and reads that
 *     movement as signal.
 *   - **Browser NS** is RNNoise, tuned for human listeners on a phone call. It
 *     removes exactly the low-energy detail a transcription model uses;
 *     measured degradation on Whisper-class models runs from ~1% to ~47% WER
 *     depending on material.
 *   - **EC ESTAVA ON e passou a OFF**, e o parágrafo anterior já continha o
 *     motivo sem tirar a conclusão: "on Android this app plays through
 *     ExoPlayer in a separate process and YouTube through an iframe, neither
 *     of which WebRTC can see". Ou seja, o cancelador não cancelava NADA aqui
 *     — e cobrava caro por isso.
 *
 *     O QUE ELE COBRAVA, relatado pelo fundador ("aperto o microfone e a
 *     música fica muda") e confirmado no aparelho:
 *
 *         rec update riid:11063 uid:10470 session:12017
 *           src:VOICE_COMMUNICATION not silenced pack:com.hearqa.music
 *
 *     Pedir `echoCancellation` faz o Chromium abrir a captura como
 *     `VOICE_COMMUNICATION`, e o Android abaixa/silencia o áudio de MÍDIA
 *     enquanto existir uma gravação em modo comunicação. O silêncio não é do
 *     app: é a política de foco do sistema, disparada por uma constraint que
 *     não tinha nada para cancelar.
 *
 *     `MEDIA_STREAM_DEFAULT` (o que se obtém sem a constraint) não muda o modo
 *     de áudio, então a música segue tocando enquanto a pessoa fala — que é o
 *     comportamento pedido. O auto-escuta continua resolvido por GATING, como
 *     o parágrafo original já dizia, e não por cancelamento.
 *
 * 48 kHz mono because the downsample worklet decimates from it. The worklet
 * copes with any rate ≥32 kHz (its `decimStep` is a fractional division), but
 * asking for the rate we expect keeps the common path exact.
 */
export const MIC_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  sampleRate: 48000,
  // OFF — ver o bloco acima. Ligado, o Android abre a captura como
  // `VOICE_COMMUNICATION` e silencia a música durante toda a fala.
  echoCancellation: false,
  // STILL OFF, and the note above is why — it is measured, and AGC/NS cost
  // real transcription accuracy. The VAD's sensitivity is fixed at the
  // THRESHOLD instead (see `ambientBudget.ts`), which is free: it changes
  // what counts as speech without touching the audio Whisper receives.
  noiseSuppression: false,
  autoGainControl: false,
};

/** The AudioContext rate the worklet is built around. */
export const CAPTURE_SAMPLE_RATE = 48000;

/**
 * Open the microphone.
 *
 * MUST BE CALLED SYNCHRONOUSLY FROM A USER GESTURE — the first statement in
 * the click handler, before any `await`. See the module note above.
 *
 * Throws whatever `getUserMedia` throws; `classifyVadError` in `./vadErrors`
 * turns that into a code the UI can act on, so callers do not pattern-match
 * error strings themselves.
 */
export function acquireMicStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new Error('mic_unsupported'));
  }
  return navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS, video: false });
}
