import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeAnalyticsPayload,
  trackEvent,
  formatGameMode,
  buildGameStartData,
  buildGameCompleteData,
} from "../src/scripts/analytics.js";

describe("sanitizeAnalyticsPayload", () => {
  it("strips noisy click-id params (case-insensitive) while preserving utm and app params", () => {
    const payload = {
      url: "/?utm_source=reddit&fbclid=abc123&FBCLID=dup&gclid=xyz&si=track&msclkid=ms&utm_medium=social&utm_campaign=launch&q=naruto#top",
    };
    const out = sanitizeAnalyticsPayload("pageview", payload);
    assert.equal(
      out.url,
      "/?utm_source=reddit&utm_medium=social&utm_campaign=launch&q=naruto"
    );
  });

  it("removes dangling question marks and hashes when all query params are stripped", () => {
    const payload = { url: "/anime/cowboy-bebop?fbclid=123&gclid=456#video" };
    const out = sanitizeAnalyticsPayload("pageview", payload);
    assert.equal(out.url, "/anime/cowboy-bebop");
  });

  it("returns payloads without url untouched and never throws on malformed urls", () => {
    const noUrl = { website: "123", name: "game-start" };
    assert.deepEqual(sanitizeAnalyticsPayload("event", noUrl), noUrl);
    assert.equal(sanitizeAnalyticsPayload("pageview", null), null);

    const badUrl = { url: "http://[invalid" };
    assert.deepEqual(sanitizeAnalyticsPayload("pageview", badUrl), {
      url: "http://[invalid",
    });
  });
});

describe("formatGameMode and buildGameStartData", () => {
  it("formats difficulty, popular, mylist, and fallback modes", () => {
    assert.equal(
      formatGameMode({ listMode: "difficulty", difficultyLevel: "easy" }),
      "difficulty:easy"
    );
    assert.equal(
      formatGameMode({ listMode: "popular", difficulty: 500 }),
      "popular:500"
    );
    assert.equal(
      formatGameMode({ listMode: "mylist", listSource: "anilist" }),
      "mylist:anilist"
    );
    assert.equal(formatGameMode({ listMode: "" }), "unknown");
  });

  it("omits filtered when selectedGenres is empty and includes it when non-empty", () => {
    assert.deepEqual(
      buildGameStartData({
        listMode: "difficulty",
        difficultyLevel: "medium",
        selectedGenres: [],
      }),
      { mode: "difficulty:medium" }
    );
    assert.deepEqual(
      buildGameStartData({
        listMode: "mylist",
        listSource: "mal",
        selectedGenres: ["Action"],
      }),
      { mode: "mylist:mal", filtered: true }
    );
  });
});

describe("buildGameCompleteData", () => {
  it("counts correct answers alongside total score", () => {
    assert.deepEqual(
      buildGameCompleteData({
        score: 2500,
        results: [
          { correct: true, points: 1000 },
          { correct: false, points: 0 },
          { correct: true, points: 500 },
          { correct: true, points: 1000 },
          { correct: false, points: 0 },
        ],
      }),
      { score: 2500, correct: 3 }
    );
  });
});

describe("trackEvent", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("returns false when window or window.umami is missing", () => {
    delete globalThis.window;
    assert.equal(trackEvent("game-start", { mode: "difficulty:easy" }), false);

    globalThis.window = {};
    assert.equal(trackEvent("game-start", { mode: "difficulty:easy" }), false);
  });

  it("calls umami.track with 1 arg when data is empty and 2 args when non-empty", () => {
    const calls = [];
    globalThis.window = {
      umami: {
        track: (...args) => calls.push(args),
      },
    };

    assert.equal(trackEvent("browse-directory"), true);
    assert.equal(trackEvent("browse-directory", {}), true);
    assert.equal(trackEvent("game-start", { mode: "popular:100" }), true);

    assert.deepEqual(calls, [
      ["browse-directory"],
      ["browse-directory"],
      ["game-start", { mode: "popular:100" }],
    ]);
  });

  it("catches errors thrown by umami.track and returns false", () => {
    globalThis.window = {
      umami: {
        track: () => {
          throw new Error("tracker failed");
        },
      },
    };

    assert.equal(trackEvent("game-start", { mode: "difficulty:easy" }), false);
  });
});
