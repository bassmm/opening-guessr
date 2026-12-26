export const STRIP_QUERY_PARAMS = [
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "dclid",
  "msclkid",
  "twclid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "si",
  "ref_src",
  "ref_url",
];

/**
 * Safely send an Umami custom event when the tracker is loaded.
 */
export function trackEvent(name, data) {
  try {
    const umami = globalThis.window?.umami;
    if (typeof umami?.track !== "function") return false;
    if (data && Object.keys(data).length > 0) {
      umami.track(name, data);
    } else {
      umami.track(name);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Compactly pack game mode and option into one string to save event property quota.
 */
export function formatGameMode({
  listMode,
  difficultyLevel,
  difficulty,
  listSource,
}) {
  if (listMode === "difficulty") return `difficulty:${difficultyLevel}`;
  if (listMode === "popular") return `popular:${difficulty}`;
  if (listMode === "mylist") return `mylist:${listSource}`;
  if (listMode === "community") return "community";
  return String(listMode || "unknown");
}

/**
 * Build minimal properties for a `game-start` event, omitting `filtered` unless true.
 */
export function buildGameStartData({
  listMode,
  difficultyLevel,
  difficulty,
  listSource,
  selectedGenres,
}) {
  const data = {
    mode: formatGameMode({ listMode, difficultyLevel, difficulty, listSource }),
  };
  if (Array.isArray(selectedGenres) && selectedGenres.length > 0) {
    data.filtered = true;
  }
  return data;
}

/**
 * Build summary properties for a `game-complete` event.
 */
export function buildGameCompleteData({ score, results }) {
  const correct = (results || []).filter((r) => r.correct).length;
  return { score, correct };
}
