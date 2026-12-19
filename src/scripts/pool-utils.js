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

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
