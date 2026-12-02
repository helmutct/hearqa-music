/**
 * The `AudioFocus` Capacitor plugin, behind a web-safe surface.
 *
 * Audio focus is an Android concept. On the web the browser arbitrates the
 * speaker itself (and pauses us on a call at the OS level), so every function
 * here is a no-op off the APK — callers need no platform branch, exactly like
 * `navHistory` in `lib/nav/history.ts`.
 *
 * WHY A BRIDGE FILE RATHER THAN CALLING THE PLUGIN INLINE: `registerPlugin`
 * returns a proxy that REJECTS at call time on web ("not implemented"), which
 * would turn a missing platform into a runtime error inside the player's hot
 * path. Resolving to nothing is the honest web behaviour.
 */

import { registerPlugin } from '@capacitor/core';
import { diagError } from '../../lib/diag';
import { isAndroidNative } from '../../webShell/platform';
import type { FocusChange } from '../audioFocus';

interface AudioFocusPlugin {
  request(): Promise<{ granted: boolean }>;
  abandon(): Promise<void>;
  setKeepAwake(opts: { keep: boolean }): Promise<void>;
  ensureNotifications(): Promise<{ granted: boolean }>;
  ensureMicrophone(): Promise<{ granted: boolean }>;
  addListener(
    event: 'audioFocus',
    fn: (data: { change: FocusChange }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const plugin = registerPlugin<AudioFocusPlugin>('AudioFocus');

/** True only where the plugin actually exists. */
export function hasAudioFocus(): boolean {
  return isAndroidNative();
}

/** Take focus. Safe to call repeatedly — the native side is idempotent. */
export async function requestAudioFocus(): Promise<void> {
  if (!hasAudioFocus()) return;
  try {
    await plugin.request();
  } catch {
    // Focus is an enhancement: failing to get it must never stop playback.
    // The user pressed play; the worst case is the old behaviour.
  }
}

export async function abandonAudioFocus(): Promise<void> {
  if (!hasAudioFocus()) return;
  try {
    await plugin.abandon();
  } catch {
    /* nothing to release */
  }
}

/**
 * Subscribe to focus changes. Returns a no-op unsubscribe on web.
 *
 * ⚠️ ERA A ÚNICA FUNÇÃO DESTE FICHEIRO SEM `try/catch`, e a única cuja falha
 * é INVISÍVEL. As outras seis degradam para "não aconteceu" e o pior caso é o
 * comportamento antigo; esta, se o registo rejeitar, deixa o app sem saber
 * nada sobre o foco de áudio — e o comentário do sítio que a chama diz o que
 * isso custa: *"a phone call talked over the music and pulling headphones
 * blasted the phone speaker"*.
 *
 * Um `void promise` sem `.catch` também dá uma rejeição não tratada, que no
 * WebView aparece como erro solto e não diz a ninguém o que falhou.
 *
 * ⚠️ E O `remove` TINHA UMA SEGUNDA FALHA, mais subtil: quem cancelasse ANTES
 * de a promessa resolver não cancelava nada — `remove` ainda era `undefined`,
 * o `?.()` não fazia nada, e o ouvinte ficava registado para sempre. É a mesma
 * corrida que o `useFocusTrap` pagou (`decisoes-medidas §4.109`): um `await`
 * que resolve depois da limpeza precisa de uma bandeira, não de um `?.`.
 */
export function onAudioFocusChange(fn: (change: FocusChange) => void): () => void {
  if (!hasAudioFocus()) return () => {};
  let remove: (() => Promise<void>) | undefined;
  let cancelado = false;
  void plugin
    .addListener('audioFocus', ({ change }) => fn(change))
    .then((handle) => {
      // Cancelado antes de resolver: desfaz já, senão o ouvinte fica órfão.
      if (cancelado) {
        void handle.remove().catch(() => {});
        return;
      }
      remove = handle.remove;
    })
    .catch((err: unknown) => {
      // ⚠️ REPORTADO, NUNCA ENGOLIDO. Sem foco de áudio o app continua a
      // tocar — mas perde o pause na chamada e o pause ao tirar os
      // auscultadores, e nada no ecrã o explica. `diag.ts` existe para que
      // isto apareça no `adb logcat` em vez de se descobrir pelo sintoma.
      diagError('player', 'audio_focus_listener_failed', err);
    });
  return () => {
    cancelado = true;
    void remove?.().catch(() => {});
  };
}

/**
 * Keep the screen on, or let it sleep, inside the APK.
 *
 * The web Wake Lock API cannot clear `FLAG_KEEP_SCREEN_ON`, which
 * `MainActivity` sets on every launch — so without this the battery policy is
 * silently overridden on the one platform it matters most for. No-op on web,
 * where the Wake Lock API is the whole mechanism.
 */
export async function setNativeKeepAwake(keep: boolean): Promise<void> {
  if (!hasAudioFocus()) return;
  try {
    await plugin.setKeepAwake({ keep });
  } catch {
    // Keeping the screen on is a comfort, never correctness — an older build
    // without this method must not break playback.
  }
}

/**
 * Ask for the notification permission, at the moment it is needed.
 *
 * NOTHING REQUESTED THIS BEFORE. On API 33+ a missing grant means no
 * notification, and a `MediaSessionService` with no notification means no
 * foreground service and no lock-screen controls at all — the manifest comment
 * claimed this was "Requested at first playback" and that code did not exist.
 *
 * Called at the first NATIVE track rather than at launch: a prompt with no
 * context is the classic route to a permanent denial, and a denial here costs
 * the lock-screen controls for good. Resolves either way — losing the
 * notification must never stop the music.
 */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (!hasAudioFocus()) return true;
  try {
    return (await plugin.ensureNotifications()).granted;
  } catch {
    return false;
  }
}

/**
 * Ask for the microphone, on the tap that wants it.
 *
 * The WebView cannot do this itself: `MainActivity`'s WebChromeClient can only
 * grant what the app PROCESS already holds, so without this `getUserMedia`
 * failed as a bare NotAllowedError with no dialog ever shown.
 */
export async function ensureMicPermission(): Promise<boolean> {
  if (!hasAudioFocus()) return true;
  try {
    return (await plugin.ensureMicrophone()).granted;
  } catch {
    return false;
  }
}
