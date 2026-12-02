'use client';

/**
 * The ring that shows the microphone is alive.
 *
 * WHY IT IS DRIVEN BY REAL AUDIO
 * ==============================
 * A pulse on a CSS timer is the easy version and it is worse than nothing: it
 * looks exactly the same whether the mic is working, muted at the OS level, or
 * held by another app. That indistinguishability is the bug — a real phone
 * produced four silent failures and the UI never stopped looking healthy.
 * This ring only moves when sound is actually arriving, so a still ring is
 * information.
 *
 * WHY IT DOES NOT RE-RENDER
 * =========================
 * The level arrives ~10 times a second. Putting that in React state would
 * re-render the player, queue and rails on every frame for a decoration.
 * Instead this subscribes to a plain box and writes a CSS custom property on
 * one element — no reconciliation at all.
 *
 * ONLY `transform` AND `opacity` ANIMATE. Both are composited on the GPU;
 * animating width/height/box-shadow instead would force layout or paint every
 * frame and produce exactly the lag this is meant to disprove.
 */

import { useEffect, useRef } from 'react';
import type { AmbientPhase } from '../lib/voice/AmbientClient';

export interface LevelSource {
  get(): number;
  subscribe(fn: (v: number) => void): () => void;
}

interface Props {
  phase: AmbientPhase;
  levelBox: LevelSource;
  /** Rendered inside the ring — the button's own icon. */
  children: React.ReactNode;
}

export function MicOrb({ phase, levelBox, children }: Props) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // WRITTEN ON THE CONTAINER, NOT THE ICON — and that one word is the whole
    // bug. `--mic-level` used to be set on the `.mic-orb` span, which is the
    // ring's SIBLING. Custom properties inherit DOWN the tree, never sideways,
    // so `.mic-orb-ring` always resolved its `var(--mic-level, 0)` fallback:
    // `scale(1)`, `opacity: 0.25`, frozen. The amplitude ring has never moved,
    // in this component or in `VoiceOverlay`.
    //
    // That is why the capture feedback still read as dead after the phase was
    // fixed: the ring was being shown at the right moment and simply had no
    // signal. Setting it on the common ancestor makes both the ring and the
    // icon inherit it.
    const apply = (v: number) => el.style.setProperty('--mic-level', v.toFixed(3));
    apply(levelBox.get());
    return levelBox.subscribe(apply);
  }, [levelBox]);

  // THE RING MUST BE UP WHILE THE USER IS ACTUALLY SPEAKING.
  //
  // This read `phase === 'listening'` alone — and capture sets the phase to
  // `capturing`. So the amplitude ring was hidden during the ONE moment it
  // exists for. Reported directly, and it is the worst kind of bug because
  // the feature worked: "the icon of capturing is real bad, i was insecure my
  // voice was really being captured".
  //
  // `listening` (armed, waiting) also shows it, so the ring answers "is this
  // microphone alive" even before anyone speaks — a flat ring is information
  // too. `starting` still does not: there is no level yet, and a still ring
  // during warm-up would claim to hear something it cannot.
  const live = phase === 'listening' || phase === 'capturing';

  return (
    <span
      ref={ref}
      // AN EXPLICIT BOX, so the ring has something to fill.
      //
      // This span had NO size class, so it shrink-wrapped to the 18px icon —
      // and the ring is `inset-0`, so the ring was 18px too: a disc inscribed
      // INSIDE the icon's own box, cutting the microphone glyph's corners.
      // Reported as "our microphone icon is bad ... usually the microphone
      // icon is not cutted and the button is more featured by a circle outside
      // it". The circle was inside it.
      //
      // 44px is the tap-target minimum the button already uses, and an 18px
      // icon inside it gives the same ~0.4 icon-to-circle ratio that makes the
      // full-screen overlay's mic read correctly.
      className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center">
      {/*
        THE LEVEL RING. Scale is driven entirely by --mic-level.

        `will-change: transform` promotes it to its own layer so the 10Hz
        updates never repaint the button beneath it.

        Under `prefers-reduced-motion` the scale is pinned and OPACITY carries
        the signal instead. The common over-correction is to remove the
        feedback altogether, which strips the "I can hear you" cue from exactly
        the people most likely to depend on it. Reduced motion means less
        movement, not less information.
      */}
      {live && (
        <span
          aria-hidden="true"
          className="mic-orb-ring pointer-events-none absolute inset-0 rounded-full"
        />
      )}
      {/*
        THE CIRCLE, PRESENT IN EVERY STATE. Previously the only circular thing
        was the ring, which renders solely while listening — so at rest the
        control was a bare glyph with no affordance at all, and nothing said
        "press this to speak". A press-to-talk control reads as a circle first
        and an icon second.
      */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full bg-white/10"
      />
      <span className="mic-orb relative inline-flex items-center justify-center">
        {children}
      </span>
    </span>
  );
}
