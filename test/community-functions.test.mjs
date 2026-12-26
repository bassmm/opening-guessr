import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "opguessr-community-fn-"));
const dbFile = path.join(tmpDir, "test.db");
process.env.TURSO_DATABASE_URL = `file:${dbFile}`;

const { default: submitHandler } = await import("../netlify/functions/community-submit.mjs");
const { default: archiveHandler } = await import("../netlify/functions/community-archive.mjs");
const { default: scoreHandler } = await import("../netlify/functions/community-score.mjs");
const { getCommunityDb, getUtcDateString } = await import("../src/lib/community-db.js");

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("community Netlify functions", () => {
  it("community-submit enforces POST, validates JSON, and returns 400 for invalid input", async () => {
    assert.equal((await submitHandler(new Request("http://localhost/.netlify/functions/community-submit"))).status, 405);
    assert.equal(
      (await submitHandler(new Request("http://localhost/.netlify/functions/community-submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }))).status,
      400
    );
    const invalid = await submitHandler(new Request("http://localhost/.netlify/functions/community-submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ animeSlug: "", themeId: -1 }),
    }));
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get("cache-control"), "no-store");
  });

  it("community-archive enforces GET and serves spoiler-free payload", async () => {
    assert.equal((await archiveHandler(new Request("http://localhost/.netlify/functions/community-archive", { method: "POST" }))).status, 405);
    const getRes = await archiveHandler(new Request("http://localhost/.netlify/functions/community-archive"));
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get("cache-control"), "no-store");
    const body = await getRes.json();
    assert.ok(Array.isArray(body.entries));
    assert.ok(Array.isArray(body.todayEntries));
  });

  it("community-score enforces POST, validates JSON, and records a play", async () => {
    assert.equal((await scoreHandler(new Request("http://localhost/.netlify/functions/community-score"))).status, 405);
    assert.equal(
      (await scoreHandler(new Request("http://localhost/.netlify/functions/community-score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }))).status,
      400
    );

    const db = await getCommunityDb();
    const today = getUtcDateString();
    await db.execute(
      `INSERT OR IGNORE INTO community_openings (
        animethemes_theme_id, anime_slug, mal_id, name, name_english, titles_json,
        op_slug, op_sequence, video_url, audio_url, cover_url, year, song_title, song_artist,
        mal_rank, difficulty, status, submitted_by, submission_count, first_submitted_at, last_submitted_at,
        featured_date, featured_slot
      ) VALUES (999001, 'fn_test', 1, 'Fn Test', NULL, '["Fn Test"]', 'OP1', 1, 'https://v.animethemes.moe/t.webm', 'https://a.animethemes.moe/t.ogg', NULL, 2024, 'Song', 'Artist', 50, 'easy', 'featured', 'Tester', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', ?, 0)`,
      [today]
    );
    const row = (await db.execute("SELECT id FROM community_openings WHERE animethemes_theme_id = 999001")).rows[0];
    const okRes = await scoreHandler(new Request("http://localhost/.netlify/functions/community-score", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-nf-client-connection-ip": "203.0.113.9" },
      body: JSON.stringify({ openingId: row.id, guessesUsed: 2, won: true }),
    }));
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("cache-control"), "no-store");
    const payload = await okRes.json();
    assert.equal(payload.saved, true);
    assert.equal(payload.score, 800);
    assert.equal(payload.stats.totalPlays, 1);
  });
});
