/**
 * What to do when the OS says something else wants the speaker.
 *
 * WHY THIS IS A SEPARATE, PURE MODULE
 * ===================================
 * The engine that plays nearly every track — the YouTube iframe — has no audio
 * focus handling at all. ExoPlayer gets ducking, pause-for-calls and
 * pause-on-unplug for free from `handleAudioFocus = true`; the WebView path
 * got none of it, so on the APK a phone call talked over the music and pulling
 * headphones blasted the phone speaker.
 *
 * The DECISION (what a focus change means) is pure and belongs here, testable
 * without a device. The EFFECT (actually pausing) lives in the singleton. Same
 * split as `queueLogic` and `recovery`.
 *
 * RESUMING IS THE SUBTLE HALF. A transient loss — a call, a voice assistant —
 * should resume afterwards, but ONLY if we were playing when it started.
 * Resuming unconditionally on `gain` would start music the user had paused
 * themselves before the call, which is worse than not resuming at all.
 */

/** The change the OS reported, as emitted by `AudioFocusPlugin`. */
export type FocusChange = 'loss' | 'lossTransient' | 'duck' | 'gain' | 'becomingNoisy';

export type FocusAction =
  /** Stop for good — another app owns the speaker now. */
  | { kind: 'pause'; resumable: false }
  /** Pause, and remember to resume when focus comes back. */
  | { kind: 'pause'; resumable: true }
  /** Quieten without stopping (a navigation prompt over the top). */
  | { kind: 'duck' }
  /** Restore volume, and resume only if a transient loss paused us. */
  | { kind: 'restore'; resume: boolean }
  /** Nothing to do. */
  | { kind: 'none' };

export interface FocusState {
  /** Were we playing when focus was lost? Drives whether `gain` resumes. */
  pausedByTransientLoss: boolean;
}

export function focusAction(change: FocusChange, state: FocusState): FocusAction {
  switch (change) {
    case 'loss':
      // Permanent: another music app took over. Do not arm a resume — the user
      // is not coming back to us on their own.
      return { kind: 'pause', resumable: false };
    case 'lossTransient':
      return { kind: 'pause', resumable: true };
    case 'becomingNoisy':
      // Headphones unplugged. NOT a focus loss — the OS does not take focus
      // for this, which is exactly why it needs its own branch. Never
      // resumable: the user pulled the cable, they do not want it back on the
      // speaker when they plug in again.
      return { kind: 'pause', resumable: false };
    case 'duck':
      return { kind: 'duck' };
    case 'gain':
      return { kind: 'restore', resume: state.pausedByTransientLoss };
  }
}

/** How the remembered state moves. Kept beside the action so the two cannot drift. */
export function nextFocusState(
  change: FocusChange,
  state: FocusState,
  isPlaying: boolean,
): FocusState {
  switch (change) {
    case 'lossTransient':
      // Only arm the resume if there was something to resume. A call arriving
      // while already paused must not start music when it ends.
      return { pausedByTransientLoss: isPlaying };
    case 'loss':
    case 'becomingNoisy':
    case 'gain':
      return { pausedByTransientLoss: false };
    case 'duck':
      // Ducking never pauses, so it must not touch the resume flag — a duck
      // during a transient loss would otherwise erase the pending resume.
      return state;
  }
}
