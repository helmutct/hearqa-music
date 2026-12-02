/**
 * Where always-listening "Adi" belongs — and where it does not.
 *
 * THE DEFECT
 * ==========
 * The only gate was `Boolean(navigator.mediaDevices?.getUserMedia)`, which is
 * a BROWSER-API check standing in for a PRODUCT decision. Every desktop
 * browser passes it trivially, so the button was offered on a laptop, where
 * tapping it costs:
 *
 *   - a ~15.8 MB download (a 12 MB ONNX runtime + a 2 MB Silero model),
 *   - a persistent WebSocket to our ASR,
 *   - continuous VAD inference on the audio thread, and
 *   - EVERY utterance in the room uploaded for transcription — the wake match
 *     is transcript-based, so only the REJECTION is local.
 *
 * On a counter-top tablet that is the product: your hands are wet, the screen
 * is across the kitchen, and talking is the only sensible input. On a laptop
 * two feet from a keyboard it is a cost with no matching benefit, and it bills
 * Groq at a ten-second minimum per utterance (see `ambientBudget.ts`).
 *
 * WHY NOT JUST "IS IT NATIVE"
 * ===========================
 * Because the PWA is a real install target. Someone who installs the app on a
 * tablet home screen gets the same appliance, and `isNative()` is false there.
 * So the question is not "is this the APK" but "is this device being used as
 * an appliance" — the APK always is; an installed PWA on a touch device is.
 *
 * MEASURED AND REJECTED: moving the wake word to Android's own recogniser
 * would not save any of this. Hardware hotword offload
 * (`AlwaysOnHotwordDetector`, SoundTrigger DSP) is restricted to the system's
 * designated voice service, so a third-party app must do continuous CPU
 * capture and software VAD regardless. The cost is inherent, so the fix is to
 * stop paying it where it buys nothing rather than to re-engineer it.
 *
 * Push-to-talk voice SEARCH is unaffected and stays everywhere — it opens the
 * mic for one utterance on a tap, which is exactly what a keyboard-adjacent
 * device should offer.
 */

export interface AmbientContext {
  /** Running inside the Capacitor shell (the APK). */
  isNative: boolean;
  /** Installed to the home screen rather than open in a browser tab. */
  isStandalone: boolean;
  /** The primary pointer is a finger — a phone or tablet, not a mouse. */
  isCoarsePointer: boolean;
  /** The browser can open a microphone at all. */
  hasMic: boolean;
}

/**
 * Oferecer o botão de MICROFONE — que é outra pergunta.
 *
 * ⚠️ AS DUAS ESTAVAM COLAPSADAS NUMA SÓ, e o fundador achou abrindo o app no
 * Mac dele: *"nao vejo o botao de ativar voz no meu mac pra chamar pra pedir
 * por microfone"*. `useAmbient` calculava `supported` com
 * `shouldOfferAmbient`, e `AmbientMicButton` faz `if (!supported) return null`
 * — então a decisão sobre ESCUTA CONTÍNUA apagava o botão de TOQUE junto.
 *
 * E o docstring deste arquivo já prometia o contrário, na última linha: *"Push
 * to talk voice SEARCH is unaffected and stays everywhere — it opens the mic
 * for one utterance on a tap, which is exactly what a keyboard-adjacent device
 * should offer."* A promessa estava escrita; o código não a cumpria.
 *
 * São perguntas diferentes porque os CUSTOS são diferentes:
 *
 *     escuta contínua   WebSocket aberto, VAD rodando, TODA fala da sala
 *                       enviada para transcrever — caro, e só vale num
 *                       aparelho de bancada
 *     toque             uma fala, uma vez, quando a pessoa pediu — o que
 *                       qualquer aparelho com microfone deve oferecer
 *
 * Medido no Mac do fundador: `hasMic: true`, `isSecureContext: true`. O
 * navegador abre o microfone sem problema; só faltava o botão.
 */
export function shouldOfferPushToTalk(ctx: AmbientContext): boolean {
  // A única condição que importa: dá para abrir um microfone?
  //
  // `getUserMedia` exige origem segura, e o navegador pede permissão na
  // primeira vez — ou seja, o próprio navegador já faz o controle que
  // importa. Um "não" do usuário vira `NotAllowedError`, que `useAmbient` já
  // traduz para uma mensagem acionável.
  return ctx.hasMic;
}

export function shouldOfferAmbient(ctx: AmbientContext): boolean {
  // No microphone, no feature — this part was always right.
  if (!ctx.hasMic) return false;
  // The APK is an appliance by definition.
  if (ctx.isNative) return true;
  // APK ONLY — and this is a capability judgement, not just a product one.
  //
  // Ambient listening needs a runtime RECORD_AUDIO grant, which only the
  // native shell can request (`AudioFocusPlugin.ensureMicrophone`). A PWA gets
  // the WebView/browser prompt, which on Android "can only grant what the app
  // process already holds" — the documented no-op that produced a real report
  // of four silent failures in a row.
  //
  // So an installed PWA would be offered a button that lands in exactly that
  // dead end. Offering a feature that cannot reliably work is worse than not
  // offering it; push-to-talk voice search stays available on every platform.
  return false;
}
