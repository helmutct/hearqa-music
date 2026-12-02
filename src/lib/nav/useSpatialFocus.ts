'use client';

/**
 * Makes one element navigable by the D-pad — and a no-op everywhere else.
 *
 * A component calls this once and spreads the result. On a remote the element
 * joins the spatial graph; on web the hook returns nothing at all, so the
 * roving-tabindex model in `roving.ts` is left completely untouched.
 *
 * WHY A WRAPPER RATHER THAN CALLING `useFocusable` DIRECTLY: `useFocusable` is
 * a hook, so it cannot be called conditionally — but its side effects MUST be
 * conditional, or every element registers itself in a spatial graph that is
 * not running. The hook always runs; only its `focusable` flag flips.
 */

import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { isSpatialActive } from './spatial';

export interface SpatialProps {
  /** Stable, unique name for this focusable. */
  focusKey: string;
  /** Called when the D-pad centre / Enter fires on it. */
  onEnter?: () => void;
  /** Keeps arrow keys inside this subtree (a rail, a dialog). */
  isFocusBoundary?: boolean;
}

export function useSpatialFocus({ focusKey, onEnter, isFocusBoundary }: SpatialProps) {
  const active = isSpatialActive();
  const { ref, focused } = useFocusable({
    focusKey,
    // The one line that keeps the two models apart. Off the APK nothing is
    // focusable, so Norigin has an empty graph and cannot move anything.
    focusable: active,
    onEnterPress: onEnter,
    isFocusBoundary: isFocusBoundary && active,
    // Scroll the newly focused element into view: a D-pad routinely lands on
    // something below the fold, and without this the focus ring is off-screen
    // and the app looks frozen.
    onFocus: ({ node }) => {
      node?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    },
  });

  return {
    ref,
    focused: active && focused,
    // `data-spatial-focused` rather than a class, so styling stays in CSS and
    // this hook never has to know what a focus ring looks like.
    'data-spatial-focused': active && focused ? '' : undefined,
  };
}
