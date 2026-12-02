import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  MAX_REQUESTS_PER_HOUR,
  MISSES_BEFORE_TIGHTENING,
  RELAXED,
  TIGHTENED,
  decideThresholds,
  emptyBudget,
  recordFinal,
  recordSend,
  requestsThisHour,
  shouldSend,
} from './ambientBudget';

const T0 = 1_700_000_000_000; // a fixed epoch: no test may depend on the clock

describe('short noises never reach the network', () => {
  it('drops a 200ms burst — a door, a cough, a chair', () => {
    assert.deepEqual(shouldSend(emptyBudget(), 200, T0), {
      send: false,
      reason: 'too_short',
    });
  });

  it('sends a 900ms utterance', () => {
    assert.deepEqual(shouldSend(emptyBudget(), 900, T0), { send: true });
  });

  it('the boundary is inclusive at 400ms', () => {
    assert.deepEqual(shouldSend(emptyBudget(), 400, T0), { send: true });
    assert.equal(shouldSend(emptyBudget(), 399, T0).send, false);
  });
});

describe('the redemption flutter does not bill twice', () => {
  it('refuses a second utterance inside the cooldown', () => {
    const s = recordFinal(emptyBudget(), false, T0);
    assert.deepEqual(shouldSend(s, 900, T0 + 300), {
      send: false,
      reason: 'cooling_down',
    });
  });

  it('allows one after the cooldown passes', () => {
    const s = recordFinal(emptyBudget(), false, T0);
    assert.deepEqual(shouldSend(s, 900, T0 + 800), { send: true });
  });
});

describe('the hourly ceiling is a SLIDING window', () => {
  const fill = (n: number, at: number) => {
    let s = emptyBudget();
    for (let i = 0; i < n; i++) s = recordSend(s, at + i);
    return s;
  };

  it('refuses once the cap is reached', () => {
    const s = fill(MAX_REQUESTS_PER_HOUR, T0);
    assert.deepEqual(shouldSend(s, 900, T0 + 60_000), {
      send: false,
      reason: 'hourly_cap',
    });
  });

  it('recovers as old requests age out — not a hard daily lockout', () => {
    // A FIXED daily cap would leave a tablet mute for hours after a noisy
    // stretch. Sliding means a busy hour costs an hour, not an evening.
    const s = fill(MAX_REQUESTS_PER_HOUR, T0);
    // An hour after the LAST of them, not the first. `fill` stamps them one
    // millisecond apart, so measuring from T0 leaves the newest 59ms short of
    // ageing out — which is the window working, not failing.
    const newest = s.sentAt[s.sentAt.length - 1];
    const anHourLater = newest + 60 * 60 * 1000 + 1;
    assert.deepEqual(shouldSend(s, 900, anHourLater), { send: true });
    assert.equal(requestsThisHour(s, anHourLater), 0);
  });

  it('does not grow the array without bound over a long evening', () => {
    let s = emptyBudget();
    for (let i = 0; i < 500; i++) s = recordSend(s, T0 + i * 60_000);
    assert.ok(
      s.sentAt.length <= MAX_REQUESTS_PER_HOUR + 1,
      `kept ${s.sentAt.length} timestamps; the window should trim on write`,
    );
  });
});

describe('a noisy room tightens itself, a used room stays sensitive', () => {
  const missTimes = (n: number) => {
    let s = emptyBudget();
    for (let i = 0; i < n; i++) s = recordFinal(s, false, T0 + i * 1000);
    return s;
  };

  it('starts relaxed', () => {
    assert.deepEqual(decideThresholds(emptyBudget()), RELAXED);
  });

  it('tightens after a streak of speech that was not addressed to us', () => {
    assert.deepEqual(decideThresholds(missTimes(MISSES_BEFORE_TIGHTENING)), TIGHTENED);
  });

  it('stays relaxed just below the streak', () => {
    assert.deepEqual(decideThresholds(missTimes(MISSES_BEFORE_TIGHTENING - 1)), RELAXED);
  });

  it('RESETS the moment someone actually says the name', () => {
    // Otherwise the person talking to the tablet is punished for the
    // television that was talking before them.
    const noisy = missTimes(MISSES_BEFORE_TIGHTENING + 5);
    assert.deepEqual(decideThresholds(noisy), TIGHTENED);
    const woken = recordFinal(noisy, true, T0 + 99_000);
    assert.equal(woken.consecutiveMisses, 0);
    assert.deepEqual(decideThresholds(woken), RELAXED);
  });

  it('tightened demands more headroom than relaxed', () => {
    assert.ok(TIGHTENED.extraOverFloorDb > RELAXED.extraOverFloorDb);
    assert.equal(RELAXED.extraOverFloorDb, 0, 'the normal case must not shift the bar');
  });

  it('THE GUARD IS ACTUALLY WIRED — it was dead code for a whole rewrite', () => {
    // `decideThresholds` was written for the Silero VAD, expressed in that
    // library's probability units, and when the VAD was deleted nothing
    // reconnected it. It sat unreferenced — its own comment calling it "THE
    // MOST VALUABLE GUARD HERE" — while the thing it protects (the 60/hour
    // budget, against a television) had no defence at all.
    //
    // A unit test of the pure function cannot notice that. Only checking for a
    // caller can.
    const client = readFileSync(
      new URL('./AmbientClient.ts', import.meta.url),
      'utf8',
    );
    assert.match(
      client,
      /decideThresholds\(this\.budget\)/,
      'the endpointer must consult the sensitivity, or a noisy room burns the cap',
    );
  });
});

describe('the guards are pure', () => {
  it('recordSend does not mutate its input', () => {
    const before = emptyBudget();
    const after = recordSend(before, T0);
    assert.equal(before.sentAt.length, 0);
    assert.equal(after.sentAt.length, 1);
  });

  it('recordFinal does not mutate its input', () => {
    const before = emptyBudget();
    const after = recordFinal(before, false, T0);
    assert.equal(before.consecutiveMisses, 0);
    assert.equal(after.consecutiveMisses, 1);
  });
});

describe('the worst case is bounded', () => {
  it('a noise burst every second for an hour costs at most the cap', () => {
    // The scenario this file exists for: a room where the VAD fires constantly
    // and nothing is addressed to us. At Groq's 10s minimum per request, the
    // cap is what keeps the bill finite.
    let s = emptyBudget();
    let sent = 0;
    for (let i = 0; i < 3600; i++) {
      const now = T0 + i * 1000;
      if (shouldSend(s, 900, now).send) {
        s = recordSend(s, now);
        sent++;
      }
      s = recordFinal(s, false, now);
    }
    assert.ok(
      sent <= MAX_REQUESTS_PER_HOUR,
      `sent ${sent} requests in an hour; the cap is ${MAX_REQUESTS_PER_HOUR}`,
    );
  });
});
