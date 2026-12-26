import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createCommunityDb,
  ensureSchema,
  getCommunityArchive,
  getOrCreateDailyPicks,
  recordCommunityScore,
  resolveDbUrl,
  submitCommunityOpening,
} from "../src/lib/community-db.js";
import { fetchAnimeThemeBySlugAndId, searchAnimeThemes } from "../src/lib/animethemes.js";

const originalFetch = globalThis.fetch;

function makeLookup(entries = []) {
  const byMalId = new Map();
  const bySlug = new Map();
  for (const e of entries) {
    if (e.mal_id != null) byMalId.set(e.mal_id, e);
    if (e.slug) bySlug.set(e.slug, e);
  }
  return { byMalId, bySlug };
}

function makeFakeFetcher(map) {
  return async (slug, themeId) => map.get(`${slug}:${themeId}`) ?? null;
}

function themeFixture({ slug, themeId, mal_id = null, name = slug, opSlug = "OP1", opSequence = 1 }) {
  return {
    anime: { slug, name, name_english: null, titles: [name], year: 2020, mal_id, cover: `https://pub-example.r2.dev/${slug}.avif` },
    theme: {
      themeId,
      opSlug,
      opSequence,
      songTitle: `Song ${themeId}`,
      songArtist: `Artist ${themeId}`,
      video: `https://v.animethemes.moe/${slug}-${opSlug}.webm`,
      audio: `https://a.animethemes.moe/${slug}-${opSlug}.ogg`,
    },
  };
}

let db;
const lookup = makeLookup([
  { mal_id: 1, slug: "easy_show", rank: 100, titles: ["Easy Alias"], cover: null },
  { mal_id: 2, slug: "med_show", rank: 500, titles: [], cover: null },
  { mal_id: 3, slug: "hard_show", rank: 1500, titles: [], cover: null },
]);

const fetcher = makeFakeFetcher(
  new Map([
    ["easy_show:101", themeFixture({ slug: "easy_show", themeId: 101, mal_id: 1, name: "Easy Show", opSlug: "OP1" })],
    ["easy_show:102", themeFixture({ slug: "easy_show", themeId: 102, mal_id: 1, name: "Easy Show", opSlug: "OP2", opSequence: 2 })],
    ["med_show:201", themeFixture({ slug: "med_show", themeId: 201, mal_id: 2, name: "Med Show" })],
    ["hard_show:301", themeFixture({ slug: "hard_show", themeId: 301, mal_id: 3, name: "Hard Show" })],
    ["niche_show:401", themeFixture({ slug: "niche_show", themeId: 401, mal_id: 9999, name: "Niche Show" })],
    ["extra_5:501", themeFixture({ slug: "extra_5", themeId: 501, name: "Extra 5" })],
    ["extra_6:601", themeFixture({ slug: "extra_6", themeId: 601, name: "Extra 6" })],
    ["extra_7:701", themeFixture({ slug: "extra_7", themeId: 701, name: "Extra 7" })],
    ["extra_8:801", themeFixture({ slug: "extra_8", themeId: 801, name: "Extra 8" })],
    ["extra_9:901", themeFixture({ slug: "extra_9", themeId: 901, name: "Extra 9" })],
    ["extra_10:1001", themeFixture({ slug: "extra_10", themeId: 1001, name: "Extra 10" })],
    ["extra_11:1101", themeFixture({ slug: "extra_11", themeId: 1101, name: "Extra 11" })],
  ])
);

beforeEach(async () => {
  db = await createCommunityDb({ url: ":memory:" });
  await ensureSchema(db);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  db?.close();
});

