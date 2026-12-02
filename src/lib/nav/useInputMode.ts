'use client';

/**
 * The current input modality, as React state.
 *
 * SEPARATE FILE because `inputMode.ts` is deliberately framework-free — it runs
 * from `installInputModeTracking()` at boot, outside React, and importing React
 * there would drag the whole module into any non-React consumer. Same split as
 * `playerLayout.ts` / `usePlayerLayout.ts`.
 *
 * Subscribes rather than reading once: a session genuinely changes modality —
 * a laptop user picks up a trackpad, an Android TV user switches between remote
 * and a paired mouse — and a component that read the mode at mount would show
 * the wrong affordance for the rest of that session.
 */

import { useEffect, useState } from 'react';

import { getInputMode, onInputModeChange, type InputMode } from './inputMode';

export function useInputMode(): InputMode {
  const [mode, setMode] = useState<InputMode>(getInputMode);
  useEffect(() => {
    // The tracker may have changed the mode between the first render and this
    // effect (a `pointermove` during hydration is enough), so re-read before
    // subscribing rather than trusting the initial value.
    setMode(getInputMode());
    return onInputModeChange(setMode);
  }, []);
  return mode;
}
