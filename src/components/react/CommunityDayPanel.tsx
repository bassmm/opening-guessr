import { useCallback, useId, useState, useSyncExternalStore } from "react";
import type {
  CommunityDailyRecord,
  CommunityDifficulty,
  CommunityOpening,
  CommunityScoreBucket,
} from "../../types/opening";
import { DIFFICULTY_BADGES, getCommunityMaxGuesses, getCommunityScoreBuckets } from "../../scripts/pool-utils.js";
import { buildCommunityShareText } from "../../scripts/community-daily-storage.js";
import { readCache, writeEntry } from "../../scripts/cover-cache.js";
import { fetchCover } from "../../scripts/cover-fetch.js";

interface Point { x: number; y: number; score: number; count: number; }

const CHART_W = 480, CHART_H = 128, PAD_X = 20, PAD_TOP = 22, PLOT_W = CHART_W - PAD_X * 2, PLOT_H = CHART_H - PAD_TOP - 24, BASE_Y = PAD_TOP + PLOT_H;
const LOCKED_BUCKETS: CommunityScoreBucket[] = [{ score: 0, count: 2 }, { score: 200, count: 4 }, { score: 400, count: 8 }, { score: 600, count: 12 }, { score: 800, count: 9 }, { score: 1000, count: 5 }];
const X_TICKS = [0, 250, 500, 750, 1000];

// Fritsch-Carlson monotone cubic spline so the curve never dips below BASE_Y.
function buildMonotonePath(pts: Point[]): string {
  const n = pts.length;
  if (n < 2) return n ? `M ${pts[0].x} ${pts[0].y}` : "";
  const dx = pts.slice(0, -1).map((p, i) => pts[i + 1].x - p.x);
  const slope = dx.map((h, i) => (h === 0 ? 0 : (pts[i + 1].y - pts[i].y) / h));
  const m = pts.map((_, i) => (i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) m[i] = m[i + 1] = 0;
    else {
      const a = m[i] / slope[i], b = m[i + 1] / slope[i], s = a * a + b * b;
      if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * slope[i]; m[i + 1] = t * b * slope[i]; }
    }
  }
  const clampY = (y: number) => Math.min(BASE_Y, Math.max(PAD_TOP - 4, y)).toFixed(2);
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    d += ` C ${(pts[i].x + h / 3).toFixed(2)} ${clampY(pts[i].y + (m[i] * h) / 3)}, ${(pts[i + 1].x - h / 3).toFixed(2)} ${clampY(pts[i + 1].y - (m[i + 1] * h) / 3)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function ScoreDistributionChart({ entry, userScore, locked }: { entry: CommunityOpening; userScore: number | null; locked: boolean }) {
  const gradId = useId();
  const keys = getCommunityScoreBuckets(entry.difficulty) as number[];
  const buckets = locked
    ? LOCKED_BUCKETS
    : entry.stats?.totalPlays
      ? entry.stats.buckets.length ? entry.stats.buckets : keys.map((score) => ({ score, count: 0 }))
      : keys.map((score) => ({ score, count: score === (userScore ?? 0) ? 1 : 0 }));
  const averageScore = locked ? null : entry.stats?.totalPlays ? entry.stats.averageScore : (userScore ?? 0);
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  const points: Point[] = buckets.map((b) => ({ x: PAD_X + (Math.min(1000, Math.max(0, b.score)) / 1000) * PLOT_W, y: BASE_Y - (b.count / maxCount) * PLOT_H, score: b.score, count: b.count }));
  const linePath = buildMonotonePath(points);
  const areaPath = points.length > 1 ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${BASE_Y.toFixed(2)} L ${points[0].x.toFixed(2)} ${BASE_Y.toFixed(2)} Z` : "";
  const userPoint = !locked && userScore !== null ? points.reduce((best, p) => (Math.abs(p.score - userScore) < Math.abs(best.score - userScore) ? p : best)) : null;
  const userLabelAnchor = userPoint && userPoint.x < PAD_X + 36 ? "start" : userPoint && userPoint.x > CHART_W - PAD_X - 36 ? "end" : "middle";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm">
          {locked ? <span className="font-bold text-lg opacity-50">—</span> : <span className="font-bold text-lg text-primary tabular-nums">{userScore ?? 0}</span>}
        </div>
        <div className="text-xs opacity-70 tabular-nums">
          {locked ? <span>Community avg: —</span> : <><span>Community avg: </span><span className="font-semibold text-base-content">{averageScore ?? "—"}</span></>}
        </div>
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={`w-full h-32 block ${locked ? "blur-[3px] opacity-35 select-none pointer-events-none" : ""}`} role="img" aria-label={locked ? "Locked score distribution chart" : "Community score distribution line graph"}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <line x1={PAD_X} y1={BASE_Y} x2={CHART_W - PAD_X} y2={BASE_Y} stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && <path d={linePath} fill="none" stroke="var(--color-primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
          {!locked && points.map((p) => <circle key={p.score} cx={p.x} cy={p.y} r={userPoint && p.score === userPoint.score ? 0 : 2.5} fill="var(--color-primary)" fillOpacity="0.65" />)}
          {userPoint && (
            <g>
              <line x1={userPoint.x} y1={userPoint.y} x2={userPoint.x} y2={BASE_Y} stroke="var(--color-primary)" strokeWidth="1.5" strokeDasharray="3 3" strokeOpacity="0.8" />
              <circle cx={userPoint.x} cy={userPoint.y} r="7" fill="var(--color-primary)" fillOpacity="0.25" />
              <circle cx={userPoint.x} cy={userPoint.y} r="4" fill="var(--color-primary)" stroke="var(--color-base-100)" strokeWidth="1.5" />
              <text x={userPoint.x} y={Math.max(12, userPoint.y - 10)} textAnchor={userLabelAnchor} fill="var(--color-primary)" fontSize="11" fontWeight="700">You</text>
            </g>
          )}
          {X_TICKS.map((tick) => (
            <text key={tick} x={PAD_X + (tick / 1000) * PLOT_W} y={CHART_H - 7} textAnchor={tick === 0 ? "start" : tick === 1000 ? "end" : "middle"} fill="currentColor" fillOpacity="0.55" fontSize="10">{tick}</text>
          ))}
        </svg>
        {locked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center px-4">
            <i className="ph ph-lock text-2xl opacity-80" aria-hidden="true" />
            <span className="text-xs sm:text-sm font-medium opacity-80">Guess this opening to unlock score stats</span>
          </div>
        )}
      </div>
    </div>
  );
}

