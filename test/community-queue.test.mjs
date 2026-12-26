import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getCommunityGuessPenalty,
  getCommunityMaxGuesses,
  getCommunityNextPoints,
  getCommunityScore,
  getCommunityScoreBuckets,
  getDifficultyForRank,
} from "../src/scripts/pool-utils.js";
import {
  computePriorityScore,
  getDailyCount,
  pickDeterministicFallback,
  sanitizeDisplayName,
  sortQueuedOpenings,
} from "../src/lib/community-db.js";
import {
  buildCommunityShareText,
  formatCountdown,
  mergeCommunityPool,
  readAllDailyRecords,
  writeDailyRecord,
} from "../src/scripts/community-daily-storage.js";
import { formatGameMode } from "../src/scripts/analytics.js";

describe("getDifficultyForRank", () => {
  it("matches repository rank boundaries and classifies missing ranks as niche", () => {
    assert.equal(getDifficultyForRank(1), "easy");
    assert.equal(getDifficultyForRank(250), "easy");
    assert.equal(getDifficultyForRank(251), "medium");
    assert.equal(getDifficultyForRank(1250), "medium");
    assert.equal(getDifficultyForRank(1251), "hard");
    assert.equal(getDifficultyForRank(2500), "hard");
    assert.equal(getDifficultyForRank(null), "niche");
    assert.equal(getDifficultyForRank(undefined), "niche");
    assert.equal(getDifficultyForRank(0), "niche");
  });
});

describe("priority queue formula and sorting", () => {
  const baseMs = Date.parse("2026-12-24T00:00:00.000Z");

  it("scales logarithmically with votes and ages linearly per day", () => {
    const iso = new Date(baseMs).toISOString();
    assert.equal(computePriorityScore(1, iso, baseMs), 1);
    assert.equal(computePriorityScore(2, iso, baseMs), 2);
    assert.equal(computePriorityScore(4, iso, baseMs), 3);
    assert.equal(computePriorityScore(8, iso, baseMs), 4);
    assert.equal(computePriorityScore(16, iso, baseMs), 5);
  });

  it("lets a 1-vote entry aged 17 days beat a fresh 16-vote entry", () => {
    const oldIso = new Date(baseMs - 17 * 86_400_000).toISOString();
    const freshIso = new Date(baseMs).toISOString();
    const sorted = sortQueuedOpenings(
      [
        { id: 1, submission_count: 16, first_submitted_at: freshIso },
        { id: 2, submission_count: 1, first_submitted_at: oldIso },
      ],
      baseMs
    );
    assert.equal(sorted[0].id, 2);
    assert.ok(sorted[0].priority > sorted[1].priority);
  });

  it("tie-breaks equal priority by earliest first_submitted_at then id", () => {
    const earlierIso = new Date(baseMs - 1000).toISOString();
    const sorted = sortQueuedOpenings(
      [
        { id: 5, submission_count: 2, first_submitted_at: new Date(baseMs).toISOString() },
        { id: 9, submission_count: 2, first_submitted_at: earlierIso },
        { id: 3, submission_count: 2, first_submitted_at: earlierIso },
      ],
      baseMs
    );
    assert.deepEqual(
      sorted.map((r) => r.id),
      [3, 9, 5]
    );
  });
});