describe("community-db submission and priority queue", () => {
  const day1 = new Date("2026-12-01T12:00:00.000Z");

  it("auto-rates easy, medium, hard, and niche difficulties on submit", async () => {
    const r1 = await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, displayName: "Alice", voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const r2 = await submitCommunityOpening(db, { animeSlug: "med_show", themeId: 201, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const r3 = await submitCommunityOpening(db, { animeSlug: "hard_show", themeId: 301, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const r4 = await submitCommunityOpening(db, { animeSlug: "niche_show", themeId: 401, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });

    assert.equal(r1.httpStatus, 201);
    assert.equal(r1.body.difficulty, "easy");
    assert.equal(r2.body.difficulty, "medium");
    assert.equal(r3.body.difficulty, "hard");
    assert.equal(r4.body.difficulty, "niche");
    assert.equal(r4.body.queueCount, 4);
  });

  it("boosts duplicates from different voters and ignores repeat votes from same voter", async () => {
    await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });

    const dupSame = await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    assert.equal(dupSame.httpStatus, 200);
    assert.equal(dupSame.body.status, "already_voted");
    assert.equal(dupSame.body.submissionCount, 1);

    const dupOther = await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, voterHash: "v2", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    assert.equal(dupOther.httpStatus, 200);
    assert.equal(dupOther.body.status, "boosted");
    assert.equal(dupOther.body.submissionCount, 2);
  });

  it("enforces the per-voter daily submission limit via community_votes", async () => {
    const items = [
      ["easy_show", 101], ["med_show", 201], ["hard_show", 301], ["niche_show", 401],
      ["extra_5", 501], ["extra_6", 601], ["extra_7", 701], ["extra_8", 801],
      ["extra_9", 901], ["extra_10", 1001],
    ];
    for (const [slug, themeId] of items) {
      const res = await submitCommunityOpening(db, { animeSlug: slug, themeId, voterHash: "heavy-voter", now: day1, openingLookup: lookup, themeFetcher: fetcher });
      assert.equal(res.httpStatus, 201);
    }
    const blocked = await submitCommunityOpening(db, { animeSlug: "extra_11", themeId: 1101, voterHash: "heavy-voter", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    assert.equal(blocked.httpStatus, 429);
    assert.equal(blocked.body.status, "rate_limited");
  });

  it("handles Day-1 empty queue, rollover, aging priority, duplicate blocking, and multi-entry daily count", async () => {
    const initialDaily = await getOrCreateDailyPicks(db, { now: day1, dailyCount: 1 });
    assert.equal(initialDaily.entries.length, 0);
    assert.equal(initialDaily.isFallback, false);

    await submitCommunityOpening(db, { animeSlug: "niche_show", themeId: 401, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const day1Pick = await getOrCreateDailyPicks(db, { now: day1, dailyCount: 1 });
    assert.equal(day1Pick.entries[0].name, "Niche Show");

    const day1Repeat = await getOrCreateDailyPicks(db, { now: day1, dailyCount: 1 });
    assert.equal(day1Repeat.entries[0].id, day1Pick.entries[0].id);

    await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const day10 = new Date("2026-12-10T12:00:00.000Z");
    await submitCommunityOpening(db, { animeSlug: "med_show", themeId: 201, voterHash: "v2", now: day10, openingLookup: lookup, themeFetcher: fetcher });
    await submitCommunityOpening(db, { animeSlug: "med_show", themeId: 201, voterHash: "v3", now: day10, openingLookup: lookup, themeFetcher: fetcher });

    const day10Pick = await getOrCreateDailyPicks(db, { now: day10, dailyCount: 1 });
    assert.equal(day10Pick.entries[0].animethemes_theme_id, 101);

    const reSubmitOp1 = await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, voterHash: "v4", now: day10, openingLookup: lookup, themeFetcher: fetcher });
    assert.equal(reSubmitOp1.httpStatus, 409);
    assert.equal(reSubmitOp1.body.status, "already_featured");

    const submitOp2 = await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 102, voterHash: "v4", now: day10, openingLookup: lookup, themeFetcher: fetcher });
    assert.equal(submitOp2.httpStatus, 201);

    const day11 = new Date("2026-12-11T12:00:00.000Z");
    const day11Picks = await getOrCreateDailyPicks(db, { now: day11, dailyCount: 5 });
    assert.equal(day11Picks.entries.length, 2);
    assert.equal(day11Picks.isFallback, false);

    const archiveList = await getCommunityArchive(db, { now: day11 });
    assert.equal(archiveList.httpStatus, 200);
    assert.deepEqual(archiveList.body.entries.map((e) => e.animethemes_theme_id).sort((a, b) => a - b), [101, 401]);
    assert.equal(archiveList.body.todayEntries.length, 2);

    const day12 = new Date("2026-12-12T12:00:00.000Z");
    const fallback1 = await getOrCreateDailyPicks(db, { now: day12, dailyCount: 1 });
    const fallback2 = await getOrCreateDailyPicks(db, { now: day12, dailyCount: 1 });
    assert.equal(fallback1.isFallback, true);
    assert.equal(fallback1.entries[0].id, fallback2.entries[0].id);
  });

  it("falls back to file:.data/community.db when TURSO_DATABASE_URL is blank", () => {
    assert.equal(resolveDbUrl(undefined, ""), "file:.data/community.db");
    assert.equal(resolveDbUrl("", "libsql://ignored.turso.io"), "file:.data/community.db");
    assert.equal(resolveDbUrl("   ", undefined), "file:.data/community.db");
    assert.equal(resolveDbUrl(undefined, "libsql://real.turso.io"), "libsql://real.turso.io");
  });

  it("records deduplicated scores, computes stats, and serves picks by date", async () => {
    await submitCommunityOpening(db, { animeSlug: "easy_show", themeId: 101, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const day1Pick = await getOrCreateDailyPicks(db, { now: day1, dailyCount: 1 });
    const openingId = day1Pick.entries[0].id;

    // Queued opening cannot receive scores.
    await submitCommunityOpening(db, { animeSlug: "med_show", themeId: 201, voterHash: "v1", now: day1, openingLookup: lookup, themeFetcher: fetcher });
    const queuedRow = (await db.execute("SELECT id FROM community_openings WHERE animethemes_theme_id = 201")).rows[0];
    assert.equal((await recordCommunityScore(db, { openingId: queuedRow.id, guessesUsed: 1, won: true, voterHash: "p1", now: day1 })).httpStatus, 404);

    // Invalid guessesUsed rejected.
    assert.equal((await recordCommunityScore(db, { openingId, guessesUsed: 9, won: true, voterHash: "p1", now: day1 })).httpStatus, 400);

    // Valid plays recorded & duplicate voter ignored.
    const s1 = await recordCommunityScore(db, { openingId, guessesUsed: 1, won: true, voterHash: "p1", now: day1 });
    assert.equal(s1.httpStatus, 200);
    assert.equal(s1.body.saved, true);
    assert.equal(s1.body.score, 1000);

    const dup = await recordCommunityScore(db, { openingId, guessesUsed: 4, won: true, voterHash: "p1", now: day1 });
    assert.equal(dup.body.saved, false);

    const s2 = await recordCommunityScore(db, { openingId, guessesUsed: 3, won: true, voterHash: "p2", now: day1 });
    const s3 = await recordCommunityScore(db, { openingId, guessesUsed: 5, won: false, voterHash: "p3", now: day1 });
    assert.equal(s2.body.score, 600);
    assert.equal(s3.body.score, 0);
    assert.equal(s3.body.stats.totalPlays, 3);
    assert.equal(s3.body.stats.averageScore, Math.round((1000 + 600 + 0) / 3));
    assert.equal(s3.body.stats.buckets.find((b) => b.score === 1000).count, 1);
    assert.equal(s3.body.stats.buckets.find((b) => b.score === 600).count, 1);
    assert.equal(s3.body.stats.buckets.find((b) => b.score === 0).count, 1);

    // Next day archive todayEntries + stats.
    const day2 = new Date("2026-12-02T12:00:00.000Z");
    const day2Archive = await getCommunityArchive(db, { now: day2 });
    assert.equal(day2Archive.httpStatus, 200);
    assert.equal(day2Archive.body.entries[0].stats.totalPlays, 3);
    assert.equal(day2Archive.body.todayEntries.length, 1);
  });

  it("prefers LARGE_COVER from AnimeThemes and falls back to SMALL_COVER", async () => {
    const makeAnime = (images) => ({
      id: 1,
      slug: "cover_test",
      title: { romaji: "Cover Test", english: null },
      year: 2024,
      resources: { nodes: [{ site: "MAL", externalId: 123 }] },
      images: { nodes: images },
      synonyms: [],
      animethemes: [{
        id: 77,
        type: "OP",
        sequence: 1,
        slug: "OP1",
        song: { title: { romaji: "Song" }, performances: [] },
        animethemeentries: [{ videos: { nodes: [{ link: "https://v.animethemes.moe/c.webm", audio: { link: "https://a.animethemes.moe/c.ogg" } }] } }],
      }],
    });

    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        data: {
          animePagination: {
            data: [
              makeAnime([
                { facet: "SMALL_COVER", link: "https://pub.r2.dev/anime/small-cover/a.avif" },
                { facet: "LARGE_COVER", link: "https://pub.r2.dev/anime/large-cover/a.png" },
              ]),
            ],
          },
        },
      }),
    });
    const [largeResult] = await searchAnimeThemes("cover_test");
    assert.equal(largeResult.cover, "https://pub.r2.dev/anime/large-cover/a.png");

    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        data: {
          anime: makeAnime([
            { facet: "SMALL_COVER", link: "https://pub.r2.dev/anime/small-cover/b.avif" },
          ]),
        },
      }),
    });
    const smallResult = await fetchAnimeThemeBySlugAndId("cover_test", 77);
    assert.equal(smallResult.anime.cover, "https://pub.r2.dev/anime/small-cover/b.avif");
  });

  it("prefers local cover over small-cover on submit and upgrades legacy small-cover rows on read", async () => {
    const highResLookup = makeLookup([
      { mal_id: 1, slug: "shingeki_no_kyojin", rank: 1, titles: [], cover: "https://cdn.myanimelist.net/images/anime/10/47347l.webp" },
    ]);
    const smallCoverFetcher = makeFakeFetcher(
      new Map([
        ["shingeki_no_kyojin:888", {
          anime: {
            slug: "shingeki_no_kyojin",
            name: "Shingeki no Kyojin",
            name_english: "Attack on Titan",
            titles: ["Shingeki no Kyojin"],
            year: 2013,
            mal_id: 1,
            cover: "https://pub.r2.dev/anime/small-cover/legacy.avif",
          },
          theme: {
            themeId: 888,
            opSlug: "OP1",
            opSequence: 1,
            songTitle: "Guren no Yumiya",
            songArtist: "Linked Horizon",
            video: "https://v.animethemes.moe/snk.webm",
            audio: "https://a.animethemes.moe/snk.ogg",
          },
        }],
      ])
    );

    await submitCommunityOpening(db, {
      animeSlug: "shingeki_no_kyojin",
      themeId: 888,
      voterHash: "v1",
      now: day1,
      openingLookup: highResLookup,
      themeFetcher: smallCoverFetcher,
    });
    const stored = (await db.execute("SELECT cover_url FROM community_openings WHERE animethemes_theme_id = 888")).rows[0];
    assert.equal(stored.cover_url, "https://cdn.myanimelist.net/images/anime/10/47347l.webp");

    // Simulate a legacy row saved earlier with a /small-cover/ URL for mal_id 1.
    await db.execute(
      `INSERT INTO community_openings (
        animethemes_theme_id, anime_slug, mal_id, name, name_english, titles_json,
        op_slug, op_sequence, video_url, audio_url, cover_url, year, song_title, song_artist,
        mal_rank, difficulty, status, submitted_by, submission_count, first_submitted_at, last_submitted_at,
        featured_date, featured_slot
      ) VALUES (889, 'shingeki_no_kyojin', 1, 'Shingeki no Kyojin', NULL, '["Shingeki no Kyojin"]', 'OP2', 2, 'https://v.animethemes.moe/snk2.webm', 'https://a.animethemes.moe/snk2.ogg', 'https://pub.r2.dev/anime/small-cover/old.avif', 2013, 'Jiyuu no Tsubasa', 'Linked Horizon', 1, 'easy', 'featured', 'Tester', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01', 0)`
    );
    const daily = await getOrCreateDailyPicks(db, { now: day1, dailyCount: 1 });
    assert.ok(daily.entries[0].cover);
    assert.equal(/\/small-cover\//i.test(daily.entries[0].cover), false);
  });
});