const isSmallCoverUrl = (url: string | null | undefined) => typeof url === "string" && /\/small-cover\//i.test(url);
const DifficultyBadge = ({ difficulty }: { difficulty: CommunityDifficulty }) => {
  const m = DIFFICULTY_BADGES[difficulty] ?? DIFFICULTY_BADGES.niche;
  return <span className={`badge badge-sm ${m.cls}`}>{m.label}</span>;
};

const coverMemoryCache = new Map<number, string>();
const coverListeners = new Set<() => void>();
const coverRequested = new Set<number>();

function readUpgradedCover(malId: number | null): string | null {
  if (malId == null || typeof window === "undefined") return null;
  const cached = coverMemoryCache.get(malId) ?? readCache()[malId] ?? null;
  if (cached) coverMemoryCache.set(malId, cached);
  return cached;
}

function subscribeUpgradedCover(malId: number | null, listener: () => void): () => void {
  if (malId == null || typeof window === "undefined") return () => {};
  coverListeners.add(listener);
  if (!readUpgradedCover(malId) && !coverRequested.has(malId)) {
    coverRequested.add(malId);
    fetchCover(malId)
      .then((url) => {
        if (!url) return;
        writeEntry(malId, url);
        coverMemoryCache.set(malId, url);
        for (const l of coverListeners) l();
      })
      .catch(() => { coverRequested.delete(malId); });
  }
  return () => { coverListeners.delete(listener); };
}

interface CommunityDayPanelProps {
  date: string;
  entries: CommunityOpening[];
  isFallback?: boolean;
  completionRecord: CommunityDailyRecord | null;
  editionNumber?: number;
  shortDate?: string;
  onPlay?: () => void;
  playLoading?: boolean;
  submitHref?: string;
  emptyMessage?: string;
}

