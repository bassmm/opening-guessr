import { useCallback, useMemo, useRef, useState } from "react";
import type {
  CompactOpeningMeta,
  DifficultyLevel,
  GameScreen,
  ListMode,
  ListSource,
  Opening,
  PlayMode,
  RoundResult,
} from "../../../types/opening";
import { filterPool, shuffle, titlesEqual } from "../../../scripts/pool-utils.js";
import { readCache, writeEntry } from "../../../scripts/cover-cache.js";
import { fetchCover } from "../../../scripts/cover-fetch.js";
import { preloadPlyr } from "../../../scripts/plyr.js";
import {
  buildGameCompleteData,
  buildGameStartData,
  trackEvent,
} from "../../../scripts/analytics.js";
import { useDataset } from "../../../hooks/useDataset";
import { useMyList } from "../../../hooks/useMyList";
import { useMediaController } from "../../../hooks/useMediaController";
import { setGameHud } from "../../../scripts/game-hud-store";
import MenuScreen from "./MenuScreen";
import MediaPlayer from "./MediaPlayer";
import ModeToggle from "./ModeToggle";
import SearchCombobox from "./SearchCombobox";
import AnswerCard from "./AnswerCard";
import ResultScreen from "./ResultScreen";

const POINTS_AUDIO = 1000;
const POINTS_VIDEO = 500;
const TOTAL_ROUNDS = 5;

const DIFFICULTY_BOUNDS: Record<
  DifficultyLevel,
  { rankMin: number | null; rankMax: number | null }
> = {
  easy: { rankMin: 1, rankMax: 250 },
  medium: { rankMin: 251, rankMax: 1250 },
  hard: { rankMin: 1251, rankMax: null },
};

function readHighScore(): number {
  if (typeof window === "undefined") return 0;
  try {
    const saved = parseInt(
      localStorage.getItem("openingGuessr_highScore") || "0",
      10
    );
    return Number.isFinite(saved) && saved > 0 ? saved : 0;
  } catch {
    return 0;
  }
}

interface GameAppProps {
  initialGenreNames?: string[];
  initialCompactMeta?: CompactOpeningMeta[];
}

