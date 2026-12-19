import type { RoundResult } from "../../../types/opening";

interface ResultScreenProps {
  score: number;
  totalRounds: number;
  pointsAudio: number;
  results: RoundResult[];
  highScore: number;
  onPlayAgain: () => void;
  onBackToMenu: () => void;
}

export default function ResultScreen({
  score,
  totalRounds,
  pointsAudio,
  results,
  highScore,
  onPlayAgain,
  onBackToMenu,
}: ResultScreenProps) {
  const correctCount = results.filter((r) => r.correct).length;
  const accuracy = ((correctCount / totalRounds) * 100).toFixed(0);

  return (
    <div className="hero min-h-screen bg-base-200 pt-20 sm:pt-24">
      <div className="hero-content text-center">
        <div className="max-w-md w-full">
          <h1 className="text-4xl font-bold">Game Over!</h1>

          <div className="stats stats-vertical shadow mt-8 w-full">
            <div className="stat">
              <div className="stat-title">Score</div>
              <div className="stat-value text-primary">
                {score} / {totalRounds * pointsAudio}
              </div>
            </div>

            <div className="stat">
              <div className="stat-title">Correct</div>
              <div className="stat-value">
                {correctCount} / {totalRounds}
              </div>
              <div className="stat-desc">{accuracy}% accuracy</div>
            </div>

            <div className="stat">
              <div className="stat-title">High Score</div>
              <div className="stat-value text-secondary">{highScore}</div>
              {score >= highScore && score > 0 && (
                <div className="stat-desc">New record!</div>
              )}
            </div>
          </div>

          <div className="flex gap-2 mt-8 justify-center">
            <button
              type="button"
              className="btn btn-primary"
              data-umami-event="play-again"
              onClick={onPlayAgain}
            >
              Play Again
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={onBackToMenu}
            >
              Menu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