export default function CommunityDayPanel({
  date,
  entries,
  isFallback = false,
  completionRecord,
  editionNumber,
  shortDate,
  onPlay,
  playLoading = false,
  submitHref,
  emptyMessage = "No community opening featured for this date yet.",
}: CommunityDayPanelProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  const safeIdx = selectedIdx < entries.length ? selectedIdx : 0;
  const entry = entries[safeIdx] ?? null;
  const isCompleted = Boolean(completionRecord);
  const upgradeMalId = isCompleted && entry && entry.mal_id != null && (!entry.cover || isSmallCoverUrl(entry.cover)) ? entry.mal_id : null;

  const subscribeCover = useCallback((listener: () => void) => subscribeUpgradedCover(upgradeMalId, listener), [upgradeMalId]);
  const getCoverSnapshot = useCallback(() => readUpgradedCover(upgradeMalId), [upgradeMalId]);
  const upgradedCover = useSyncExternalStore(subscribeCover, getCoverSnapshot, () => null);
  const coverSrc = upgradedCover || entry?.cover || null;

  if (!entry) {
    return (
      <div className="card concentric-card bg-base-100 border border-base-content/15 shadow-sm text-left w-full">
        <div className="card-body items-center text-center gap-4 p-4 sm:p-5 pt-8 sm:pt-10">
          <span className="text-sm opacity-75">{emptyMessage}</span>
          {submitHref && <a href={submitHref} className="btn btn-outline btn-primary btn-block">Submit your favorite opening</a>}
        </div>
      </div>
    );
  }

  const maxGuesses = getCommunityMaxGuesses(entry.difficulty);
  const roundResult = completionRecord?.results[safeIdx];
  const userScore = roundResult ? roundResult.points : completionRecord?.score ?? null;
  const roundWon = roundResult ? roundResult.correct : completionRecord?.won ?? false;
  const roundGuessesUsed = roundResult?.guessesUsed ?? completionRecord?.guessesUsed;
  const roundMaxGuesses = roundResult?.maxGuesses ?? completionRecord?.maxGuesses ?? maxGuesses;
  const metaLabel = editionNumber != null ? `#${editionNumber} · ${shortDate || date}` : date;
  const entryHref = entry.mal_id != null ? `https://myanimelist.net/anime/${entry.mal_id}` : `https://animethemes.moe/anime/${entry.slug}`;

  const handleShare = async () => {
    if (!completionRecord) return;
    try {
      await navigator.clipboard.writeText(buildCommunityShareText({ date, score: completionRecord.score, maxScore: completionRecord.maxScore, results: completionRecord.results, isFallback }));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="card concentric-card bg-base-100 border border-base-content/15 shadow-md w-full text-left">
      <div className="card-body gap-4 p-4 sm:p-5">
        {entries.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Daily community openings">
            {entries.map((item, idx) => (
              <button key={item.id} type="button" role="tab" aria-selected={idx === safeIdx} onClick={() => setSelectedIdx(idx)} className={`btn btn-xs ${idx === safeIdx ? "btn-primary" : "btn-outline"}`}>
                Pick {idx + 1}
              </button>
            ))}
          </div>
        )}

        {!isCompleted ? (
          <>
            <div className="flex gap-4 sm:gap-5 items-center">
              <div className="w-24 sm:w-28 aspect-2/3 shrink-0 concentric-inner bg-base-300 border border-base-content/10 flex items-center justify-center" aria-hidden="true">
                <div className="w-12 h-12 rounded-full bg-base-content/15 flex items-center justify-center text-2xl font-bold opacity-60">?</div>
              </div>
              <div className="flex flex-col gap-2 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {metaLabel && <span className="text-xs opacity-60 tabular-nums">{metaLabel}</span>}
                  {isFallback && <span className="badge badge-outline badge-xs">Encore</span>}
                </div>
                <div className="text-xl sm:text-2xl font-bold opacity-80">???</div>
                <div className="flex flex-wrap items-center gap-2">
                  <DifficultyBadge difficulty={entry.difficulty} />
                  <span className="text-xs opacity-65">{maxGuesses} guesses</span>
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-block btn-lg" onClick={onPlay} disabled={playLoading}>
              {playLoading ? <span className="loading loading-spinner" /> : "Guess this opening"}
            </button>
          </>
        ) : (
          <div className="flex gap-4 sm:gap-5 items-start">
            {coverSrc ? (
              <img src={coverSrc} alt={entry.name} className="w-24 sm:w-28 aspect-2/3 shrink-0 concentric-inner shadow-md object-cover bg-base-300" />
            ) : (
              <div className="w-24 sm:w-28 aspect-2/3 shrink-0 concentric-inner bg-base-300 border border-base-content/10 flex items-center justify-center">
                <i className="ph ph-film-strip text-2xl opacity-40" aria-hidden="true" />
              </div>
            )}
            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-sm sm:text-base font-bold ${roundWon ? "text-success" : "text-error"}`}>
                  {roundWon ? (Number.isFinite(roundGuessesUsed) ? `Solved in ${roundGuessesUsed}/${roundMaxGuesses}` : "Solved!") : "Missed"}
                </span>
                <div className="flex items-center gap-2">
                  {metaLabel && <span className="text-xs opacity-60 tabular-nums">{metaLabel}</span>}
                  {isFallback && <span className="badge badge-outline badge-xs">Encore</span>}
                  <button type="button" className="btn btn-outline btn-xs gap-1" onClick={handleShare}>
                    <i className={copied ? "ph ph-check text-xs" : "ph ph-share-network text-xs"} aria-hidden="true" />
                    {copied ? "Copied!" : "Share"}
                  </button>
                </div>
              </div>
              <a href={entryHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-lg sm:text-xl font-bold hover:underline leading-tight">
                <span className="line-clamp-2">{entry.name}</span>
                <i className="ph ph-arrow-square-out text-base opacity-60 shrink-0" aria-hidden="true" />
              </a>
              {entry.name_english && entry.name_english !== entry.name && <span className="text-sm opacity-60 line-clamp-1">{entry.name_english}</span>}
              {entry.song?.title && (
                <span className="text-xs opacity-55 line-clamp-1 mt-0.5">
                  ♪ {entry.song.title}{entry.song.artist ? ` — ${entry.song.artist}` : ""}
                </span>
              )}
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span className="badge badge-outline badge-sm">{entry.op_slug}</span>
                <DifficultyBadge difficulty={entry.difficulty} />
                <span className="text-xs opacity-60">
                  By {entry.submitted_by || "Community"}{(entry.submission_count ?? 1) > 1 ? ` (+${(entry.submission_count ?? 1) - 1} more)` : ""}
                </span>
              </div>
            </div>
          </div>
        )}

        <hr className="border-base-content/10 my-1" />
        <ScoreDistributionChart entry={entry} userScore={userScore} locked={!isCompleted} />
        {submitHref && <a href={submitHref} className="btn btn-outline btn-primary btn-block mt-1">Submit your favorite opening</a>}
      </div>
    </div>
  );
}
