/**
 * Knowing when someone has finished speaking.
 *
 * The user will never tap to end a capture — it has to be detected. Two
 * failures are possible and only one of them is visible:
 *
 *   * ending too EARLY cuts the sentence in half. Reported directly: "seems
 *     interrupts the capture too early before i finish speaking", and the
 *     logs agreed — utterances closing at 1.9 s with fragmentary transcripts.
 *   * ending too LATE just feels slow, and nobody reports it as a bug.
 *
 * So the tests below are weighted towards the first: the mid-sentence pause is
 * the case that must never split.
 *
 * Every test drives the real function frame by frame with synthetic dBFS
 * values taken from what the device actually measured — speech -22 to -42,
 * room tone -60 to -45, digital silence -120.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ABSOLUTE_FLOOR_DB,
  FRAMES_TO_START,
  SILENCE_TO_END_MS,
  SPEECH_OVER_FLOOR_DB,
  initialEndpointState,
  pushEndpointFrame,
  speechThreshold,
  type EndpointEvent,
  type EndpointState,
} from './endpointer';

const FRAME_MS = 100; // the worklet's real chunk size
const MAX_MS = 12_000; // MAX_UTTERANCE_MS

/** Feed a sequence of dB values, returning every event emitted. */
function run(dbs: number[], maxMs = MAX_MS): EndpointEvent[] {
  return runDetailed(dbs, maxMs).events;
}

/**
 * The same, plus how much audio each capture actually kept.
 *
 * COUNTING EVENTS IS NOT ENOUGH, and mutation testing proved it: removing the
 * floor freeze cut a 10 s sentence down to 2.4 s, yet the run still produced
 * exactly one `start` and one `end` — the premature end and the restart
 * cancelled out. Only the captured duration shows the damage.
 */
function runDetailed(dbs: number[], maxMs = MAX_MS): {
  events: EndpointEvent[];
  captures: number[];
} {
  let state: EndpointState = initialEndpointState();
  const events: EndpointEvent[] = [];
  const captures: number[] = [];
  for (const db of dbs) {
    const step = pushEndpointFrame(state, db, FRAME_MS, maxMs);
    if (step.event === 'end' || step.event === 'ceiling') {
      captures.push(state.capturedMs + FRAME_MS);
    }
    state = step.state;
    events.push(step.event);
  }
  return { events, captures };
}

/** `n` frames at a level. -30 is ordinary speech; -55 is a quiet room. */
const speech = (n: number) => Array<number>(n).fill(-30);
const quiet = (n: number) => Array<number>(n).fill(-55);
const silence = (n: number) => Array<number>(n).fill(-120);

test('A MID-SENTENCE PAUSE DOES NOT SPLIT THE COMMAND', () => {
  // THE regression. "toca ... raul seixas" with a 300 ms breath in the middle
  // must be ONE utterance. Splitting it sends "toca" alone, which names
  // nothing, and the user hears silence after asking out loud.
  const events = run([
    ...speech(10), // "adi, toca"
    ...quiet(3), // 300 ms breath
    ...speech(10), // "raul seixas"
    ...silence(Math.ceil(SILENCE_TO_END_MS / FRAME_MS) + 1),
  ]);
  assert.equal(events.filter((e) => e === 'start').length, 1, 'exactly one capture');
  assert.equal(events.filter((e) => e === 'end').length, 1, 'ending exactly once');
});

test('a real pause between commands DOES end the capture', () => {
  const events = run([...speech(8), ...silence(Math.ceil(SILENCE_TO_END_MS / FRAME_MS) + 1)]);
  assert.equal(events.filter((e) => e === 'end').length, 1);
});

test('the end fires as soon as the threshold is met, not later', () => {
  const framesToEnd = Math.ceil(SILENCE_TO_END_MS / FRAME_MS);
  const events = run([...speech(5), ...silence(framesToEnd + 3)]);
  const endAt = events.indexOf('end');
  assert.equal(endAt, 5 + framesToEnd - 1, 'ends on the frame that reaches the threshold');
});

test('a quiet room never starts a capture', () => {
  // The false-trigger case. Room tone runs -60 to -45 dBFS, and the threshold
  // sits above it — 10 seconds of an empty room must produce nothing.
  const events = run(quiet(100));
  assert.ok(!events.includes('start'), 'room tone must not read as speech');
});

test('a single loud frame is a door, not a command', () => {
  // One frame above threshold is a bang, a chair, a notification. The onset
  // requirement is what stops the app capturing them.
  const events = run([...speech(FRAMES_TO_START - 1), ...quiet(10)]);
  assert.ok(!events.includes('start'));
});

test('A FIXED THRESHOLD CANNOT SEPARATE THESE BANDS — hence the adaptive floor', () => {
  // This test is the reason the design changed. Measured on the device:
  // room tone tops at -45 dBFS, the quietest speech was -42 dBFS. THREE
  // decibels apart. Any single constant that hears the quiet speech also
  // hears the loud room. The threshold therefore tracks the room instead.
  const inLoudRoom = speechThreshold(-45);
  const inQuietRoom = speechThreshold(-70);
  assert.ok(inLoudRoom > -45, 'a loud room must raise the bar above itself');
  assert.ok(inLoudRoom > inQuietRoom, 'the bar must follow the room');
});

test('a loud room raises the bar instead of capturing continuously', () => {
  // 5 seconds of -45 dBFS room tone. A fixed -50 threshold captured this
  // forever; the adaptive floor settles above it and stays silent.
  const events = run(Array<number>(50).fill(-45));
  assert.ok(!events.includes('start'), 'sustained room tone must never trigger');
});

