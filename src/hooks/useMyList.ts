import { useCallback, useState } from "react";
import type { GenreCount, ListSource, Opening } from "../types/opening";
import { loadPool } from "../scripts/mal-pool.js";
import { countGenres } from "../scripts/pool-utils.js";
import { trackEvent } from "../scripts/analytics.js";

export function useMyList() {
  const [listSource, setListSourceState] = useState<ListSource>("mal");
  const [listUsername, setListUsername] = useState("");
  const [listPool, setListPool] = useState<Opening[]>([]);
  const [listGenres, setListGenres] = useState<GenreCount[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listProgress, setListProgress] = useState("");
  const [listProgressCounts, setListProgressCounts] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [listError, setListError] = useState("");

  const changeListSource = useCallback(
    (source: ListSource): boolean => {
      if (source === listSource) return false;
      setListSourceState(source);
      setListPool([]);
      setListGenres([]);
      setListError("");
      return true;
    },
    [listSource]
  );

  const loadMyList = useCallback(
    async (force = false): Promise<boolean> => {
      const username = listUsername.trim();
      if (!username || listLoading) return false;
      const sourceName = listSource === "anilist" ? "AniList" : "MyAnimeList";
      setListLoading(true);
      setListError("");
      setListProgressCounts(null);
      setListProgress(`Fetching list from ${sourceName}...`);
      try {
        const pool = (await loadPool(listSource, username, {
          force,
          onProgress: (done: number, total: number) => {
            setListProgressCounts({ done, total });
            setListProgress("Matching openings...");
          },
        })) as Opening[];
        setListPool(pool);
        setListGenres(countGenres(pool) as GenreCount[]);
        if (!pool.length) {
          setListError("No openings found for this list.");
          trackEvent("mylist-error", { source: listSource });
        } else {
          trackEvent("mylist-load", { source: listSource });
        }
        return true;
      } catch (err) {
        setListPool([]);
        setListGenres([]);
        setListError(
          err instanceof Error && err.message
            ? err.message
            : "Failed to load anime list."
        );
        trackEvent("mylist-error", { source: listSource });
        return false;
      } finally {
        setListLoading(false);
        setListProgress("");
        setListProgressCounts(null);
      }
    },
    [listUsername, listLoading, listSource]
  );

  return {
    listSource,
    listUsername,
    setListUsername,
    listPool,
    listGenres,
    listLoading,
    listProgress,
    listProgressCounts,
    listError,
    changeListSource,
    loadMyList,
  };
}
