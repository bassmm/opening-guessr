import { DIFFICULTY_BADGES, normalizeTitle } from "./pool-utils.js";

export const COMMUNITY_DAILY_STORAGE_KEY = "openingGuessr_communityDaily_v1";

export function readAllDailyRecords(storage = globalThis.window?.localStorage) {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(COMMUNITY_DAILY_STORAGE_KEY) || "null");
    if (!parsed || typeof parsed !== "object") return {};
    if (parsed.byDate && typeof parsed.byDate === "object" && !Array.isArray(parsed.byDate)) {
      return { ...parsed.byDate };
    }
    if (typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
      return { [parsed.date]: parsed };
    }
    return {};
  } catch {
    return {};
  }
}

export function writeDailyRecord(dateUtc, record, storage = globalThis.window?.localStorage) {
  if (!dateUtc || !record || !storage) return false;
  try {
    const byDate = readAllDailyRecords(storage);
    byDate[dateUtc] = { ...record, date: dateUtc };
    storage.setItem(COMMUNITY_DAILY_STORAGE_KEY, JSON.stringify({ byDate }));
    return true;
  } catch {
    return false;
  }
}

export function formatCountdown(nextRolloverIso, nowMs = Date.now()) {
  const targetMs = Date.parse(nextRolloverIso || "");
  if (!Number.isFinite(targetMs)) return "00:00:00";
  const s = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export const resultIcon = (result) => (!result?.correct ? "❌" : result.mode === "video" ? "🎬" : "🎧");

export function buildCommunityShareText({ date, score, maxScore, results = [], isFallback = false }) {
  const icons = results.map(resultIcon).join("");
  const label = isFallback ? "Community (Encore)" : "Community";
  const first = results[0];
  const badge = results.length === 1 && DIFFICULTY_BADGES[first?.difficulty];
  const triesPart =
    results.length === 1 &&
    Number.isFinite(first?.guessesUsed) &&
    Number.isFinite(first?.maxGuesses)
      ? `${first.correct ? first.guessesUsed : "X"}/${first.maxGuesses} · `
      : "";
  const line = badge
    ? `${icons} [${badge.label}] ${triesPart}${score}/${maxScore}`
    : `${icons} ${triesPart}${score}/${maxScore}`;
  return `Opening Guessr ${label} — ${date}\n${line}\nhttps://www.opguessr.com/?mode=community`;
}

function dedupeTitles(...lists) {
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    for (const raw of list || []) {
      const trimmed = typeof raw === "string" ? raw.trim() : "";
      const key = normalizeTitle(trimmed);
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  return out;
}

export function mergeCommunityPool(dataset = [], communityRounds = []) {
  const pool = dataset.map((item) => ({ ...item, titles: [...(item.titles || (item.name ? [item.name] : []))] }));
  const byMalId = new Map();
  const byNormName = new Map();
  pool.forEach((item, i) => {
    if (item.mal_id != null) byMalId.set(Number(item.mal_id), i);
    const key = normalizeTitle(item.name);
    if (key && !byNormName.has(key)) byNormName.set(key, i);
  });

  const rounds = communityRounds.map((round) => {
    const idx =
      round.mal_id != null && byMalId.has(Number(round.mal_id))
        ? byMalId.get(Number(round.mal_id))
        : byNormName.get(normalizeTitle(round.name)) ?? -1;
    if (idx >= 0) {
      const existing = pool[idx];
      const titles = dedupeTitles(existing.titles, round.titles, [existing.name, existing.name_english, round.name, round.name_english]);
      pool[idx] = { ...existing, titles };
      return { ...round, titles, cover: round.cover || existing.cover || null };
    }
    const copy = { ...round, titles: dedupeTitles(round.titles, [round.name, round.name_english]) };
    const nextIdx = pool.length;
    pool.push(copy);
    if (copy.mal_id != null) byMalId.set(Number(copy.mal_id), nextIdx);
    const key = normalizeTitle(copy.name);
    if (key && !byNormName.has(key)) byNormName.set(key, nextIdx);
    return copy;
  });

  return { pool, rounds };
}
