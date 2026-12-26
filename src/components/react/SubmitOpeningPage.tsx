import { useCallback, useMemo, useRef, useState } from "react";
import type { CommunityDifficulty } from "../../types/opening";
import { searchAnimeThemes } from "../../lib/animethemes.js";
import { DIFFICULTY_BADGES, getDifficultyForRank } from "../../scripts/pool-utils.js";
import PlyrMedia from "./game/PlyrMedia";

interface AnimeSearchOp {
  themeId: number;
  opSlug: string;
  sequence: number;
  songTitle: string | null;
  songArtist: string | null;
  video: string;
  audio: string | null;
}

interface AnimeSearchResult {
  id: number;
  slug: string;
  name: string;
  name_english: string | null;
  year: number | null;
  mal_id: number | null;
  cover: string | null;
  openings: AnimeSearchOp[];
}

const INITIAL_VISIBLE = 6;
const MAX_VISIBLE = 20;

const STATUS_ALERT: Record<string, string> = {
  queued: "alert-success",
  boosted: "alert-success",
  already_voted: "alert-info",
  already_featured: "alert-warning",
  removed: "alert-warning",
  rate_limited: "alert-warning",
};

const Badge = ({ d, size = "badge-sm" }: { d: CommunityDifficulty; size?: string }) => {
  const m = DIFFICULTY_BADGES[d] ?? DIFFICULTY_BADGES.niche;
  return <span className={`badge ${size} ${m.cls}`}>{m.label}</span>;
};

