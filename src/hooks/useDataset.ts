import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type {
  CompactOpeningMeta,
  GenreCount,
  Opening,
  OpeningMeta,
} from "../types/opening";
import { countGenres } from "../scripts/pool-utils.js";

let fullDatasetCache: Opening[] | null = null;
let fullDatasetPromise: Promise<Opening[]> | null = null;
const datasetListeners = new Set<() => void>();

let appReadyState = false;
let appBootStarted = false;
let idleId: number | null = null;
let idleTimeoutId: number | null = null;
let fallbackTimeoutId: number | null = null;
const readyListeners = new Set<() => void>();

function notifyListeners(listeners: Set<() => void>) {
  for (const listener of listeners) {
    listener();
  }
}

function loadFullDataset(): Promise<Opening[]> {
  if (fullDatasetCache) {
    return Promise.resolve(fullDatasetCache);
  }
  if (!fullDatasetPromise) {
    fullDatasetPromise = fetch("/data/openings.json")
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load data");
        return r.json() as Promise<Opening[]>;
      })
      .then((data) => {
        fullDatasetCache = data;
        notifyListeners(datasetListeners);
        return data;
      })
      .catch((err) => {
        fullDatasetPromise = null;
        throw err;
      });
  }
  return fullDatasetPromise;
}

function subscribeFullDataset(listener: () => void) {
  datasetListeners.add(listener);
  return () => {
    datasetListeners.delete(listener);
  };
}

function getFullDatasetSnapshot(): Opening[] | null {
  return fullDatasetCache;
}

function getFullDatasetServerSnapshot(): Opening[] | null {
  return null;
}

function cancelIdlePrefetch() {
  if (idleId !== null && typeof window.cancelIdleCallback === "function") {
    window.cancelIdleCallback(idleId);
    idleId = null;
  }
  if (idleTimeoutId !== null) {
    window.clearTimeout(idleTimeoutId);
    idleTimeoutId = null;
  }
}

function scheduleIdlePrefetch() {
  if (
    fullDatasetCache ||
    fullDatasetPromise ||
    idleId !== null ||
    idleTimeoutId !== null ||
    typeof window === "undefined"
  ) {
    return;
  }
  if (typeof window.requestIdleCallback === "function") {
    idleId = window.requestIdleCallback(() => {
      idleId = null;
      loadFullDataset().catch(() => {});
    });
  } else {
    idleTimeoutId = window.setTimeout(() => {
      idleTimeoutId = null;
      loadFullDataset().catch(() => {});
    }, 1000);
  }
}

function startAppBoot() {
  if (appBootStarted || typeof window === "undefined") return;
  appBootStarted = true;

  const fontsReady = Promise.all([
    document.fonts.load('400 16px "Geist Pixel"'),
    document.fonts.load('700 16px "Geist Pixel"'),
    document.fonts.load('16px "Phosphor"'),
  ]).catch(() => {});

  const timeoutReady = new Promise<void>((resolve) => {
    fallbackTimeoutId = window.setTimeout(resolve, 8000);
  });

  Promise.race([fontsReady, timeoutReady]).then(() => {
    if (fallbackTimeoutId !== null) {
      window.clearTimeout(fallbackTimeoutId);
      fallbackTimeoutId = null;
    }
    appReadyState = true;
    notifyListeners(readyListeners);
    scheduleIdlePrefetch();
  });
}

function subscribeAppReady(listener: () => void) {
  readyListeners.add(listener);
  startAppBoot();
  if (appReadyState) {
    scheduleIdlePrefetch();
  }
  return () => {
    readyListeners.delete(listener);
    if (readyListeners.size === 0) {
      cancelIdlePrefetch();
    }
  };
}

function getAppReadySnapshot(): boolean {
  return appReadyState;
}

function getAppReadyServerSnapshot(): boolean {
  return false;
}

function expandCompactMeta(
  genreNames: string[],
  compactMeta: CompactOpeningMeta[]
): OpeningMeta[] {
  return compactMeta.map(([mal_id, rank, genreIdxs]) => ({
    mal_id,
    rank,
    genres: genreIdxs.map((i) => genreNames[i]),
  }));
}

export function useDataset(
  initialGenreNames: string[] = [],
  initialCompactMeta: CompactOpeningMeta[] = []
) {
  const [dataError, setDataError] = useState("");

  const initialMeta = useMemo(
    () => expandCompactMeta(initialGenreNames, initialCompactMeta),
    [initialGenreNames, initialCompactMeta]
  );

  const fullDataset = useSyncExternalStore(
    subscribeFullDataset,
    getFullDatasetSnapshot,
    getFullDatasetServerSnapshot
  );

  const appReady = useSyncExternalStore(
    subscribeAppReady,
    getAppReadySnapshot,
    getAppReadyServerSnapshot
  );

  const dataset: Array<OpeningMeta | Opening> = fullDataset ?? initialMeta;

  const genres = useMemo(
    () => (countGenres(dataset) as GenreCount[]).filter((g) => g.count > 50),
    [dataset]
  );

  const ensureFullDataset = useCallback(() => loadFullDataset(), []);

  const directorySlugs = useMemo(
    () =>
      new Set(
        dataset
          .map((a) => a.slug)
          .filter((slug): slug is string => Boolean(slug))
      ),
    [dataset]
  );

  const animeLink = useCallback(
    (a: Opening | null): string => {
      if (a?.slug && directorySlugs.has(a.slug)) {
        return `/anime/${a.slug}`;
      }
      if (a?.mal_id != null) {
        return `https://myanimelist.net/anime/${a.mal_id}`;
      }
      if (a?.slug) {
        return `https://animethemes.moe/anime/${a.slug}`;
      }
      return "#";
    },
    [directorySlugs]
  );

  return {
    dataset,
    genres,
    dataError,
    setDataError,
    appReady,
    ensureFullDataset,
    animeLink,
  };
}
