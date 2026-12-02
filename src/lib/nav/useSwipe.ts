'use client';

/**
 * Binds the swipe decisions from `swipe.ts` to real pointer events.
 *
 * POINTER EVENTS, NOT TOUCH EVENTS: `pointerdown/up` covers touch, pen and
 * mouse-drag in one path and gives `pointerType` for free, so a mouse drag on
 * a desktop never counts as a swipe.
 */

import { useCallback, useRef } from 'react';
import { detectSwipe, mayDismiss, type SwipeDirection } from './swipe';

export interface SwipeHandlers {
  onSwipeDown?: () => void;
  onSwipeUp?: () => void;
  /** Element whose scroll position gates a downward dismiss. */
  scrollRef?: { current: HTMLElement | null };
}

export function useSwipe({ onSwipeDown, onSwipeUp, scrollRef }: SwipeHandlers) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    // A MOUSE DRAG IS NOT A SWIPE. On a desktop, dragging to select text or to
    // scrub would otherwise collapse the player.
    if (e.pointerType === 'mouse') {
      start.current = null;
      return;
    }
    start.current = { x: e.clientX, y: e.clientY, t: Date.now() };
  }, []);

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;

      const dir: SwipeDirection = detectSwipe(
        from,
        { x: e.clientX, y: e.clientY, t: Date.now() },
        { viewportWidth: window.innerWidth },
      );
      if (!dir) return;

      if (dir === 'down') {
        // Only when the content is already at the top — otherwise a swipe down
        // through a scrolled queue means "scroll", not "close".
        if (scrollRef && !mayDismiss(scrollRef.current?.scrollTop ?? 0)) return;
        onSwipeDown?.();
      } else {
        onSwipeUp?.();
      }
    },
    [onSwipeDown, onSwipeUp, scrollRef],
  );

  // `onPointerCancel` matters: the OS steals the pointer when its own gesture
  // wins (the back-swipe, a notification pull). Without clearing here the next
  // pointerup would be measured against a stale start point.
  const onPointerCancel = useCallback(() => {
    start.current = null;
  }, []);

  return { onPointerDown, onPointerUp, onPointerCancel };
}
