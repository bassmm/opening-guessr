import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Pagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
} from "@ui-sdk/react/pagination";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import type { DirectoryItem, GenreCount, Opening } from "../../types/opening";
import { countGenres, filterPool, matchTitles } from "../../scripts/pool-utils.js";
import { readCache, writeEntry } from "../../scripts/cover-cache.js";
import { fetchCover } from "../../scripts/cover-fetch.js";
import {
  getDirectoryStateServerSnapshot,
  getDirectoryStateSnapshot,
  subscribeDirectoryState,
  updateDirectoryState,
} from "../../scripts/directory-state.js";

type SortBy = "rank" | "score" | "year";

const PER_PAGE = 50;

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: "rank", label: "Most popular" },
  { value: "score", label: "Highest score" },
  { value: "year", label: "Newest" },
];

let catalogCache: DirectoryItem[] | null = null;
let catalogFetching = false;
const catalogListeners = new Set<() => void>();

function subscribeCatalog(listener: () => void) {
  catalogListeners.add(listener);
  if (!catalogCache && !catalogFetching && typeof window !== "undefined") {
    catalogFetching = true;
    fetch("/data/openings.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Failed to load"))))
      .then((data: Opening[]) => {
        catalogCache = data.map(
          ({
            mal_id,
            name,
            name_english,
            titles,
            rank,
            score,
            year,
            genres,
            cover,
            slug,
          }) => ({
            mal_id,
            name,
            name_english,
            titles,
            rank,
            score,
            year,
            genres,
            cover,
            slug,
          })
        );
        for (const l of catalogListeners) {
          l();
        }
      })
      .catch(() => {
        catalogFetching = false;
      });
  }
  return () => {
    catalogListeners.delete(listener);
  };
}

function getCatalogSnapshot(): DirectoryItem[] | null {
  return catalogCache;
}

function getCatalogServerSnapshot(): DirectoryItem[] | null {
  return null;
}

interface AnimeDirectoryProps {
  initialItems: DirectoryItem[];
  totalCount: number;
  initialGenres: GenreCount[];
}