export default function SubmitOpeningPage({ malIdRanks = [] }: { malIdRanks: [number, number | null][] }) {
  const rankMap = useMemo(() => new Map<number, number | null>(malIdRanks), [malIdRanks]);
  const previewDiff = (malId: number | null) =>
    getDifficultyForRank(malId != null && rankMap.has(malId) ? rankMap.get(malId) : null) as CommunityDifficulty;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AnimeSearchResult[]>([]);
  const [showAllResults, setShowAllResults] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [anime, setAnime] = useState<AnimeSearchResult | null>(null);
  const [op, setOp] = useState<AnimeSearchOp | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ cls: string; message: string; showBackLink?: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<number | null>(null);

  const rootRefCallback = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      abortRef.current?.abort();
    };
  }, []);

  const runSearch = (rawQuery: string, { immediate = false } = {}) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    abortRef.current?.abort();
    setShowAllResults(false);

    const trimmed = rawQuery.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError("");
      setSearchLoading(false);
      return;
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const execute = async () => {
      debounceRef.current = null;
      setSearchLoading(true);
      setSearchError("");
      try {
        const list = (await searchAnimeThemes(trimmed, {
          limit: 25,
          signal: ctrl.signal,
        })) as AnimeSearchResult[];
        if (!ctrl.signal.aborted) setResults(list.slice(0, MAX_VISIBLE));
      } catch (err) {
        if (ctrl.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
        setSearchError(err instanceof Error ? err.message : "Failed to search AnimeThemes.");
        setResults([]);
      } finally {
        if (!ctrl.signal.aborted) setSearchLoading(false);
      }
    };

    if (immediate) {
      void execute();
    } else {
      debounceRef.current = window.setTimeout(execute, 300);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!anime || !op || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/.netlify/functions/community-submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          animeSlug: anime.slug,
          themeId: op.themeId,
          displayName: displayName.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!json) throw new Error("Unexpected response from server.");
      setFeedback({
        cls: STATUS_ALERT[json.status] ?? (res.ok ? "alert-success" : "alert-error"),
        message: json.message || json.error || (res.ok ? "Submitted!" : "Failed to submit opening."),
        showBackLink: json.status === "queued" || json.status === "boosted",
      });
    } catch (err) {
      setFeedback({
        cls: "alert-error",
        message: err instanceof Error ? err.message : "Failed to submit opening.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const visibleResults = showAllResults ? results : results.slice(0, INITIAL_VISIBLE);

  return (
    <div ref={rootRefCallback} className="flex flex-col gap-4">
      <section className="card concentric-card bg-base-100 border border-base-content/15 shadow-md">
        <div className="card-body gap-4 p-4 sm:p-5">
        <label className="input input-bordered w-full">
          <i className="ph ph-magnifying-glass" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search Anime"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              runSearch(next);
            }}
            placeholder="Search anime (e.g. One Piece, Vinland Saga, Mob Psycho)..."
            className="grow"
          />
          {searchLoading && (
            <span className="loading loading-spinner loading-sm opacity-70" />
          )}
        </label>

        {searchError && (
          <div className="alert alert-error alert-soft concentric-inner flex items-center justify-between gap-3">
            <span className="text-sm">{searchError}</span>
            <button type="button" className="btn btn-sm btn-error" onClick={() => runSearch(query, { immediate: true })}>
              Retry
            </button>
          </div>
        )}

        {!searchLoading && !searchError && query.trim().length >= 2 && results.length === 0 && (
          <p className="text-sm opacity-60">No anime with playable openings found for &ldquo;{query.trim()}&rdquo;.</p>
        )}

        {visibleResults.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleResults.map((item) => (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => {
                    setAnime(item);
                    setOp(null);
                    setFeedback(null);
                  }}
                  className={`card card-side concentric-inner overflow-hidden bg-base-200 text-left border cursor-pointer ${
                    anime?.slug === item.slug
                      ? "border-primary ring-1 ring-primary"
                      : "border-transparent hover:border-base-content/25"
                  }`}
                >
                  {item.cover && (
                    <figure className="w-16 shrink-0 bg-base-300">
                      <img src={item.cover} alt={item.name} className="w-16 h-full object-cover" loading="lazy" />
                    </figure>
                  )}
                  <div className="card-body p-3 min-w-0 gap-1">
                    <h2 className="font-semibold text-sm line-clamp-1">{item.name}</h2>
                    {item.name_english && item.name_english !== item.name && (
                      <p className="text-xs opacity-60 line-clamp-1">{item.name_english}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
                      <Badge d={previewDiff(item.mal_id)} size="badge-xs" />
                      {item.year && <span className="badge badge-ghost badge-xs tabular-nums">{item.year}</span>}
                      <span className="text-xs opacity-60">
                        {item.openings.length} {item.openings.length === 1 ? "OP" : "OPs"}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>

            {!showAllResults && results.length > INITIAL_VISIBLE && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  className="link link-hover text-xs opacity-70 hover:opacity-100 cursor-pointer"
                  onClick={() => setShowAllResults(true)}
                >
                  Show more
                </button>
              </div>
            )}
          </div>
        )}

        </div>
      </section>

      {anime && (
        <section className="card concentric-card bg-base-100 border border-base-content/15 shadow-md">
          <div className="card-body gap-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-lg">{anime.name}</h2>
                <p className="text-xs opacity-65">Select which opening to submit:</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge d={previewDiff(anime.mal_id)} />
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    setAnime(null);
                    setOp(null);
                    setFeedback(null);
                  }}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {anime.openings.map((item) => (
                <button
                  key={item.themeId}
                  type="button"
                  onClick={() => {
                    setOp(item);
                    setFeedback(null);
                  }}
                  className={`btn btn-sm concentric-inner h-auto py-2 justify-start text-left flex-col items-start gap-0.5 ${
                    op?.themeId === item.themeId ? "btn-primary" : "btn-outline"
                  }`}
                >
                  <span className="font-bold text-xs">{item.opSlug}</span>
                  <span className="text-xs opacity-80 truncate w-full">{item.songTitle || "Untitled opening"}</span>
                  {item.songArtist && <span className="text-[11px] opacity-60 truncate w-full">{item.songArtist}</span>}
                </button>
              ))}
            </div>

            {op && (
              <>
                <hr className="border-base-content/10" />
                <form
                  onSubmit={handleSubmit}
                  className="flex flex-col gap-4"
                >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="badge badge-outline badge-sm mr-2">{op.opSlug}</span>
                    <span className="font-semibold text-sm">{op.songTitle || "Untitled opening"}</span>
                    {op.songArtist && <p className="text-xs opacity-65 mt-0.5">{op.songArtist}</p>}
                  </div>
                  <Badge d={previewDiff(anime.mal_id)} />
                </div>

                {op.video ? (
                  <div className="aspect-video w-full overflow-hidden concentric-inner border border-base-content/15 bg-base-200">
                    <PlyrMedia
                      key={op.themeId}
                      type="video"
                      initialSrc={op.video}
                      initialClip={false}
                      preload="metadata"
                      wrapperClassName="w-full h-full"
                    />
                  </div>
                ) : op.audio ? (
                  <div className="w-full overflow-hidden concentric-inner border border-base-content/15 bg-base-200">
                    <PlyrMedia
                      key={op.themeId}
                      type="audio"
                      initialSrc={op.audio}
                      initialClip={false}
                      preload="metadata"
                      wrapperClassName="w-full"
                    />
                  </div>
                ) : null}

                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <input
                    type="text"
                    maxLength={32}
                    aria-label="Display Name (optional)"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name (optional)"
                    className="input input-bordered flex-1"
                  />
                  <button type="submit" className="btn btn-primary sm:px-8" disabled={submitting}>
                    {submitting ? <span className="loading loading-spinner loading-sm" /> : "Submit to Queue"}
                  </button>
                </div>

                {feedback && (
                  <div className={`alert ${feedback.cls} alert-soft concentric-inner text-sm flex flex-wrap items-center justify-between gap-2`}>
                    <span>{feedback.message}</span>
                    {feedback.showBackLink && (
                      <a href="/?mode=community" className="link text-xs font-semibold shrink-0">
                        Back to Community
                      </a>
                    )}
                  </div>
                )}
                </form>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