test('quiet speech in a quiet room is still heard', () => {
  // The other half of the same problem. A softly-spoken command in a silent
  // room must clear the bar — the floor drops to meet it.
  const events = run([...quiet(20), ...Array<number>(6).fill(-30), ...silence(10)]);
  assert.ok(events.includes('start'), 'speech above a quiet room must trigger');
});

test('THE MIC OPENING MID-SENTENCE STILL CAPTURES', () => {
  // Caught by mutation testing, and it is the bug I had already written and
  // fixed once: seeding the floor from the FIRST frame. If the microphone
  // opens while someone is already talking, that frame is speech (-30), the
  // floor initialises there, the bar jumps to -18, and the speaker has
  // silenced themselves before saying a word. Traced frame-by-frame: it never
  // captured at all.
  //
  // The floor must therefore start at the QUIET end and only descend.
  const events = run([...speech(8), ...silence(10)]);
  assert.ok(events.includes('start'), 'speech from the very first frame must capture');
});

test('the floor is FROZEN while capturing — QUIET speech proves it', () => {
  // Mutation testing caught this test being too weak, which is worth
  // recording: the first version used -30 dBFS speech and PASSED even with
  // the freeze removed, because the ceiling clamp happened to stop the bar
  // just below it. The guard looked unnecessary.
  //
  // Quiet speech is where it actually matters. At -38 dBFS (well inside the
  // -22..-42 range measured on the device) an un-frozen floor climbs to -40,
  // the bar hits its -33 ceiling, and the speaker is cut off mid-sentence —
  // measured: exactly one premature end in ten seconds.
  //
  // So the test speaks quietly, the way someone asking for a song across a
  // room actually does.
  const quietSpeech = Array<number>(100).fill(-38);
  const { captures } = runDetailed([...quietSpeech, ...silence(10)], 20_000);

  // Measured: 10,600 ms captured with the freeze, 2,400 ms without — the
  // sentence cut to under a quarter, which is precisely the reported
  // "interrupts the capture too early before i finish speaking".
  assert.ok(captures.length >= 1, 'the sentence must be captured at all');
  assert.ok(
    captures[0]! >= 9_000,
    `a 10 s quiet sentence must be captured whole, got ${captures[0]}ms`,
  );
});

test('a loud room can never make the app DEAF', () => {
  // The ceiling clamp. Without it, a television or a car raises the bar above
  // ordinary speech and the microphone stops responding entirely — the worst
  // failure mode, because the app looks alive and simply ignores you.
  assert.ok(
    speechThreshold(-10) < -30,
    'however loud the room, the bar must stay below normal speech (-30 dBFS)',
  );
  // A very loud room, then someone speaks over it at a normal level.
  const events = run([...Array<number>(40).fill(-20), ...silence(12), ...speech(6), ...silence(10)]);
  assert.ok(events.includes('start'), 'speech must still be heard after a loud room');
});

test('a speaker cannot silence themselves by talking', () => {
  // The floor must not chase a voice upward mid-sentence — if it did, a long
  // sentence would raise the bar past its own level and cut itself off.
  const events = run([...speech(60), ...silence(10)]);
  const ends = events.filter((e) => e === 'end').length;
  assert.equal(ends, 1, 'six seconds of speech is ONE utterance, not several');
});

test('a muted microphone never reads as speech', () => {
  // Digital silence is -120. Without the absolute floor the adaptive one
  // would settle there and any dither would clear the +12 dB margin.
  assert.ok(speechThreshold(-120) >= ABSOLUTE_FLOOR_DB + SPEECH_OVER_FLOOR_DB);
  const events = run(silence(50));
  assert.ok(!events.includes('start'));
});

test('someone who rambles is CUT, not dropped', () => {
  // A television left talking must not accumulate forever, but the audio
  // captured so far is still worth sending — the alternative is that a long
  // question silently produces nothing.
  const events = run(speech(Math.ceil(MAX_MS / FRAME_MS) + 5));
  assert.ok(events.includes('ceiling'), 'the ceiling must fire');
  assert.ok(!events.includes('end'), 'the ceiling is a distinct outcome from a natural end');
});

test('silence measured on the RAW level, so a decaying meter cannot hold it open', () => {
  // The display level has a 250 ms release so the ring looks smooth. If the
  // endpointer read that instead of the raw frame, every capture would run
  // ~250 ms long and a dying microphone would never end one at all.
  const framesToEnd = Math.ceil(SILENCE_TO_END_MS / FRAME_MS);
  const events = run([...speech(5), ...silence(framesToEnd)]);
  assert.ok(events.includes('end'), 'raw silence must end the capture on schedule');
});

test('700ms clears a natural pause with margin', () => {
  // Documented mid-sentence pauses run 100-300 ms. The constant must sit
  // clear of that band — this is the number that was 1400 ms while it was
  // compensating for a language bug rather than measuring speech.
  assert.ok(SILENCE_TO_END_MS > 300, 'must clear the longest natural pause');
  assert.ok(SILENCE_TO_END_MS <= 900, 'beyond this every command feels sluggish');
});

test('a new capture can start after one ends', () => {
  // The state must reset cleanly, or voice works exactly once per session.
  const framesToEnd = Math.ceil(SILENCE_TO_END_MS / FRAME_MS);
  const events = run([
    ...speech(5),
    ...silence(framesToEnd),
    ...silence(5),
    ...speech(5),
    ...silence(framesToEnd),
  ]);
  assert.equal(events.filter((e) => e === 'start').length, 2, 'two separate commands');
  assert.equal(events.filter((e) => e === 'end').length, 2);
});
