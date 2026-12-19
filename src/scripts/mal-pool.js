// Builds a playable opening pool from a user's MAL or AniList list:
// 1. Fetches the list via the Netlify function for the chosen source
// 2. Resolves opening videos via the AnimeThemes GraphQL API (batched)
// 3. Caches the resolved pool in localStorage (24h TTL)

import {
  pickOpEntry,
  queryAnimeThemes,
  mapThemesByMalId,
  collectTitles,
} from "../lib/animethemes.js";

const BATCH_SIZE = 50;
const CACHE_TTL = 24 * 60 * 60 * 1000;

// entries: [{ mal_id, title, genres }] -> pool entries in the openings.json shape
export async function resolveOpenings(entries, onProgress) {
  const pool = [];
  const batches = [];
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    batches.push(entries.slice(i, i + BATCH_SIZE));
  }

  let failedBatches = 0;
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    let themes = [];
    try {
      themes = await queryAnimeThemes(batch.map((e) => e.mal_id), {
        throwOnError: true,
      });
    } catch {
      failedBatches++;
    }
    const themesByMalId = mapThemesByMalId(themes);

    for (const entry of batch) {
      const themeData = themesByMalId.get(entry.mal_id);
      if (!themeData) continue;
      const op = pickOpEntry(themeData);
      if (!op) continue;

      pool.push({
        mal_id: entry.mal_id,
        name: op.name,
        name_english: themeData.title?.english || null,
        titles: collectTitles(themeData, entry.title),
        genres: entry.genres || [],
        cover: entry.cover || null,
        slug: op.slug,
        video: op.video,
        audio: op.audio,
        song: { title: op.songTitle, artist: op.songArtist },
      });
    }

    if (onProgress) onProgress(b + 1, batches.length);
  }

  if (batches.length > 0 && failedBatches === batches.length) {
    throw new Error("Failed to reach AnimeThemes. Please try again.");
  }

  return pool;
}

function cacheKey(source, username) {
  return `og_pool_${source}_${username.toLowerCase()}`;
}

export function readPoolCache(source, username) {
  try {
    const raw = localStorage.getItem(cacheKey(source, username));
    if (!raw) return null;
    const { ts, pool } = JSON.parse(raw);
    if (!Array.isArray(pool) || pool.length === 0 || Date.now() - ts > CACHE_TTL) return null;
    return pool;
  } catch {
    return null;
  }
}

const ENDPOINTS = {
  mal: "/.netlify/functions/animelist",
  anilist: "/.netlify/functions/anilist-list",
};

/**
 * @param {"mal" | "anilist"} source
 * @param {string} username
 * @param {{ force?: boolean; onProgress?: (done: number, total: number) => void }} [options]
 */
export async function loadPool(source, username, { force = false, onProgress } = {}) {
  if (!force) {
    const cached = readPoolCache(source, username);
    if (cached) return cached;
  }

  const res = await fetch(
    `${ENDPOINTS[source]}?username=${encodeURIComponent(username)}`
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to load anime list");
  }
  const entries = data.entries || [];

  const pool = await resolveOpenings(entries, onProgress);

  if (pool.length > 0) {
    try {
      localStorage.setItem(
        cacheKey(source, username),
        JSON.stringify({ ts: Date.now(), pool })
      );
    } catch {
      // localStorage full/unavailable — caching is best-effort
    }
  }

  return pool;
}