describe("pickDeterministicFallback", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Anime ${i + 1}` }));

  it("returns identical results for the same UTC date regardless of input order", () => {
    const a = pickDeterministicFallback(rows, "2026-12-24", 3);
    const b = pickDeterministicFallback([...rows].reverse(), "2026-12-24", 3);
    assert.deepEqual(
      a.map((r) => r.id),
      b.map((r) => r.id)
    );
  });

  it("varies selection across different dates", () => {
    const seen = new Set();
    for (let day = 1; day <= 15; day++) {
      const date = `2026-12-${String(day).padStart(2, "0")}`;
      seen.add(pickDeterministicFallback(rows, date, 1)[0].id);
    }
    assert.ok(seen.size > 1);
  });
});

describe("community helpers", () => {
  it("clamps daily count between 1 and 5", () => {
    assert.equal(getDailyCount(undefined), 1);
    assert.equal(getDailyCount("0"), 1);
    assert.equal(getDailyCount("3"), 3);
    assert.equal(getDailyCount("99"), 5);
    assert.equal(getDailyCount("abc"), 1);
  });

  it("sanitizes display names and strips control characters", () => {
    assert.equal(sanitizeDisplayName("  Bassam\n\tdev  "), "Bassam dev");
    assert.equal(sanitizeDisplayName("   "), null);
    assert.equal(sanitizeDisplayName(42), null);
    assert.equal(sanitizeDisplayName("a".repeat(50)).length, 32);
  });

  it("formats countdown HH:MM:SS and clamps at zero", () => {
    const nowMs = Date.parse("2026-12-24T22:58:55.000Z");
    assert.equal(formatCountdown("2026-12-25T00:00:00.000Z", nowMs), "01:01:05");
    assert.equal(formatCountdown("2026-12-24T22:00:00.000Z", nowMs), "00:00:00");
  });

  it("builds spoiler-free share text", () => {
    const audioShare = buildCommunityShareText({
      date: "2026-12-24",
      score: 1000,
      maxScore: 1000,
      results: [{ correct: true, points: 1000, mode: "audio", difficulty: "niche" }],
    });
    assert.equal(
      audioShare,
      "Opening Guessr Community — 2026-12-24\n🎧 [Niche] 1000/1000\nhttps://www.opguessr.com/?mode=community"
    );

    const multiShare = buildCommunityShareText({
      date: "2026-12-25",
      score: 1500,
      maxScore: 3000,
      isFallback: true,
      results: [
        { correct: true, points: 1000, mode: "audio" },
        { correct: true, points: 500, mode: "video" },
        { correct: false, points: 0, mode: "audio" },
      ],
    });
    assert.equal(
      multiShare,
      "Opening Guessr Community (Encore) — 2026-12-25\n🎧🎬❌ 1500/3000\nhttps://www.opguessr.com/?mode=community"
    );
  });

  it("stores multiple daily records and migrates the legacy single-record format", () => {
    const store = new Map();
    const fakeStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    };
    writeDailyRecord("2026-12-23", { score: 800, won: true }, fakeStorage);
    writeDailyRecord("2026-12-24", { score: 1000, won: true }, fakeStorage);
    const saved = readAllDailyRecords(fakeStorage);
    assert.deepEqual(saved["2026-12-23"], {
      date: "2026-12-23",
      score: 800,
      won: true,
    });
    assert.deepEqual(saved["2026-12-24"], {
      date: "2026-12-24",
      score: 1000,
      won: true,
    });
    assert.equal(Object.keys(saved).length, 2);
    assert.equal(saved["2026-12-22"], undefined);

    // Legacy single-record shape migrates seamlessly on read and subsequent writes.
    fakeStorage.setItem(
      "openingGuessr_communityDaily_v1",
      JSON.stringify({ date: "2026-12-20", score: 600 })
    );
    assert.deepEqual(readAllDailyRecords(fakeStorage)["2026-12-20"], {
      date: "2026-12-20",
      score: 600,
    });
    writeDailyRecord("2026-12-21", { score: 400 }, fakeStorage);
    assert.equal(Object.keys(readAllDailyRecords(fakeStorage)).length, 2);
  });

  it("includes guess fraction in community share text when provided", () => {
    const wonShare = buildCommunityShareText({
      date: "2026-12-24",
      score: 600,
      maxScore: 1000,
      results: [{ correct: true, points: 600, mode: "audio", difficulty: "easy", guessesUsed: 3, maxGuesses: 5 }],
    });
    assert.equal(
      wonShare,
      "Opening Guessr Community — 2026-12-24\n🎧 [Easy] 3/5 · 600/1000\nhttps://www.opguessr.com/?mode=community"
    );

    const missedShare = buildCommunityShareText({
      date: "2026-12-24",
      score: 0,
      maxScore: 1000,
      results: [{ correct: false, points: 0, mode: "video", difficulty: "medium", guessesUsed: 6, maxGuesses: 6 }],
    });
    assert.equal(
      missedShare,
      "Opening Guessr Community — 2026-12-24\n❌ [Medium] X/6 · 0/1000\nhttps://www.opguessr.com/?mode=community"
    );
  });

  it("computes multi-try community guesses, penalties, scores, and buckets", () => {
    assert.equal(getCommunityMaxGuesses("easy"), 5);
    assert.equal(getCommunityMaxGuesses("medium"), 6);
    assert.equal(getCommunityMaxGuesses("hard"), 7);
    assert.equal(getCommunityMaxGuesses("niche"), 8);
    assert.equal(getCommunityMaxGuesses(undefined), 8);

    assert.equal(getCommunityGuessPenalty("easy"), 200);
    assert.equal(getCommunityGuessPenalty("medium"), 167);
    assert.equal(getCommunityGuessPenalty("hard"), 143);
    assert.equal(getCommunityGuessPenalty("niche"), 125);

    assert.equal(getCommunityScore("easy", 1, true), 1000);
    assert.equal(getCommunityScore("easy", 5, true), 200);
    assert.equal(getCommunityScore("easy", 5, false), 0);
    assert.equal(getCommunityScore("medium", 6, true), 165);
    assert.equal(getCommunityScore("hard", 7, true), 142);
    assert.equal(getCommunityScore("niche", 8, true), 125);
    assert.equal(getCommunityNextPoints("easy", 0), 1000);
    assert.equal(getCommunityNextPoints("easy", 4), 200);

    assert.deepEqual(getCommunityScoreBuckets("easy"), [0, 200, 400, 600, 800, 1000]);
    assert.deepEqual(getCommunityScoreBuckets("medium"), [0, 165, 332, 499, 666, 833, 1000]);
    assert.deepEqual(getCommunityScoreBuckets("hard"), [0, 142, 285, 428, 571, 714, 857, 1000]);
    assert.deepEqual(getCommunityScoreBuckets("niche"), [0, 125, 250, 375, 500, 625, 750, 875, 1000]);
  });

  it("merges existing anime aliases and appends niche community picks", () => {
    const dataset = [
      {
        mal_id: 21,
        name: "One Piece",
        name_english: "ONE PIECE",
        titles: ["One Piece", "OP"],
        cover: "https://cdn.example/op.jpg",
      },
    ];
    const communityRounds = [
      {
        id: 1,
        mal_id: 21,
        name: "One Piece",
        name_english: "ONE PIECE",
        titles: ["One Piece", "Wan Pisu"],
        op_slug: "OP26",
        cover: null,
      },
      {
        id: 2,
        mal_id: null,
        name: "Hidden Gem",
        name_english: null,
        titles: ["Hidden Gem"],
        op_slug: "OP1",
        cover: null,
      },
    ];
    const { pool, rounds } = mergeCommunityPool(dataset, communityRounds);
    assert.equal(pool.length, 2);
    assert.deepEqual(pool[0].titles, ["One Piece", "OP", "Wan Pisu"]);
    assert.deepEqual(rounds[0].titles, ["One Piece", "OP", "Wan Pisu"]);
    assert.equal(rounds[0].cover, "https://cdn.example/op.jpg");
    assert.equal(pool[1].name, "Hidden Gem");
    assert.deepEqual(dataset[0].titles, ["One Piece", "OP"]);
  });

  it("formats community mode in analytics", () => {
    assert.equal(formatGameMode({ listMode: "community" }), "community");
  });
});
