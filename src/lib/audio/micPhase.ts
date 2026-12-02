/**
 * Unified mic state machine.
 *
 * Before this type existed, the mic surface was driven by three independent
 * values exposed from `WebTranscriptionRouter`:
 *
 *   - `isRecording: boolean`
 *   - `connectionState: 'idle' | 'connecting' | 'active' | 'reconnecting' | 'failed'`
 *   - `error: string | null`
 *
 * They drifted out of sync in real failure modes. The most reproducible case
 * is: user clicks mic → `connectionState` flips to `connecting` and a
 * "Initializing microphone…" status string is emitted to the session feed →
 * `MicVAD.new()` throws (slow connection, WASM compile failure, etc.) →
 * `stopRecordingInternal()` runs and sets `isRecording=false` → the router's
 * `connectionState` is NOT reset, so the spinner keeps spinning while the
 * status text reverts to "Tap to start mic". That mismatch is exactly what
 * the user sees as "flickering between Initializing and Tap to start mic
 * while the spinner spins forever."
 *
 * `MicPhase` is the single source of truth. The router computes it from its
 * existing internal state PLUS a new sub-phase emitted by `useGroqTranscription`
 * during the cold init path, and guarantees (via try/finally cleanup) that
 * the phase always settles into `idle` or `failed` whenever recording stops
 * or fails.
 *
 * Discriminated union (not flat enum) so each variant can carry the data the
 * UI needs for that step — progress bytes during model load, attempt counter
 * during reconnect, error reason for terminal failure.
 */

export type MicPhase =
  | { kind: 'idle' }
  | { kind: 'requesting-permission' }
  | { kind: 'loading-model'; loadedBytes?: number; totalBytes?: number }
  | { kind: 'initializing' }
  | { kind: 'active' }
  | { kind: 'reconnecting'; attempt: number; max: number }
  | { kind: 'failed'; reason: string };

/**
 * True when the user-visible spinner should be running. Both pre-active
 * init phases and the reconnecting state share this.
 */
export function isSpinnerPhase(phase: MicPhase): boolean {
  return (
    phase.kind === 'requesting-permission' ||
    phase.kind === 'loading-model' ||
    phase.kind === 'initializing' ||
    phase.kind === 'reconnecting'
  );
}

/**
 * True when the user can cancel the init flow. We allow cancel during the
 * pre-active phases — once active, the mic button itself stops recording so
 * a separate Cancel control would be redundant.
 */
export function isCancellablePhase(phase: MicPhase): boolean {
  return (
    phase.kind === 'requesting-permission' ||
    phase.kind === 'loading-model' ||
    phase.kind === 'initializing'
  );
}

/**
 * i18n key (under the `mic.phase.*` namespace in `messages/user/{locale}.json`)
 * for the status label next to the mic button. The router exposes both the
 * raw phase (for component branching) and the rendered label so consumers
 * don't all redo this mapping.
 */
export function phaseI18nKey(phase: MicPhase): string {
  switch (phase.kind) {
    case 'idle': return 'mic.phase.idle';
    case 'requesting-permission': return 'mic.phase.requestingPermission';
    case 'loading-model': return 'mic.phase.loadingModel';
    case 'initializing': return 'mic.phase.initializing';
    case 'active': return 'mic.phase.active';
    case 'reconnecting': return 'mic.phase.reconnecting';
    case 'failed': return 'mic.phase.failed';
  }
}
