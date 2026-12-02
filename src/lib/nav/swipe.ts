/**
 * Swipe recognition — the two gestures users actually expect from a player.
 *
 * WHAT SHIPS, AND WHAT DELIBERATELY DOES NOT
 * ==========================================
 * Universal, in every major music app (Spotify, Apple Music, YouTube Music):
 *   - swipe DOWN on the full-screen player  -> collapse to the mini player
 *   - swipe UP on the mini player           -> expand to full screen
 *
 * NOT shipped: swipe left/right to change track. Spotify shipped it, removed
 * it, then re-added it behind a setting — it fights horizontal scrolling and
 * the browser's back gesture, and it is undiscoverable. Visible previous/next
 * buttons stay the route, which is also what keeps this usable without touch.
 *
 * THE EDGE-ZONE TRAP
 * ==================
 * On iOS Safari and Android Chrome a horizontal drag starting within ~20px of
 * the screen edge is the browser's BACK gesture. A recogniser that claims those
 * pixels either fights the browser or swallows navigation. We ignore gestures
 * that START in the edge zone rather than trying to out-argue the platform —
 * and since we only care about VERTICAL swipes, we give up almost nothing.
 *
 * Pure: a gesture is a start point, an end point and a duration, so the whole
 * decision is arithmetic and needs no DOM to test.
 */

export type SwipeDirection = 'up' | 'down' | null;

export interface SwipePoint {
  x: number;
  y: number;
  /** Milliseconds since the gesture began. */
  t: number;
}

export interface SwipeConfig {
  /** Viewport width, for the edge-zone test. */
  viewportWidth: number;
}

/** How far a finger must travel vertically before it counts as a swipe. */
export const SWIPE_MIN_DISTANCE = 60;

/**
 * A swipe must be mostly vertical. 1.5 means the vertical travel has to exceed
 * the horizontal by half again — enough to reject a diagonal drift while
 * scrolling, without demanding an unnaturally straight line.
 */
export const SWIPE_AXIS_RATIO = 1.5;

/**
 * Slower than this is a drag, not a swipe.
 *
 * Long, slow vertical movement is how someone SCROLLS a list. Without a time
 * bound, scrolling the queue inside the full-screen player would dismiss it.
 */
export const SWIPE_MAX_DURATION_MS = 600;

/** Ignore gestures starting this close to an edge — the browser owns them. */
export const EDGE_ZONE_PX = 20;

export function detectSwipe(
  start: SwipePoint,
  end: SwipePoint,
  config: SwipeConfig,
): SwipeDirection {
  // THE BROWSER'S GESTURE WINS. Claiming the edge zone is how an app breaks
  // back-navigation, and no vertical swipe needs to start there.
  if (start.x <= EDGE_ZONE_PX || start.x >= config.viewportWidth - EDGE_ZONE_PX) {
    return null;
  }

  const dy = end.y - start.y;
  const dx = end.x - start.x;
  const duration = end.t - start.t;

  if (duration > SWIPE_MAX_DURATION_MS) return null;
  if (Math.abs(dy) < SWIPE_MIN_DISTANCE) return null;
  // Mostly-vertical, or it is a horizontal scroll that happened to drift.
  if (Math.abs(dy) < Math.abs(dx) * SWIPE_AXIS_RATIO) return null;

  return dy > 0 ? 'down' : 'up';
}

/**
 * Should this gesture be allowed to dismiss a scrollable panel?
 *
 * A full-screen player contains a scrollable queue. Swiping down inside it
 * when it is scrolled halfway means "scroll up", not "close the player" — so
 * the dismiss only applies when the content is already AT THE TOP. This is the
 * same rule native bottom sheets use, and skipping it makes the panel feel
 * like it closes at random.
 */
export function mayDismiss(scrollTop: number): boolean {
  return scrollTop <= 0;
}
