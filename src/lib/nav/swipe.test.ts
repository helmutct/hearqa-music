/**
 * Swipe-to-dismiss must not fight the browser or the scroll.
 *
 * The two gestures shipped are the universal ones — down to collapse the
 * full-screen player, up to expand the mini player. Swipe-to-change-track is
 * deliberately absent: Spotify shipped it, removed it, and re-added it behind
 * a setting, because it fights horizontal scroll and the back gesture.
 *
 * The failure modes these pin are all "the app feels haunted": a panel that
 * closes while you scroll it, a back-swipe that does nothing, a diagonal
 * scroll that dismisses the screen.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  detectSwipe,
  mayDismiss,
  EDGE_ZONE_PX,
  SWIPE_MAX_DURATION_MS,
  SWIPE_MIN_DISTANCE,
} from './swipe';

const CONFIG = { viewportWidth: 400 };
const swipe = (fromX: number, fromY: number, toX: number, toY: number, ms = 200) =>
  detectSwipe({ x: fromX, y: fromY, t: 0 }, { x: toX, y: toY, t: ms }, CONFIG);

test('a clear downward swipe is recognised', () => {
  assert.equal(swipe(200, 100, 205, 300), 'down');
});

test('a clear upward swipe is recognised', () => {
  assert.equal(swipe(200, 300, 195, 100), 'up');
});

test('a gesture starting at the screen edge is left to the browser', () => {
  // On iOS Safari and Android Chrome this is the BACK gesture. Claiming it
  // either breaks navigation or loses the fight — and no vertical swipe needs
  // to start there.
  assert.equal(swipe(EDGE_ZONE_PX - 1, 100, 200, 300), null, 'left edge');
  assert.equal(swipe(400 - EDGE_ZONE_PX + 1, 100, 200, 300), null, 'right edge');
  // One pixel inside the zone is ours again — kept vertical, because a swipe
  // that also travels 179px sideways is correctly rejected by the axis rule
  // and would prove nothing about the edge zone.
  assert.equal(swipe(EDGE_ZONE_PX + 1, 100, EDGE_ZONE_PX + 6, 300), 'down');
});

test('a short movement is a tap, not a swipe', () => {
  assert.equal(swipe(200, 100, 200, 100 + SWIPE_MIN_DISTANCE - 1), null);
});

test('a slow drag is a scroll, not a swipe', () => {
  // Without this bound, scrolling the queue inside the full-screen player
  // would dismiss it — long slow vertical movement IS scrolling.
  assert.equal(swipe(200, 100, 200, 400, SWIPE_MAX_DURATION_MS + 1), null);
  assert.equal(swipe(200, 100, 200, 400, SWIPE_MAX_DURATION_MS - 1), 'down');
});

test('a mostly-horizontal drag is not a vertical swipe', () => {
  // A diagonal drift while scrolling a rail must not close the player.
  assert.equal(swipe(200, 100, 400, 200), null);
});

test('dismissal only applies when the content is at the top', () => {
  // The same rule native bottom sheets use. Swiping down halfway through a
  // scrolled queue means "scroll up", not "close" — skipping this makes the
  // panel feel like it closes at random.
  assert.equal(mayDismiss(0), true);
  assert.equal(mayDismiss(-2), true, 'iOS rubber-band overscroll is still the top');
  assert.equal(mayDismiss(120), false);
});

test('the axis ratio rejects an ambiguous diagonal', () => {
  // 100 down, 80 across: vertical wins, but not by the required margin.
  assert.equal(swipe(200, 100, 280, 200), null);
  // 200 down, 40 across: unambiguous.
  assert.equal(swipe(200, 100, 240, 300), 'down');
});
