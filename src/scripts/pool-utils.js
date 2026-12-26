// Shared pool/search helpers for the game and the anime directory.

// Normalized form for forgiving matching: lowercase, strip diacritics,
// punctuation -> space, collapse whitespace.
export function normalizeTitle(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function titlesEqual(a, b) {
  const na = normalizeTitle(a);
  return na !== "" && na === normalizeTitle(b);
}

export function countGenres(list) {
  const counts = {};
  list.forEach((a) =>
    (a.genres || []).forEach((g) => {
      counts[g] = (counts[g] || 0) + 1;
    })
  );
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));
}

/**
 * @template {{ rank?: number | null; genres?: string[] }} T
 * @param {T[]} source
 * @param {{ rankMin?: number | null; rankMax?: number | null; genres?: string[] }} [options]
 * @returns {T[]}
 */
export function filterPool(
  source,
  { rankMin = null, rankMax = null, genres = [] } = {}
) {
  return source.filter((d) => {
    if (rankMax !== null && (d.rank === null || d.rank > rankMax)) {
      return false;
    }
    if (rankMin !== null && (d.rank === null || d.rank < rankMin)) {
      return false;
    }
    if (genres.length > 0) {
      return genres.every((g) => (d.genres || []).includes(g));
    }
    return true;
  });
}

const normalizedTitles = new WeakMap();

function titleKeys(a) {
  if (!normalizedTitles.has(a)) {
    normalizedTitles.set(a, (a.titles || [a.name]).map(normalizeTitle));
  }
  return normalizedTitles.get(a);
}

export function matchTitles(pool, query) {
  const q = normalizeTitle(query);
  if (!q) return [];
  return pool.filter((a) => titleKeys(a).some((t) => t.includes(q)));
}

export const DIFFICULTY_BOUNDS = {
  easy: { rankMin: 1, rankMax: 250 },
  medium: { rankMin: 251, rankMax: 1250 },
  hard: { rankMin: 1251, rankMax: null },
};

export const DIFFICULTY_BADGES = {
  easy: { label: "Easy", cls: "badge-success" },
  medium: { label: "Medium", cls: "badge-warning" },
  hard: { label: "Hard", cls: "badge-error" },
  niche: { label: "Niche", cls: "badge-secondary" },
};

export function getDifficultyForRank(rank) {
  if (rank == null || typeof rank !== "number" || !Number.isFinite(rank) || rank <= 0) {
    return "niche";
  }
  if (rank <= DIFFICULTY_BOUNDS.easy.rankMax) return "easy";
  if (rank <= DIFFICULTY_BOUNDS.medium.rankMax) return "medium";
  return "hard";
}

export const COMMUNITY_AUDIO_TRIES = 4;

export const COMMUNITY_MAX_GUESSES = {
  easy: 5,
  medium: 6,
  hard: 7,
  niche: 8,
};

export function getCommunityMaxGuesses(difficulty) {
  return COMMUNITY_MAX_GUESSES[difficulty] ?? COMMUNITY_MAX_GUESSES.niche;
}

export function getCommunityGuessPenalty(difficulty) {
  return Math.ceil(1000 / getCommunityMaxGuesses(difficulty));
}

export function getCommunityScore(difficulty, guessesUsed, won) {
  if (!won) return 0;
  const maxGuesses = getCommunityMaxGuesses(difficulty);
  const clampedUsed = Math.min(maxGuesses, Math.max(1, Math.floor(Number(guessesUsed) || 1)));
  return Math.max(0, 1000 - (clampedUsed - 1) * getCommunityGuessPenalty(difficulty));
}

export function getCommunityNextPoints(difficulty, consumed = 0) {
  return getCommunityScore(difficulty, Math.max(0, Math.floor(Number(consumed) || 0)) + 1, true);
}

export function getCommunityScoreBuckets(difficulty) {
  const maxGuesses = getCommunityMaxGuesses(difficulty);
  const wonScores = [];
  for (let used = maxGuesses; used >= 1; used--) {
    wonScores.push(getCommunityScore(difficulty, used, true));
  }
  return [0, ...wonScores];
}

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
