import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_RETRY_DELAYS,
  BACKGROUND_RETRY_DELAYS,
  STUCK_THRESHOLD_CHECKS,
  checkStuckState,
  clipPercents,
  nextRetryDelay,
} from "../src/scripts/media-recovery.js";

describe("clipPercents", () => {
  test("maps clip bounds into a valid duration", () => {
    const p = clipPercents(90, 25, 65);
    assert.ok(Math.abs(p.min - (25 / 90) * 100) < 1e-9);
    assert.ok(Math.abs(p.max - (65 / 90) * 100) < 1e-9);
  });

  test("returns null until a finite positive duration is known", () => {
    assert.equal(clipPercents(0, 25, 65), null);
    assert.equal(clipPercents(-10, 25, 65), null);
    assert.equal(clipPercents(NaN, 25, 65), null);
    assert.equal(clipPercents(Infinity, 25, 65), null);
    assert.equal(clipPercents(undefined, 25, 65), null);
  });

  test("clamps bounds to [0, 100] for short or negative-start clips", () => {
    const short = clipPercents(60, 25, 65);
    assert.equal(short.max, 100);
    assert.ok(short.min >= 0 && short.min <= 100);

    const clampedLow = clipPercents(100, -5, 120);
    assert.deepEqual(clampedLow, { min: 0, max: 100 });
  });
});

describe("nextRetryDelay", () => {
  test("follows the active retry schedule and caps after exhaustion", () => {
    assert.deepEqual(ACTIVE_RETRY_DELAYS, [1000, 2500, 5000]);
    assert.equal(nextRetryDelay(0, { active: true }), 1000);
    assert.equal(nextRetryDelay(1, { active: true }), 2500);
    assert.equal(nextRetryDelay(2, { active: true }), 5000);
    assert.equal(nextRetryDelay(3, { active: true }), null);
  });

  test("uses a single quiet retry when inactive in the background", () => {
    assert.deepEqual(BACKGROUND_RETRY_DELAYS, [2000]);
    assert.equal(nextRetryDelay(0, { active: false }), 2000);
    assert.equal(nextRetryDelay(1, { active: false }), null);
  });
});

describe("checkStuckState", () => {
  const base = {
    error: null,
    wanted: true,
    readyState: 0,
    progressed: false,
    stalledChecks: 0,
  };

  test("defers to error recovery when element has an error", () => {
    assert.equal(checkStuckState({ ...base, error: { code: 4 } }), "defer");
  });

  test("returns idle when playback is not wanted or enough data is ready", () => {
    assert.equal(checkStuckState({ ...base, wanted: false }), "idle");
    assert.equal(checkStuckState({ ...base, readyState: 3 }), "idle");
    assert.equal(checkStuckState({ ...base, readyState: 4 }), "idle");
  });

  test("returns progress whenever buffer or time moved, even at readyState 0", () => {
    assert.equal(checkStuckState({ ...base, progressed: true, stalledChecks: 5 }), "progress");
  });

  test("waits on early stalled checks and shows Refresh banner at threshold without reloading", () => {
    assert.equal(STUCK_THRESHOLD_CHECKS, 3);
    const verdicts = [
      checkStuckState({ ...base, stalledChecks: 0 }),
      checkStuckState({ ...base, stalledChecks: 1 }),
      checkStuckState({ ...base, stalledChecks: 2 }),
    ];
    assert.deepEqual(verdicts, ["wait", "wait", "show"]);
    for (const v of verdicts) {
      assert.notEqual(v, "failed");
      assert.notEqual(v, "reload");
    }
  });
});
