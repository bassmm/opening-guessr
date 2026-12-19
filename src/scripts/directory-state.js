const STORAGE_KEY = "opguessr:directory-state:v1";
const VALID_SORTS = new Set(["rank", "score", "year"]);

/**
 * @typedef {"rank" | "score" | "year"} SortBy
 * @typedef {{ query: string; sortBy: SortBy; selectedGenres: string[]; page: number }} DirectoryState
 */

/** @type {DirectoryState} */
export const DEFAULT_DIRECTORY_STATE = Object.freeze({
  query: "",
  sortBy: "rank",
  selectedGenres: /** @type {string[]} */ (Object.freeze([])),
  page: 1,
});

function safeSessionStorage() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {DirectoryState} s
 */
function isDefaultState(s) {
  return (
    s.query === "" &&
    s.sortBy === "rank" &&
    s.selectedGenres.length === 0 &&
    s.page === 1
  );
}

/**
 * @param {DirectoryState} a
 * @param {DirectoryState} b
 */
function statesEqual(a, b) {
  if (
    a.query !== b.query ||
    a.sortBy !== b.sortBy ||
    a.page !== b.page ||
    a.selectedGenres.length !== b.selectedGenres.length
  ) {
    return false;
  }
  for (let i = 0; i < a.selectedGenres.length; i++) {
    if (a.selectedGenres[i] !== b.selectedGenres[i]) return false;
  }
  return true;
}

/**
 * @param {unknown} raw
 * @returns {DirectoryState}
 */
export function normalizeDirectoryState(raw) {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_DIRECTORY_STATE;
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const query = typeof obj.query === "string" ? obj.query : "";
  const sortBy =
    typeof obj.sortBy === "string" && VALID_SORTS.has(obj.sortBy)
      ? /** @type {SortBy} */ (obj.sortBy)
      : "rank";
  const selectedGenres = [];
  if (Array.isArray(obj.selectedGenres)) {
    const seen = new Set();
    for (const g of obj.selectedGenres) {
      if (typeof g === "string" && g.length > 0 && !seen.has(g)) {
        seen.add(g);
        selectedGenres.push(g);
      }
    }
  }
  const page =
    typeof obj.page === "number" && Number.isInteger(obj.page) && obj.page >= 1
      ? obj.page
      : 1;

  const normalized = { query, sortBy, selectedGenres, page };
  return isDefaultState(normalized) ? DEFAULT_DIRECTORY_STATE : normalized;
}

/**
 * @param {Performance | undefined} [perf]
 * @returns {boolean}
 */
export function isReloadNavigation(perf = globalThis.performance) {
  try {
    const entries = perf?.getEntriesByType?.("navigation");
    const first = /** @type {PerformanceNavigationTiming | undefined} */ (
      entries?.[0]
    );
    return first?.type === "reload";
  } catch {
    return false;
  }
}

/**
 * @returns {DirectoryState}
 */
export function readInitialDirectoryState() {
  const storage = safeSessionStorage();
  if (isReloadNavigation()) {
    try {
      storage?.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_DIRECTORY_STATE;
  }
  if (!storage) return DEFAULT_DIRECTORY_STATE;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DIRECTORY_STATE;
    return normalizeDirectoryState(JSON.parse(raw));
  } catch {
    return DEFAULT_DIRECTORY_STATE;
  }
}

/**
 * @param {DirectoryState} next
 */
export function writeDirectoryState(next) {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    if (isDefaultState(next)) {
      storage.removeItem(STORAGE_KEY);
    } else {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota/access errors
  }
}

let initialized = false;
/** @type {DirectoryState} */
let state = DEFAULT_DIRECTORY_STATE;
/** @type {Set<() => void>} */
const listeners = new Set();

/**
 * @returns {DirectoryState}
 */
export function getDirectoryStateSnapshot() {
  if (!initialized && typeof window !== "undefined") {
    initialized = true;
    state = readInitialDirectoryState();
  }
  return state;
}

/**
 * @returns {DirectoryState}
 */
export function getDirectoryStateServerSnapshot() {
  return DEFAULT_DIRECTORY_STATE;
}

/**
 * @param {() => void} listener
 * @returns {() => void}
 */
export function subscribeDirectoryState(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * @param {(prev: DirectoryState) => Partial<DirectoryState>} updater
 */
export function updateDirectoryState(updater) {
  const prev = getDirectoryStateSnapshot();
  const next = normalizeDirectoryState({ ...prev, ...updater(prev) });
  if (statesEqual(prev, next)) return;
  initialized = true;
  state = next;
  writeDirectoryState(next);
  for (const listener of listeners) {
    listener();
  }
}

export function _resetDirectoryStateForTests() {
  initialized = false;
  state = DEFAULT_DIRECTORY_STATE;
  listeners.clear();
}