export default function AnimeDirectory({
  initialItems,
  totalCount,
  initialGenres,
}: AnimeDirectoryProps) {
  const allItems = useSyncExternalStore(
    subscribeCatalog,
    getCatalogSnapshot,
    getCatalogServerSnapshot
  );
  const { query, sortBy, selectedGenres, page } = useSyncExternalStore(
    subscribeDirectoryState,
    getDirectoryStateSnapshot,
    getDirectoryStateServerSnapshot
  );
  const [genreQuery, setGenreQuery] = useState("");
  const [genreOpen, setGenreOpen] = useState(false);
  const [covers, setCovers] = useState<Record<number, string>>({});
  const [coversLoaded, setCoversLoaded] = useState<Record<number, boolean>>({});
  const coverFallbackTriedRef = useRef<Set<number>>(new Set());

  const catalog = allItems ?? initialItems;

  const genres = useMemo<GenreCount[]>(
    () => (allItems ? (countGenres(allItems) as GenreCount[]) : initialGenres),
    [allItems, initialGenres]
  );

  const filteredGenres = useMemo(() => {
    const q = genreQuery.trim().toLowerCase();
    if (!q) return genres;
    return genres.filter((g) => g.name.toLowerCase().includes(q));
  }, [genres, genreQuery]);

  const filtered = useMemo(() => {
    let list: DirectoryItem[] = catalog;
    const q = query.trim();
    if (q) {
      list = matchTitles(list, q) as DirectoryItem[];
    }
    if (selectedGenres.length > 0) {
      list = filterPool(list, { genres: selectedGenres }) as DirectoryItem[];
    }
    return [...list].sort((a, b) => {
      if (sortBy === "score") return (b.score || 0) - (a.score || 0);
      if (sortBy === "year") return (b.year || 0) - (a.year || 0);
      return (a.rank ?? 999999) - (b.rank ?? 999999);
    });
  }, [catalog, query, selectedGenres, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);

  const paged = useMemo(() => {
    const start = (safePage - 1) * PER_PAGE;
    return filtered.slice(start, start + PER_PAGE);
  }, [filtered, safePage]);

  const handleCoverFallback = useCallback((malId: number) => {
    if (coverFallbackTriedRef.current.has(malId)) return;
    coverFallbackTriedRef.current.add(malId);
    const cached = readCache()[malId];
    if (cached) {
      setCovers((prev) =>
        prev[malId] === cached ? prev : { ...prev, [malId]: cached }
      );
      return;
    }
    fetchCover(malId)
      .then((url: string | null) => {
        if (url) {
          writeEntry(malId, url);
          setCovers((prev) => ({ ...prev, [malId]: url }));
        }
      })
      .catch(() => {});
  }, []);

  const markCoverLoaded = useCallback((malId: number) => {
    setCoversLoaded((prev) => (prev[malId] ? prev : { ...prev, [malId]: true }));
  }, []);

  const toggleGenre = (name: string) => {
    updateDirectoryState((prev) => ({
      selectedGenres: prev.selectedGenres.includes(name)
        ? prev.selectedGenres.filter((g) => g !== name)
        : [...prev.selectedGenres, name],
      page: 1,
    }));
  };

  const clearGenres = () => {
    updateDirectoryState(() => ({ selectedGenres: [], page: 1 }));
  };

  const displayCount =
    allItems === null && !query.trim() && selectedGenres.length === 0
      ? totalCount
      : filtered.length;

  return (
    <div>
      <div className="flex flex-row flex-wrap gap-4 items-start">
        <fieldset className="fieldset flex-1 min-w-56">
          <legend className="text-lg mb-1">Search</legend>
          <label className="input input-bordered w-full">
            <i className="ph ph-magnifying-glass" aria-hidden="true"></i>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                updateDirectoryState(() => ({ query: e.target.value, page: 1 }));
              }}
              placeholder="Search by title..."
              className="w-full"
            />
          </label>
          <p className="label text-sm opacity-75">{displayCount} anime</p>
        </fieldset>

        <fieldset className="fieldset">
          <legend className="text-lg mb-1">Sort</legend>
          <Select
            value={sortBy}
            items={SORT_OPTIONS}
            onValueChange={(val) => {
              if (val === "rank" || val === "score" || val === "year") {
                updateDirectoryState(() => ({ sortBy: val, page: 1 }));
              }
            }}
            presentation="popover"
          >
            <SelectTrigger
              aria-label="Sort anime"
              className="select select-bordered select-md min-w-44 justify-between gap-2 text-left"
            >
              <SelectValue>
                {SORT_OPTIONS.find((o) => o.value === sortBy)?.label}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              side="bottom"
              align="start"
              sideOffset={6}
              className="bg-base-100 rounded-box shadow-xl border border-base-300 min-w-[var(--anchor-width)] p-1.5 z-50 outline-none flex flex-col gap-0.5"
            >
              {SORT_OPTIONS.map((opt) => (
                <SelectItem
                  key={opt.value}
                  value={opt.value}
                  label={opt.label}
                  className={({ selected, highlighted }) =>
                    `flex items-center justify-between gap-2 px-3 py-2 rounded-field text-sm cursor-pointer select-none outline-none transition-colors ${
                      selected
                        ? "bg-neutral text-neutral-content font-medium"
                        : highlighted
                          ? "bg-base-200 text-base-content"
                          : "text-base-content hover:bg-base-200"
                    }`
                  }
                >
                  <span>{opt.label}</span>
                  <SelectItemIndicator className="inline-flex items-center shrink-0">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className="size-4"
                      aria-hidden="true"
                    >
                      <path
                        fillRule="evenodd"
                        d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </SelectItemIndicator>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </fieldset>

        <fieldset className="fieldset">
          <legend className="text-lg mb-1">Genre</legend>
          <Popover
            open={genreOpen}
            onOpenChange={setGenreOpen}
            presentation="popover"
          >
            <PopoverTrigger className="select select-bordered select-md min-w-48 justify-between gap-2 items-center">
              <span>Filter by Genre(s)</span>
              {selectedGenres.length > 0 && (
                <span className="badge badge-primary badge-sm">
                  {selectedGenres.length}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              sideOffset={8}
              collisionPadding={16}
              className="bg-base-100 rounded-box shadow-xl border border-base-300 p-4 w-[min(calc(100vw-2rem),42rem)] max-h-96 overflow-y-auto z-40 outline-none"
            >
              <div className="flex items-center gap-2 mb-3">
                <input
                  type="search"
                  value={genreQuery}
                  onChange={(e) => setGenreQuery(e.target.value)}
                  placeholder="Search genres..."
                  aria-label="Search genres"
                  className="input input-bordered input-sm flex-1"
                />
                <PopoverClose
                  className="btn btn-ghost btn-sm btn-square"
                  aria-label="Close genre filter"
                >
                  <i className="ph ph-x" aria-hidden="true"/>
                </PopoverClose>
              </div>
              <ToggleGroup
                multiple
                value={selectedGenres}
                onValueChange={(next) => {
                  updateDirectoryState(() => ({ selectedGenres: next, page: 1 }));
                }}
                aria-label="Filter by genre"
                className="flex flex-wrap gap-2"
              >
                {filteredGenres.map((g) => (
                  <Toggle
                    key={g.name}
                    value={g.name}
                    className={({ pressed }) =>
                      `btn btn-sm ${pressed ? "btn-primary" : "btn-soft"}`
                    }
                  >
                    <span>{g.name}</span>
                    <span className="opacity-70 text-xs">({g.count})</span>
                  </Toggle>
                ))}
              </ToggleGroup>
            </PopoverContent>
          </Popover>
        </fieldset>
      </div>

      {selectedGenres.length > 0 && !genreOpen && (
        <div className="flex flex-wrap items-center gap-2 mt-4">
          {selectedGenres.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => toggleGenre(g)}
              aria-label={`Remove ${g} genre filter`}
              className="btn btn-xs btn-primary"
            >
              {g} ×
            </button>
          ))}
          <button
            type="button"
            onClick={clearGenres}
            aria-label="Clear all genre filters"
            className="btn btn-xs btn-square btn-ghost"
          >
            ×
          </button>
        </div>
      )}

      <ul className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4 sm:gap-10 mt-6">
        {paged.map((a) => {
          const src = covers[a.mal_id] ?? a.cover ?? undefined;
          const loaded = Boolean(coversLoaded[a.mal_id]);
          return (
            <li key={a.mal_id} className="min-w-0">
              <a href={`/anime/${a.slug}/`} className="card">
                <figure className="relative aspect-2/3 overflow-hidden bg-base-300 rounded-box">
                  <img
                    ref={(el) => {
                      if (!el) return;
                      if (!src) {
                        handleCoverFallback(a.mal_id);
                      } else if (el.complete && el.naturalWidth > 0 && !loaded) {
                        markCoverLoaded(a.mal_id);
                      }
                    }}
                    src={src}
                    alt={a.name_english || a.name}
                    onLoad={() => markCoverLoaded(a.mal_id)}
                    onError={() => handleCoverFallback(a.mal_id)}
                    className={`absolute inset-0 h-full w-full object-cover transition-opacity ${
                      loaded ? "opacity-100" : "opacity-0"
                    }`}
                    loading="lazy"
                  />
                  {!loaded && (
                    <div className="absolute inset-0">
                      <div className="skeleton h-full w-full"></div>
                    </div>
                  )}
                </figure>
                <div className="card-body py-3 px-0.5 gap-1">
                  <h2 className="card-title text-sm font-semibold leading-tight line-clamp-2">
                    {a.name_english || a.name}
                  </h2>
                  <div className="flex flex-wrap gap-1.5 text-xs opacity-75">
                    {a.score != null && <span>{a.score}</span>}
                    {a.rank != null && <span>#{a.rank}</span>}
                    {a.year != null && <span>{a.year}</span>}
                  </div>
                </div>
              </a>
            </li>
          );
        })}
      </ul>

      {totalPages > 1 && (
        <Pagination
          aria-label="Pagination"
          page={safePage}
          pageCount={totalPages}
          siblings={1}
          boundaries={1}
          onPageChange={(next) => updateDirectoryState(() => ({ page: next }))}
          className="flex justify-center mt-8"
        >
          <PaginationList className="flex flex-wrap items-center justify-center gap-1">
            {({ items }) => (
              <>
                <PaginationItem>
                  <PaginationPrevious className="btn btn-outline btn-sm data-[disabled]:opacity-40 data-[disabled]:cursor-not-allowed">
                    Previous
                  </PaginationPrevious>
                </PaginationItem>
                {items.map((item) => (
                  <PaginationItem key={item}>
                    {typeof item === "number" ? (
                      <PaginationLink
                        page={item}
                        className={({ current }) =>
                          `btn btn-sm min-w-9 ${current ? "btn-primary" : "btn-outline"}`
                        }
                      />
                    ) : (
                      <PaginationEllipsis className="inline-flex items-center justify-center px-1.5 text-sm opacity-60 select-none" />
                    )}
                  </PaginationItem>
                ))}
                <PaginationItem>
                  <PaginationNext className="btn btn-outline btn-sm data-[disabled]:opacity-40 data-[disabled]:cursor-not-allowed">
                    Next
                  </PaginationNext>
                </PaginationItem>
              </>
            )}
          </PaginationList>
        </Pagination>
      )}
    </div>
  );
}
