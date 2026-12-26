import crypto from "node:crypto";
import { loadOpenings } from "../data/load-openings.js";
import {
  getCommunityMaxGuesses,
  getCommunityScore,
  getCommunityScoreBuckets,
  getDifficultyForRank,
} from "../scripts/pool-utils.js";
import { fetchAnimeThemeBySlugAndId } from "./animethemes.js";

export const AGING_PER_DAY = 0.25;
export const MAX_DAILY_SUBMISSIONS = 10;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS community_openings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animethemes_theme_id INTEGER NOT NULL UNIQUE,
    anime_slug TEXT NOT NULL,
    mal_id INTEGER,
    name TEXT NOT NULL,
    name_english TEXT,
    titles_json TEXT NOT NULL,
    op_slug TEXT NOT NULL,
    op_sequence INTEGER NOT NULL DEFAULT 1,
    video_url TEXT,
    audio_url TEXT,
    cover_url TEXT,
    year INTEGER,
    song_title TEXT,
    song_artist TEXT,
    mal_rank INTEGER,
    difficulty TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    submitted_by TEXT,
    submission_count INTEGER NOT NULL DEFAULT 1,
    first_submitted_at TEXT NOT NULL,
    last_submitted_at TEXT NOT NULL,
    featured_date TEXT,
    featured_slot INTEGER
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_community_featured_slot
   ON community_openings (featured_date, featured_slot)`,
  `CREATE INDEX IF NOT EXISTS idx_community_status ON community_openings (status)`,
  `CREATE TABLE IF NOT EXISTS community_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    opening_id INTEGER NOT NULL,
    voter_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(opening_id, voter_hash),
    FOREIGN KEY(opening_id) REFERENCES community_openings(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_votes_voter_created
   ON community_votes (voter_hash, created_at)`,
  `CREATE TABLE IF NOT EXISTS community_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    opening_id INTEGER NOT NULL,
    voter_hash TEXT NOT NULL,
    score INTEGER NOT NULL,
    guesses_used INTEGER NOT NULL,
    won INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(opening_id, voter_hash),
    FOREIGN KEY(opening_id) REFERENCES community_openings(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_scores_opening
   ON community_scores (opening_id)`,
];

export function computePriorityScore(submissionCount, firstSubmittedAtIso, nowMs = Date.now()) {
  const ts = Date.parse(firstSubmittedAtIso);
  const ageDays = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 86_400_000) : 0;
  return 1 + Math.log2(Math.max(1, Number(submissionCount) || 1)) + AGING_PER_DAY * ageDays;
}

export function sortQueuedOpenings(rows, nowMs = Date.now()) {
  return [...rows]
    .map((row) => ({ ...row, priority: computePriorityScore(row.submission_count, row.first_submitted_at, nowMs) }))
    .sort((a, b) =>
      b.priority - a.priority ||
      (Date.parse(a.first_submitted_at) || 0) - (Date.parse(b.first_submitted_at) || 0) ||
      (a.id ?? 0) - (b.id ?? 0)
    );
}

export const getUtcDateString = (now = new Date()) => now.toISOString().slice(0, 10);

export const getNextUtcRolloverIso = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

export function getDailyCount(raw = process.env.COMMUNITY_DAILY_COUNT) {
  const n = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(5, n) : 1;
}

export function pickDeterministicFallback(pastRows, dateUtc, count = 1) {
  const list = [...pastRows].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  if (!list.length) return [];
  let hash = 0;
  for (const ch of String(dateUtc || "")) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const start = Math.abs(hash) % list.length;
  const take = Math.min(Math.max(0, count), list.length);
  return Array.from({ length: take }, (_, i) => list[(start + i) % list.length]);
}

export function sanitizeDisplayName(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 32).trim();
  return cleaned || null;
}

export const extractClientIp = (req) =>
  req.headers?.get("x-nf-client-connection-ip")?.trim() ||
  req.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
  "local";

export function hashVoter(
  ip,
  secret = process.env.TURSO_AUTH_TOKEN || "opening-guessr-dev"
) {
  return crypto.createHmac("sha256", secret).update(ip).digest("hex");
}

const isSmallCoverUrl = (url) => typeof url === "string" && /\/small-cover\//i.test(url);

export function rowToCommunityOpening(row) {
  let titles = [row.name];
  try {
    const parsed = Array.isArray(row.titles_json) ? row.titles_json : JSON.parse(row.titles_json);
    if (Array.isArray(parsed) && parsed.length) titles = parsed;
  } catch {}
  return {
    id: Number(row.id),
    animethemes_theme_id: Number(row.animethemes_theme_id),
    mal_id: row.mal_id != null ? Number(row.mal_id) : null,
    name: row.name,
    name_english: row.name_english || null,
    titles,
    slug: row.anime_slug,
    op_slug: row.op_slug,
    op_sequence: Number(row.op_sequence) || 1,
    video: row.video_url || null,
    audio: row.audio_url || null,
    cover: row.cover_url || null,
    year: row.year != null ? Number(row.year) : null,
    rank: row.mal_rank != null ? Number(row.mal_rank) : null,
    genres: [],
    difficulty: row.difficulty,
    song: { title: row.song_title || null, artist: row.song_artist || null },
    submitted_by: row.submitted_by || null,
    submission_count: Number(row.submission_count) || 1,
    featured_date: row.featured_date || null,
  };
}

const normalizeArgs = (args) => (args || []).map((v) => (v === undefined ? null : v));
const isQuerySql = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql) || /\bRETURNING\b/i.test(sql);
const isUniqueErr = (err) => /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE|CONSTRAINT/i.test(String(err));
const toResult = (res) => ({
  rows: (res.rows || []).map((r) => ({ ...r })),
  rowsAffected: Number(res.rowsAffected ?? 0),
});

export function resolveDbUrl(url, envUrl = process.env.TURSO_DATABASE_URL) {
  return (url ?? envUrl ?? "").trim() || "file:.data/community.db";
}

export async function createCommunityDb({ url, authToken } = {}) {
  const dbUrl = resolveDbUrl(url);
  if (/^(libsql|https?):\/\//i.test(dbUrl)) {
    const { createClient } = await import("@libsql/client/web");
    const client = createClient({ url: dbUrl, authToken: (authToken ?? process.env.TURSO_AUTH_TOKEN) || undefined });
    return {
      execute: async (sql, args = []) => toResult(await client.execute({ sql, args: normalizeArgs(args) })),
      batch: async (stmts) =>
        (await client.batch(
          stmts.map((s) => (typeof s === "string" ? { sql: s, args: [] } : { sql: s.sql, args: normalizeArgs(s.args) })),
          "write"
        )).map(toResult),
      close: () => client.close?.(),
    };
  }

  const { DatabaseSync } = await import("node:sqlite");
  const filePath = dbUrl.startsWith("file:") ? dbUrl.slice(5) : dbUrl;
  if (filePath !== ":memory:") {
    const [{ mkdirSync }, path] = await Promise.all([import("node:fs"), import("node:path")]);
    mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  db.exec(filePath === ":memory:" ? "PRAGMA foreign_keys = ON;" : "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  const runSingle = (sql, args = []) => {
    const stmt = db.prepare(sql);
    const clean = normalizeArgs(args);
    if (isQuerySql(sql)) return { rows: stmt.all(...clean).map((r) => ({ ...r })), rowsAffected: 0 };
    return { rows: [], rowsAffected: Number(stmt.run(...clean).changes ?? 0) };
  };
  return {
    execute: async (sql, args = []) => runSingle(sql, args),
    batch: async (stmts) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const out = stmts.map((s) => (typeof s === "string" ? runSingle(s) : runSingle(s.sql, s.args)));
        db.exec("COMMIT");
        return out;
      } catch (err) {
        try { db.exec("ROLLBACK"); } catch {}
        throw err;
      }
    },
    close: () => db.close(),
  };
}

export const ensureSchema = (db) => db.batch(SCHEMA_STATEMENTS);

let dbPromise = null;
export async function getCommunityDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await createCommunityDb();
      await ensureSchema(db);
      return db;
    })().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

let lookupCache = null;
async function getOpeningLookup() {
  if (lookupCache) return lookupCache;
  const byMalId = new Map();
  const bySlug = new Map();
  try {
    for (const o of await loadOpenings()) {
      const entry = { rank: typeof o.rank === "number" ? o.rank : null, titles: o.titles || [], cover: o.cover || null };
      if (o.mal_id != null) byMalId.set(Number(o.mal_id), entry);
      if (o.slug) bySlug.set(String(o.slug), entry);
    }
  } catch {}
  lookupCache = { byMalId, bySlug };
  return lookupCache;
}

const getQueueCount = async (db) =>
  Number((await db.execute("SELECT COUNT(*) AS count FROM community_openings WHERE status = 'queued'")).rows[0]?.count ?? 0);

const getFeaturedForDate = async (db, dateUtc) =>
  (await db.execute(
    "SELECT * FROM community_openings WHERE status = 'featured' AND featured_date = ? ORDER BY featured_slot ASC, id ASC",
    [dateUtc]
  )).rows;

function mergeUniqueStrings(...lists) {
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    for (const item of list || []) {
      const t = typeof item === "string" ? item.trim() : "";
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        out.push(t);
      }
    }
  }
  return out;
}

async function attachScoreStats(db, entries) {
  if (!entries.length) return entries;
  const needsCoverLookup = entries.some((e) => (!e.cover || isSmallCoverUrl(e.cover)) && (e.mal_id != null || e.slug));
  const lookup = needsCoverLookup ? await getOpeningLookup() : null;
  const ids = [...new Set(entries.map((e) => Number(e.id)).filter((id) => Number.isInteger(id) && id > 0))];
  const countsByOpening = new Map();
  if (ids.length > 0) {
    const placeholders = ids.map(() => "?").join(", ");
    const res = await db.execute(
      `SELECT opening_id, score, COUNT(*) AS count FROM community_scores WHERE opening_id IN (${placeholders}) GROUP BY opening_id, score`,
      ids
    );
    for (const row of res.rows) {
      const openingId = Number(row.opening_id);
      let map = countsByOpening.get(openingId);
      if (!map) {
        map = new Map();
        countsByOpening.set(openingId, map);
      }
      map.set(Number(row.score), Number(row.count));
    }
  }
  return entries.map((entry) => {
    const scoreCounts = countsByOpening.get(Number(entry.id)) || new Map();
    const scoreKeys = getCommunityScoreBuckets(entry.difficulty);
    let totalPlays = 0;
    let totalScore = 0;
    const buckets = scoreKeys.map((score) => {
      const count = scoreCounts.get(score) ?? 0;
      totalPlays += count;
      totalScore += score * count;
      return { score, count };
    });
    for (const [score, count] of scoreCounts.entries()) {
      if (!scoreKeys.includes(score)) {
        totalPlays += count;
        totalScore += score * count;
      }
    }
    const upgradedCover =
      lookup && (!entry.cover || isSmallCoverUrl(entry.cover))
        ? (entry.mal_id != null && lookup.byMalId.get(entry.mal_id)?.cover) ||
          (entry.slug && lookup.bySlug.get(entry.slug)?.cover) ||
          entry.cover ||
          null
        : entry.cover;
    return {
      ...entry,
      ...(lookup ? { cover: upgradedCover } : {}),
      stats: {
        totalPlays,
        averageScore: totalPlays > 0 ? Math.round(totalScore / totalPlays) : null,
        buckets,
      },
    };
  });
}

export async function getOrCreateDailyPicks(db, { now = new Date(), dailyCount = getDailyCount() } = {}) {
  const date = getUtcDateString(now);
  const nextRolloverUtc = getNextUtcRolloverIso(now);

  const existing = await getFeaturedForDate(db, date);
  if (existing.length > 0) {
    return {
      date,
      dailyCount,
      isFallback: false,
      queueCount: await getQueueCount(db),
      nextRolloverUtc,
      entries: await attachScoreStats(db, existing.map(rowToCommunityOpening)),
    };
  }

  const queued = sortQueuedOpenings((await db.execute("SELECT * FROM community_openings WHERE status = 'queued'")).rows, now.getTime());
  if (queued.length > 0) {
    try {
      await db.batch(
        queued.slice(0, dailyCount).map((row, slot) => ({
          sql: "UPDATE community_openings SET status = 'featured', featured_date = ?, featured_slot = ? WHERE id = ? AND status = 'queued'",
          args: [date, slot, row.id],
        }))
      );
    } catch (err) {
      if (!isUniqueErr(err)) throw err;
    }
    const promoted = await getFeaturedForDate(db, date);
    return {
      date,
      dailyCount,
      isFallback: false,
      queueCount: await getQueueCount(db),
      nextRolloverUtc,
      entries: await attachScoreStats(db, promoted.map(rowToCommunityOpening)),
    };
  }

  const past = (await db.execute("SELECT * FROM community_openings WHERE status = 'featured' AND featured_date < ? ORDER BY id ASC", [date])).rows;
  if (past.length > 0) {
    return {
      date,
      dailyCount,
      isFallback: true,
      queueCount: 0,
      nextRolloverUtc,
      entries: await attachScoreStats(db, pickDeterministicFallback(past, date, dailyCount).map(rowToCommunityOpening)),
    };
  }
  return { date, dailyCount, isFallback: false, queueCount: 0, nextRolloverUtc, entries: [] };
}

export async function recordCommunityScore(db, { openingId, guessesUsed, won, voterHash, now = new Date() } = {}) {
  const numId = Number(openingId);
  if (!Number.isInteger(numId) || numId <= 0) {
    return { httpStatus: 400, body: { error: "Invalid openingId." } };
  }
  if (typeof won !== "boolean") {
    return { httpStatus: 400, body: { error: "won must be a boolean." } };
  }
  if (!voterHash || typeof voterHash !== "string") {
    return { httpStatus: 400, body: { error: "Unable to identify voter." } };
  }

  const todayUtc = getUtcDateString(now);
  const row = (
    await db.execute(
      "SELECT id, difficulty FROM community_openings WHERE id = ? AND status = 'featured' AND featured_date <= ?",
      [numId, todayUtc]
    )
  ).rows[0];
  if (!row) {
    return { httpStatus: 404, body: { error: "Featured community opening not found." } };
  }

  const maxGuesses = getCommunityMaxGuesses(row.difficulty);
  const numGuesses = Number(guessesUsed);
  if (!Number.isInteger(numGuesses) || numGuesses < 1 || numGuesses > maxGuesses) {
    return { httpStatus: 400, body: { error: `guessesUsed must be an integer between 1 and ${maxGuesses}.` } };
  }

  const score = getCommunityScore(row.difficulty, numGuesses, won);
  const res = await db.execute(
    "INSERT OR IGNORE INTO community_scores (opening_id, voter_hash, score, guesses_used, won, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [numId, voterHash, score, numGuesses, won ? 1 : 0, now.toISOString()]
  );
  const [withStats] = await attachScoreStats(db, [{ id: numId, difficulty: row.difficulty }]);
  return { httpStatus: 200, body: { saved: res.rowsAffected > 0, score, stats: withStats.stats } };
}

async function handleExistingOpening(db, existing, { sanitizedName, voterHash, nowIso }) {
  if (existing.status === "featured") {
    return { httpStatus: 409, body: { status: "already_featured", featuredDate: existing.featured_date, message: "This opening was already featured in Community Favorites!" } };
  }
  if (existing.status === "removed") {
    return { httpStatus: 409, body: { status: "removed", message: "This opening is not eligible for the queue." } };
  }
  const vote = await db.execute("INSERT OR IGNORE INTO community_votes (opening_id, voter_hash, created_at) VALUES (?, ?, ?)", [existing.id, voterHash, nowIso]);
  if (vote.rowsAffected === 0) {
    return {
      httpStatus: 200,
      body: { status: "already_voted", submissionCount: Number(existing.submission_count) || 1, queueCount: await getQueueCount(db), message: "You already submitted this opening — it's in the queue!" },
    };
  }
  await db.execute(
    `UPDATE community_openings
     SET submission_count = (SELECT COUNT(*) FROM community_votes WHERE opening_id = ?),
         last_submitted_at = ?, submitted_by = COALESCE(submitted_by, ?)
     WHERE id = ?`,
    [existing.id, nowIso, sanitizedName, existing.id]
  );
  const count = Number((await db.execute("SELECT submission_count FROM community_openings WHERE id = ?", [existing.id])).rows[0]?.submission_count ?? 1);
  return {
    httpStatus: 200,
    body: { status: "boosted", submissionCount: count, queueCount: await getQueueCount(db), message: "Already in the queue — your submission boosted its priority!" },
  };
}

export async function submitCommunityOpening(
  db,
  { animeSlug, themeId, displayName = null, voterHash, now = new Date(), maxDailySubmissions = MAX_DAILY_SUBMISSIONS, openingLookup = null, themeFetcher = fetchAnimeThemeBySlugAndId }
) {
  const cleanSlug = typeof animeSlug === "string" ? animeSlug.trim() : "";
  const id = Number(themeId);
  if (!cleanSlug || cleanSlug.length > 120) return { httpStatus: 400, body: { status: "invalid", error: "Invalid anime slug." } };
  if (!Number.isInteger(id) || id <= 0) return { httpStatus: 400, body: { status: "invalid", error: "Invalid opening theme ID." } };
  if (!voterHash) return { httpStatus: 400, body: { status: "invalid", error: "Unable to identify voter." } };

  const todayStartIso = `${getUtcDateString(now)}T00:00:00.000Z`;
  const used = Number((await db.execute("SELECT COUNT(*) AS count FROM community_votes WHERE voter_hash = ? AND created_at >= ?", [voterHash, todayStartIso])).rows[0]?.count ?? 0);
  if (used >= maxDailySubmissions) {
    return { httpStatus: 429, body: { status: "rate_limited", error: "Daily submission limit reached. Try again tomorrow!" } };
  }

  const sanitizedName = sanitizeDisplayName(displayName);
  const nowIso = now.toISOString();
  const existing = (await db.execute("SELECT * FROM community_openings WHERE animethemes_theme_id = ?", [id])).rows[0];
  if (existing) return handleExistingOpening(db, existing, { sanitizedName, voterHash, nowIso });

  let fetched;
  try {
    fetched = await themeFetcher(cleanSlug, id);
  } catch (err) {
    return { httpStatus: 502, body: { status: "upstream_error", error: err instanceof Error ? err.message : "Failed to reach AnimeThemes." } };
  }
  if (!fetched) return { httpStatus: 404, body: { status: "not_found", error: "Opening not found on AnimeThemes or missing playable media." } };

  const lookup = openingLookup ?? (await getOpeningLookup());
  const local = (fetched.anime.mal_id != null && lookup.byMalId.get(fetched.anime.mal_id)) || lookup.bySlug.get(fetched.anime.slug) || null;
  const rank = local?.rank ?? null;
  const difficulty = getDifficultyForRank(rank);
  const titles = mergeUniqueStrings(fetched.anime.titles, local?.titles, [fetched.anime.name, fetched.anime.name_english]);

  try {
    await db.batch([
      {
        sql: `INSERT INTO community_openings (
                animethemes_theme_id, anime_slug, mal_id, name, name_english, titles_json,
                op_slug, op_sequence, video_url, audio_url, cover_url, year, song_title, song_artist,
                mal_rank, difficulty, status, submitted_by, submission_count, first_submitted_at, last_submitted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, 1, ?, ?)`,
        args: [
          fetched.theme.themeId, fetched.anime.slug, fetched.anime.mal_id, fetched.anime.name, fetched.anime.name_english,
          JSON.stringify(titles), fetched.theme.opSlug, fetched.theme.opSequence, fetched.theme.video, fetched.theme.audio,
          fetched.anime.cover && !isSmallCoverUrl(fetched.anime.cover) ? fetched.anime.cover : local?.cover || fetched.anime.cover || null, fetched.anime.year, fetched.theme.songTitle, fetched.theme.songArtist,
          rank, difficulty, sanitizedName, nowIso, nowIso,
        ],
      },
      {
        sql: "INSERT INTO community_votes (opening_id, voter_hash, created_at) VALUES ((SELECT id FROM community_openings WHERE animethemes_theme_id = ?), ?, ?)",
        args: [fetched.theme.themeId, voterHash, nowIso],
      },
    ]);
  } catch (err) {
    if (isUniqueErr(err)) {
      const retry = (await db.execute("SELECT * FROM community_openings WHERE animethemes_theme_id = ?", [id])).rows[0];
      if (retry) return handleExistingOpening(db, retry, { sanitizedName, voterHash, nowIso });
    }
    throw err;
  }
  return { httpStatus: 201, body: { status: "queued", difficulty, queueCount: await getQueueCount(db), message: "Added to the Community Favorites queue!" } };
}

export async function getCommunityArchive(db, { now = new Date(), limit = 24, offset = 0, dailyCount = getDailyCount() } = {}) {
  const todayUtc = getUtcDateString(now);
  const daily = await getOrCreateDailyPicks(db, { now, dailyCount });
  const safeLimit = Math.min(400, Math.max(1, Number.parseInt(String(limit), 10) || 24));
  const safeOffset = Math.max(0, Number.parseInt(String(offset), 10) || 0);

  const [countRes, listRes] = await Promise.all([
    db.execute("SELECT COUNT(*) AS total FROM community_openings WHERE status = 'featured' AND featured_date < ?", [todayUtc]),
    db.execute("SELECT * FROM community_openings WHERE status = 'featured' AND featured_date < ? ORDER BY featured_date DESC, featured_slot ASC, id DESC LIMIT ? OFFSET ?", [todayUtc, safeLimit, safeOffset]),
  ]);
  const entries = await attachScoreStats(db, listRes.rows.map(rowToCommunityOpening));
  return {
    httpStatus: 200,
    body: {
      entries,
      total: Number(countRes.rows[0]?.total ?? 0),
      queueCount: daily.queueCount,
      dailyCount: daily.dailyCount,
      todayDate: daily.date,
      todayIsFallback: daily.isFallback,
      todayEntries: daily.entries,
      nextRolloverUtc: daily.nextRolloverUtc,
    },
  };
}
