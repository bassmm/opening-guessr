import type { Opening, RoundResult } from "../../../types/opening";
import { DIFFICULTY_BADGES } from "../../../scripts/pool-utils.js";

interface AnswerCardProps {
  answered: boolean;
  isCorrect: boolean | null;
  coverLoading: boolean;
  coverUrl: string | null;
  current: Opening | null;
  animeLink: string;
  results: RoundResult[];
  round: number;
  totalRounds: number;
  continueLabel?: string;
  onNextRound: () => void;
}

export default function AnswerCard({
  answered,
  isCorrect,
  coverLoading,
  coverUrl,
  current,
  animeLink,
  results,
  round,
  totalRounds,
  continueLabel,
  onNextRound,
}: AnswerCardProps) {
  if (!answered) return null;

  const correctTitle = current?.name ?? "";
  const latestPoints = results.length ? results[results.length - 1].points : 0;
  const emptyDots = Math.max(0, totalRounds - results.length);

  return (
    <div className="card bg-base-100 shadow-xl w-full">
      <div className="card-body items-center text-center gap-4 px-4 sm:px-6">
        <div
          className={`text-3xl sm:text-4xl font-bold ${
            isCorrect ? "text-success" : "text-error"
          }`}
        >
          <span>{isCorrect ? "Correct!" : "Wrong!"}</span>
        </div>

        <div className="flex gap-4 sm:gap-6 items-start w-full max-w-lg">
          {coverLoading && (
            <div className="skeleton w-24 sm:w-36 shrink-0 rounded-box aspect-2/3" />
          )}
          {coverUrl && (
            <img
              src={coverUrl}
              alt={correctTitle}
              className="w-24 sm:w-36 aspect-2/3 shrink-0 rounded-box shadow-md"
            />
          )}

          <div className="flex flex-col gap-2 min-w-0 text-left">
            <div>
              <p className="text-sm uppercase opacity-80">The answer is:</p>
              <div className="flex flex-col items-baseline gap-x-2">
                <a
                  href={animeLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-lg sm:text-2xl font-bold hover:underline"
                >
                  <span>{correctTitle}</span>
                  <i
                    className="ph ph-arrow-square-out text-base sm:text-lg opacity-60"
                    aria-hidden="true"
                  ></i>
                </a>
                {current?.name_english && (
                  <span className="text-md sm:text-xl opacity-60">
                    {current.name_english}
                  </span>
                )}
              </div>

              {current?.song?.title && (
                <p className="text-xs sm:text-sm opacity-50 mt-2 mb-3">
                  <span>{`♪ ${current.song.title}`}</span>
                  {current.song.artist && (
                    <span>{` — ${current.song.artist} ♪`}</span>
                  )}
                </p>
              )}

              {(current?.op_slug || current?.difficulty) && (
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  {current.op_slug && (
                    <span className="badge badge-outline badge-sm">
                      {current.op_slug}
                    </span>
                  )}
                  {current.difficulty && (
                    <span className={`badge badge-sm ${DIFFICULTY_BADGES[current.difficulty].cls}`}>
                      {DIFFICULTY_BADGES[current.difficulty].label}
                    </span>
                  )}
                  <span className="text-xs opacity-60">
                    Submitted by {current.submitted_by || "Community"}
                    {(current.submission_count ?? 1) > 1
                      ? ` (+${(current.submission_count ?? 1) - 1} more)`
                      : ""}
                  </span>
                </div>
              )}
            </div>

            <p className="text-base opacity-70">{`+${latestPoints} points`}</p>

            <div className="flex items-center gap-2 mt-1">
              {results.map((r, i) => (
                <div
                  key={i}
                  className={`w-4 h-4 rounded-full bg-current ${
                    r.correct ? "text-success" : "text-error"
                  }`}
                />
              ))}
              {Array.from({ length: emptyDots }).map((_, i) => (
                <div
                  key={`empty-${i}`}
                  className="w-4 h-4 rounded-full border-2 border-base-content/40"
                />
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block btn-lg"
          onClick={onNextRound}
        >
          <span>{continueLabel ?? (round >= totalRounds ? "See Results" : "Next Round")}</span>
        </button>
      </div>
    </div>
  );
}