export default function GameApp({
  initialGenreNames = [],
  initialCompactMeta = [],
}: GameAppProps) {
  const [screen, setScreen] = useState<GameScreen>("menu");
  const [listMode, setListModeState] = useState<ListMode>("difficulty");
  const [difficulty, setDifficulty] = useState(50);
  const [difficultyLevel, setDifficultyLevel] = useState<DifficultyLevel>("easy");
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);

  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [mode, setMode] = useState<PlayMode>("audio");
  const [videoUnlocked, setVideoUnlocked] = useState(false);
  const [pool, setPool] = useState<Opening[]>([]);
  const [rounds, setRounds] = useState<Opening[]>([]);
  const [current, setCurrent] = useState<Opening | null>(null);
  const [guess, setGuess] = useState("");
  const [answered, setAnswered] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [results, setResults] = useState<RoundResult[]>([]);
  const [highScore, setHighScore] = useState<number>(readHighScore);
  const [loading, setLoading] = useState(false);
  const [invalidGuess, setInvalidGuess] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverLoading, setCoverLoading] = useState(false);
  const [fullOpening, setFullOpening] = useState(false);

  const roundEpochRef = useRef(0);

  const {
    dataset,
    genres,
    dataError,
    setDataError,
    appReady,
    ensureFullDataset,
    animeLink,
  } = useDataset(initialGenreNames, initialCompactMeta);

  const {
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
  } = useMyList();

  const media = useMediaController({
    screen,
    mode,
    fullOpening,
    current,
  });

  const rankBounds = useMemo(() => {
    if (listMode === "mylist") return { rankMin: null, rankMax: null };
    if (listMode === "difficulty") return DIFFICULTY_BOUNDS[difficultyLevel];
    return { rankMin: null, rankMax: difficulty };
  }, [listMode, difficultyLevel, difficulty]);

  const filteredPoolCount = useMemo(() => {
    const source = listMode === "mylist" ? listPool : dataset;
    if (!source || !source.length) return 0;
    return filterPool(source, {
      rankMin: rankBounds.rankMin,
      rankMax: rankBounds.rankMax,
      genres: selectedGenres,
    }).length;
  }, [listMode, listPool, dataset, rankBounds, selectedGenres]);

  const activeGenres = listMode === "mylist" ? listGenres : genres;

  const handleListModeChange = (nextMode: ListMode) => {
    if (nextMode === listMode) return;
    setListModeState(nextMode);
    setSelectedGenres([]);
  };

  const handleListSourceChange = (source: ListSource) => {
    if (changeListSource(source)) {
      setSelectedGenres([]);
    }
  };

  const handleLoadMyList = async (force = false) => {
    const ok = await loadMyList(force);
    if (ok) {
      setSelectedGenres([]);
    }
  };

  const startGame = async () => {
    preloadPlyr();
    media.teardownPlayers();
    setLoading(true);
    setDataError("");

    const run = (data: Opening[]) => {
      const nextPool = filterPool(data, {
        rankMin: rankBounds.rankMin,
        rankMax: rankBounds.rankMax,
        genres: selectedGenres,
      }) as Opening[];

      if (nextPool.length < TOTAL_ROUNDS) {
        setDataError(
          "Not enough anime match your criteria (need at least 5). Try broadening your filters."
        );
        setLoading(false);
        return;
      }

      const nextRounds = shuffle([...nextPool]).slice(0, TOTAL_ROUNDS);
      roundEpochRef.current += 1;
      setPool(nextPool);
      setRounds(nextRounds);
      setRound(1);
      setScore(0);
      setResults([]);
      setAnswered(false);
      setIsCorrect(null);
      setGuess("");
      setInvalidGuess(false);
      setFullOpening(false);
      setMode("audio");
      setVideoUnlocked(false);
      setCurrent(nextRounds[0]);
      setScreen("playing");
      setGameHud({
        playing: true,
        round: 1,
        totalRounds: TOTAL_ROUNDS,
        score: 0,
      });
      setLoading(false);
      setCoverUrl(null);
      setCoverLoading(false);
      media.prefetchNext(nextRounds[1]);
      trackEvent(
        "game-start",
        buildGameStartData({
          listMode,
          difficultyLevel,
          difficulty,
          listSource,
          selectedGenres,
        })
      );
    };

    if (listMode === "mylist") {
      run(listPool);
    } else {
      try {
        run(await ensureFullDataset());
      } catch {
        setDataError("Failed to load game data. Please try again.");
        setLoading(false);
      }
    }
  };

  const handleModeChange = (nextMode: PlayMode) => {
    if (nextMode === mode) return;
    if (nextMode === "video") {
      setVideoUnlocked(true);
    }
    setMode(nextMode);
    media.switchMode(mode, nextMode, current);
  };

  const isValidGuess = useCallback(
    (text: string) => {
      if (!text.trim()) return false;
      return pool.some((a) =>
        (a.titles || [a.name]).some((t) => titlesEqual(t, text))
      );
    },
    [pool]
  );

  const submitAnswer = (submittedText: string) => {
    if (answered || !current) return;

    let correct = false;
    if (!submittedText.trim()) {
      setInvalidGuess(false);
    } else {
      if (!isValidGuess(submittedText)) {
        setInvalidGuess(true);
        return;
      }
      setInvalidGuess(false);
      const titles = current.titles || [current.name];
      correct = titles.some((t) => titlesEqual(t, submittedText));
    }

    const points = correct ? (videoUnlocked ? POINTS_VIDEO : POINTS_AUDIO) : 0;
    const epoch = roundEpochRef.current;

    const nextScore = score + points;
    setIsCorrect(correct);
    setAnswered(true);
    setScore(nextScore);
    if (points > 0) {
      setGameHud({
        playing: true,
        round,
        totalRounds: TOTAL_ROUNDS,
        score: nextScore,
      });
    }
    setResults((prev) => [
      ...prev,
      { correct, points, title: current.name },
    ]);

    const malId = current.mal_id;
    const embedded = current.cover;
    const cached = readCache()[malId];
    if (embedded) {
      setCoverUrl(embedded);
      setCoverLoading(false);
      writeEntry(malId, embedded);
    } else if (cached) {
      setCoverUrl(cached);
      setCoverLoading(false);
    } else {
      setCoverLoading(true);
      fetchCover(malId)
        .then((url: string | null) => {
          if (epoch !== roundEpochRef.current) return;
          if (url) {
            writeEntry(malId, url);
            setCoverUrl(url);
          }
          setCoverLoading(false);
        })
        .catch(() => {
          if (epoch === roundEpochRef.current) {
            setCoverLoading(false);
          }
        });
    }
  };

  const nextRound = () => {
    if (round >= TOTAL_ROUNDS) {
      if (score > highScore) {
        setHighScore(score);
        try {
          localStorage.setItem("openingGuessr_highScore", String(score));
        } catch {
          // Ignore storage errors
        }
      }
      trackEvent("game-complete", buildGameCompleteData({ score, results }));
      media.teardownPlayers();
      setFullOpening(false);
      setScreen("result");
      setGameHud({
        playing: false,
        round: 1,
        totalRounds: TOTAL_ROUNDS,
        score: 0,
      });
      return;
    }

    const nextIdx = round; // round is 1-based, so rounds[round] is next
    const nextOpening = rounds[nextIdx] ?? null;
    const nextRoundNum = round + 1;
    roundEpochRef.current += 1;
    media.resetRoundMedia(nextOpening);
    setRound(nextRoundNum);
    setCurrent(nextOpening);
    setGameHud({
      playing: true,
      round: nextRoundNum,
      totalRounds: TOTAL_ROUNDS,
      score,
    });
    setAnswered(false);
    setIsCorrect(null);
    setGuess("");
    setInvalidGuess(false);
    setFullOpening(false);
    setMode("audio");
    setVideoUnlocked(false);
    setCoverUrl(null);
    setCoverLoading(false);
    media.prefetchNext(rounds[nextIdx + 1]);
  };

  const backToMenu = () => {
    media.teardownPlayers();
    setSelectedGenres([]);
    setFullOpening(false);
    setScreen("menu");
    setGameHud({
      playing: false,
      round: 1,
      totalRounds: TOTAL_ROUNDS,
      score: 0,
    });
  };

  const handleOpenFullOpening = () => {
    setFullOpening(true);
    media.startFullOpeningPlayback();
  };

  return (
    <div ref={media.containerRef} className="min-h-screen flex flex-col">
      {!appReady && (
        <div className="fixed inset-0 z-50 bg-base-200 flex items-center justify-center">
          <p className="text-lg animate-pulse [animation-duration:2.5s]">
            Loading...
          </p>
        </div>
      )}

      {screen === "menu" && (
        <MenuScreen
          listMode={listMode}
          onListModeChange={handleListModeChange}
          difficultyLevel={difficultyLevel}
          onDifficultyLevelChange={setDifficultyLevel}
          difficulty={difficulty}
          onDifficultyChange={setDifficulty}
          listSource={listSource}
          onListSourceChange={handleListSourceChange}
          listUsername={listUsername}
          onListUsernameChange={setListUsername}
          listLoading={listLoading}
          listProgress={listProgress}
          listProgressCounts={listProgressCounts}
          listError={listError}
          listPool={listPool}
          onLoadMyList={handleLoadMyList}
          activeGenres={activeGenres}
          selectedGenres={selectedGenres}
          onSelectedGenresChange={setSelectedGenres}
          filteredPoolCount={filteredPoolCount}
          totalRounds={TOTAL_ROUNDS}
          dataset={dataset}
          dataError={dataError}
          loading={loading}
          pointsAudio={POINTS_AUDIO}
          pointsVideo={POINTS_VIDEO}
          onStartGame={startGame}
        />
      )}

      {screen === "playing" && (
        <div className="min-h-screen bg-base-200 flex flex-col pt-20 sm:pt-24">
          <div className="flex-1 flex flex-col items-center px-4 py-6 sm:p-8 gap-6 sm:gap-8 max-w-3xl mx-auto w-full">
            <MediaPlayer
              answered={answered}
              mode={mode}
              videoUnlocked={videoUnlocked}
              fullOpening={fullOpening}
              current={current}
              pointsAudio={POINTS_AUDIO}
              pointsVideo={POINTS_VIDEO}
              playersReady={media.playersReady}
              mediaStuck={media.mediaStuck}
              onRetryMedia={media.retryMedia}
              onOpenFullOpening={handleOpenFullOpening}
              onElementAttached={media.onElementAttached}
              onPlayerReady={media.onPlayerReady}
              onPlayerDestroy={media.onPlayerDestroy}
              onLoadedMetadata={media.onMediaLoadedMetadata}
              onPlay={media.onMediaPlay}
              onPlaying={media.onMediaPlaying}
              onPause={media.onMediaPause}
              onWaitingOrStalled={media.armStuckCheck}
              onError={media.onMediaError}
              onPlayerClick={media.onPlayerClick}
              clampSeek={media.clampSeek}
              stopAtEnd={media.stopAtEnd}
              restartIfNearEnd={media.restartIfNearEnd}
            />

            {!answered && (
              <ModeToggle
                mode={mode}
                videoUnlocked={videoUnlocked}
                current={current}
                onModeChange={handleModeChange}
              />
            )}

            {!answered && (
              <SearchCombobox
                pool={pool}
                guess={guess}
                invalidGuess={invalidGuess}
                onGuessChange={(val) => {
                  setGuess(val);
                  setInvalidGuess(false);
                }}
                onSubmit={submitAnswer}
              />
            )}

            <AnswerCard
              answered={answered}
              isCorrect={isCorrect}
              coverLoading={coverLoading}
              coverUrl={coverUrl}
              current={current}
              animeLink={animeLink(current)}
              results={results}
              round={round}
              totalRounds={TOTAL_ROUNDS}
              onNextRound={nextRound}
            />
          </div>
        </div>
      )}

      {screen === "result" && (
        <ResultScreen
          score={score}
          totalRounds={TOTAL_ROUNDS}
          pointsAudio={POINTS_AUDIO}
          results={results}
          highScore={highScore}
          onPlayAgain={startGame}
          onBackToMenu={backToMenu}
        />
      )}
    </div>
  );
}
