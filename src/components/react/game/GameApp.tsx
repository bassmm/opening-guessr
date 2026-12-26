import { useCallback, useMemo, useRef, useState } from "react";
import type {
  CommunityOpening,
  CompactOpeningMeta,
  DifficultyLevel,
  GameKind,
  GameScreen,
  LatestChangelog,
  ListMode,
  ListSource,
  Opening,
  PlayMode,
  RoundResult,
} from "../../../types/opening";
import {
  COMMUNITY_AUDIO_TRIES,
  DIFFICULTY_BOUNDS,
  filterPool,
  getCommunityMaxGuesses,
  getCommunityNextPoints,
  getCommunityScore,
  shuffle,
  titlesEqual,
} from "../../../scripts/pool-utils.js";
import { readCache, writeEntry } from "../../../scripts/cover-cache.js";
import { fetchCover } from "../../../scripts/cover-fetch.js";
import { preloadPlyr } from "../../../scripts/plyr.js";
import {
  mergeCommunityPool,
  writeDailyRecord,
} from "../../../scripts/community-daily-storage.js";
import {
  buildGameCompleteData,
  buildGameStartData,
  trackEvent,
} from "../../../scripts/analytics.js";
import { useDataset } from "../../../hooks/useDataset";
import { useMyList } from "../../../hooks/useMyList";
import { useCommunityDaily, type CommunityDayItem } from "../../../hooks/useCommunityDaily";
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
  latestChangelog?: LatestChangelog | null;
}

export default function GameApp({
  initialGenreNames = [],
  initialCompactMeta = [],
  latestChangelog = null,
}: GameAppProps) {
  const [screen, setScreen] = useState<GameScreen>("menu");
  const [gameKind, setGameKind] = useState<GameKind>("standard");
  const [communitySessionDate, setCommunitySessionDate] = useState<string | null>(null);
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
  const [wrongGuesses, setWrongGuesses] = useState<string[]>([]);
  const [skippedToVideoCount, setSkippedToVideoCount] = useState(0);
  const [answered, setAnswered] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [results, setResults] = useState<RoundResult[]>([]);
  const [highScore, setHighScore] = useState<number>(readHighScore);
  const [loading, setLoading] = useState(false);
  const [invalidGuess, setInvalidGuess] = useState<boolean | string>(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverLoading, setCoverLoading] = useState(false);
  const [fullOpening, setFullOpening] = useState(false);

  const roundEpochRef = useRef(0);
  const queryBootedRef = useRef(false);
  const scorePostRef = useRef<Promise<void> | null>(null);

  const {
    dataset,
    genres,
    dataError,
    setDataError,
    appReady,
    ensureFullDataset,
    animeLink,
  } = useDataset(initialGenreNames, initialCompactMeta);

  const communityDaily = useCommunityDaily({
    enabled: listMode === "community",
  });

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

  const activeTotalRounds = rounds.length || TOTAL_ROUNDS;
  const isCommunityGame = gameKind !== "standard";
  const maxGuesses = getCommunityMaxGuesses(current?.difficulty);
  const guessesConsumed = wrongGuesses.length + skippedToVideoCount;
  const currentCommunityPoints = getCommunityNextPoints(
    current?.difficulty,
    guessesConsumed
  );

  const loadCoverForCurrent = useCallback((opening: Opening, epoch: number) => {
    const malId = opening.mal_id;
    const embedded = opening.cover;
    if (embedded) {
      setCoverUrl(embedded);
      setCoverLoading(false);
      if (malId != null) writeEntry(malId, embedded);
    } else if (malId != null) {
      const cached = readCache()[malId];
      if (cached) {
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
    } else {
      setCoverUrl(null);
      setCoverLoading(false);
    }
  }, []);

  const beginSession = useCallback(
    (
      nextPool: Opening[],
      nextRounds: Opening[],
      kind: GameKind,
      eventMode?: ListMode,
      sessionDate: string | null = null
    ) => {
      if (!nextRounds.length) return;
      const first = nextRounds[0];
      const forceVideo = !first.audio && Boolean(first.video);
      const isCommunitySession = kind !== "standard";
      const firstMaxGuesses = getCommunityMaxGuesses(first.difficulty);
      roundEpochRef.current += 1;
      setGameKind(kind);
      setCommunitySessionDate(sessionDate);
      setPool(nextPool);
      setRounds(nextRounds);
      setRound(1);
      setScore(0);
      setResults([]);
      setAnswered(false);
      setIsCorrect(null);
      setGuess("");
      setWrongGuesses([]);
      setSkippedToVideoCount(0);
      scorePostRef.current = null;
      setInvalidGuess(false);
      setFullOpening(false);
      setMode(forceVideo ? "video" : "audio");
      setVideoUnlocked(forceVideo);
      setCurrent(first);
      setScreen("playing");
      setGameHud(
        isCommunitySession
          ? {
              playing: true,
              round: 1,
              totalRounds: nextRounds.length,
              score: getCommunityNextPoints(first.difficulty, 0),
              leftLabel: `Guess 1/${firstMaxGuesses}`,
              scoreInCenter: true,
            }
          : {
              playing: true,
              round: 1,
              totalRounds: nextRounds.length,
              score: 0,
            }
      );
      setLoading(false);
      setCoverUrl(null);
      setCoverLoading(false);
      media.prefetchNext(nextRounds[1]);
      if (eventMode) {
        trackEvent(
          "game-start",
          buildGameStartData({
            listMode: eventMode,
            difficultyLevel,
            difficulty,
            listSource,
            selectedGenres: eventMode === "community" ? [] : selectedGenres,
          })
        );
      }
    },
    [difficulty, difficultyLevel, listSource, media, selectedGenres]
  );

  const bootCommunityQueryRef = useRef<() => void>(() => {});
  bootCommunityQueryRef.current = () => {
    if (new URLSearchParams(window.location.search).get("mode") === "community") {
      setListModeState("community");
    }
  };

  const appRootRef = useCallback(
    (node: HTMLDivElement | null) => {
      const cleanupMedia = media.containerRef(node);
      if (node && !queryBootedRef.current && typeof window !== "undefined") {
        queryBootedRef.current = true;
        bootCommunityQueryRef.current();
      }
      return cleanupMedia;
    },
    [media.containerRef]
  );

  const startCommunityDay = async (day: CommunityDayItem) => {
    preloadPlyr();
    media.teardownPlayers();
    setLoading(true);
    setDataError("");
    if (communityDaily.records[day.date] || day.entries.length === 0) {
      setLoading(false);
      return;
    }
    try {
      const fullDataset = await ensureFullDataset();
      const merged = mergeCommunityPool(fullDataset, day.entries);
      beginSession(
        merged.pool as Opening[],
        merged.rounds as Opening[],
        "community",
        "community",
        day.date
      );
    } catch {
      setDataError("Failed to load game data. Please try again.");
      setLoading(false);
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
      beginSession(nextPool, nextRounds, "standard", listMode);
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

  const handlePlayAgain = () => startGame();

  const handleModeChange = (nextMode: PlayMode) => {
    if (nextMode === mode) return;
    if (nextMode === "video" && !videoUnlocked) {
      setVideoUnlocked(true);
      if (isCommunityGame && !answered && current) {
        const cost = Math.max(0, COMMUNITY_AUDIO_TRIES - guessesConsumed);
        if (cost > 0) {
          const nextSkipped = skippedToVideoCount + cost;
          const nextConsumed = wrongGuesses.length + nextSkipped;
          setSkippedToVideoCount(nextSkipped);
          setGameHud({
            playing: true,
            round,
            totalRounds: activeTotalRounds,
            score: getCommunityNextPoints(current.difficulty, nextConsumed),
            leftLabel: `Guess ${nextConsumed + 1}/${maxGuesses}`,
            scoreInCenter: true,
          });
        }
      }
    }
    setMode(nextMode);
    media.switchMode(mode, nextMode, current);
  };

  const findMatchedAnime = useCallback(
    (text: string) => {
      if (!text.trim()) return null;
      return (
        pool.find((a) =>
          (a.titles || [a.name]).some((t) => titlesEqual(t, text))
        ) ?? null
      );
    },
    [pool]
  );

  const finalizeCommunityRound = ({
    correct,
    points,
    guessesUsed,
  }: {
    correct: boolean;
    points: number;
    guessesUsed: number;
  }) => {
    if (!current) return;
    const roundResult: RoundResult = {
      correct,
      points,
      title: current.name,
      mode: videoUnlocked ? "video" : "audio",
      difficulty: current.difficulty,
      op_slug: current.op_slug,
      guessesUsed,
      maxGuesses,
    };
    const nextResults = [...results, roundResult];
    const nextScore = score + points;
    const openingId = (current as CommunityOpening).id;

    if (Number.isInteger(openingId) && openingId > 0) {
      scorePostRef.current = (async () => {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), 3000);
        try {
          await fetch("/.netlify/functions/community-score", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ openingId, guessesUsed, won: correct }),
            signal: ctrl.signal,
          });
        } catch {
          // Best-effort save so offline/network errors never block returning to the menu
        } finally {
          window.clearTimeout(timer);
        }
      })();
    }

    if (round >= activeTotalRounds && communitySessionDate) {
      writeDailyRecord(communitySessionDate, {
        date: communitySessionDate,
        score: nextScore,
        maxScore: activeTotalRounds * POINTS_AUDIO,
        results: nextResults,
        completedAt: new Date().toISOString(),
        guessesUsed,
        maxGuesses,
        won: correct,
      });
      communityDaily.reloadRecords();
    }

    setIsCorrect(correct);
    setAnswered(true);
    setScore(nextScore);
    setResults(nextResults);
    setGameHud({
      playing: true,
      round,
      totalRounds: activeTotalRounds,
      score: nextScore,
      leftLabel: correct ? `Guess ${guessesUsed}/${maxGuesses}` : "Missed",
      scoreInCenter: true,
    });
    loadCoverForCurrent(current, roundEpochRef.current);
  };

  const submitAnswer = (submittedText: string) => {
    if (answered || !current) return;

    if (isCommunityGame) {
      if (!submittedText.trim()) return;
      const matched = findMatchedAnime(submittedText);
      if (!matched) {
        setInvalidGuess("Type or select a valid anime name from the suggestions");
        return;
      }
      if (wrongGuesses.some((g) => titlesEqual(g, matched.name))) {
        setInvalidGuess("You already guessed that anime.");
        return;
      }
      setInvalidGuess(false);
      const titles = current.titles || [current.name];
      const correct = titles.some((t) => titlesEqual(t, submittedText));
      if (correct) {
        const guessesUsed = guessesConsumed + 1;
        finalizeCommunityRound({
          correct: true,
          points: getCommunityScore(current.difficulty, guessesUsed, true),
          guessesUsed,
        });
        return;
      }

      const nextWrong = [...wrongGuesses, matched.name];
      const nextConsumed = nextWrong.length + skippedToVideoCount;
      setWrongGuesses(nextWrong);
      setGuess("");
      if (nextConsumed >= maxGuesses) {
        finalizeCommunityRound({
          correct: false,
          points: 0,
          guessesUsed: maxGuesses,
        });
        return;
      }
      if (nextConsumed >= COMMUNITY_AUDIO_TRIES && !videoUnlocked && current.video) {
        setVideoUnlocked(true);
        setMode("video");
        media.switchMode(mode, "video", current);
      }
      setGameHud({
        playing: true,
        round,
        totalRounds: activeTotalRounds,
        score: getCommunityNextPoints(current.difficulty, nextConsumed),
        leftLabel: `Guess ${nextConsumed + 1}/${maxGuesses}`,
        scoreInCenter: true,
      });
      return;
    }

    let correct = false;
    if (!submittedText.trim()) {
      setInvalidGuess(false);
    } else {
      if (!findMatchedAnime(submittedText)) {
        setInvalidGuess(true);
        return;
      }
      setInvalidGuess(false);
      const titles = current.titles || [current.name];
      correct = titles.some((t) => titlesEqual(t, submittedText));
    }

    const points = correct ? (videoUnlocked ? POINTS_VIDEO : POINTS_AUDIO) : 0;
    const nextScore = score + points;
    setIsCorrect(correct);
    setAnswered(true);
    setScore(nextScore);
    if (points > 0) {
      setGameHud({
        playing: true,
        round,
        totalRounds: activeTotalRounds,
        score: nextScore,
      });
    }
    setResults((prev) => [
      ...prev,
      {
        correct,
        points,
        title: current.name,
        mode: videoUnlocked ? "video" : "audio",
        difficulty: current.difficulty,
        op_slug: current.op_slug,
      },
    ]);
    loadCoverForCurrent(current, roundEpochRef.current);
  };

  const nextRound = async () => {
    if (round >= activeTotalRounds) {
      if (isCommunityGame) {
        trackEvent("game-complete", buildGameCompleteData({ score, results }));
        if (scorePostRef.current) {
          await scorePostRef.current;
          scorePostRef.current = null;
        }
        media.teardownPlayers();
        setFullOpening(false);
        setGameHud({
          playing: false,
          round: 1,
          totalRounds: TOTAL_ROUNDS,
          score: 0,
        });
        setListModeState("community");
        if (communitySessionDate) {
          communityDaily.setSelectedDate(communitySessionDate);
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("mode", "community");
            url.searchParams.set("date", communitySessionDate);
            window.history.replaceState({}, "", url.pathname + url.search);
          }
        }
        setScreen("menu");
        communityDaily.refresh();
        return;
      }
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
    const forceVideo = Boolean(nextOpening && !nextOpening.audio && nextOpening.video);
    const nextRoundNum = round + 1;
    roundEpochRef.current += 1;
    media.resetRoundMedia(nextOpening);
    setRound(nextRoundNum);
    setCurrent(nextOpening);
    setWrongGuesses([]);
    setSkippedToVideoCount(0);
    setGameHud(
      isCommunityGame && nextOpening
        ? {
            playing: true,
            round: nextRoundNum,
            totalRounds: activeTotalRounds,
            score: getCommunityNextPoints(nextOpening.difficulty, 0),
            leftLabel: `Guess 1/${getCommunityMaxGuesses(nextOpening.difficulty)}`,
            scoreInCenter: true,
          }
        : {
            playing: true,
            round: nextRoundNum,
            totalRounds: activeTotalRounds,
            score,
          }
    );
    setAnswered(false);
    setIsCorrect(null);
    setGuess("");
    setInvalidGuess(false);
    setFullOpening(false);
    setMode(forceVideo ? "video" : "audio");
    setVideoUnlocked(forceVideo);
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
    <div ref={appRootRef} className="min-h-screen flex flex-col">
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
          communityDays={communityDaily.days}
          communityRecords={communityDaily.records}
          communitySelectedDate={communityDaily.selectedDate}
          onSelectCommunityDate={communityDaily.setSelectedDate}
          communityQueueCount={communityDaily.queueCount}
          communityTodayDate={communityDaily.todayDate}
          communityHasLoaded={communityDaily.hasLoaded}
          communityLoading={communityDaily.loading}
          communityError={communityDaily.error}
          communityCountdown={communityDaily.countdown}
          onRetryCommunity={communityDaily.refresh}
          onPlayCommunityDay={startCommunityDay}
          latestChangelog={latestChangelog}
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
              currentPoints={isCommunityGame ? currentCommunityPoints : undefined}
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
                communityTries={
                  isCommunityGame
                    ? {
                        guessesConsumed,
                        maxGuesses,
                        currentPoints: currentCommunityPoints,
                      }
                    : undefined
                }
                onModeChange={handleModeChange}
              />
            )}

            {!answered && (
              <SearchCombobox
                pool={pool}
                guess={guess}
                invalidGuess={invalidGuess}
                disableEmptySubmit={isCommunityGame}
                onGuessChange={(val) => {
                  setGuess(val);
                  setInvalidGuess(false);
                }}
                onSubmit={submitAnswer}
              />
            )}

            {!answered && isCommunityGame && (
              <div className="w-full flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-75">
                  <div className="flex items-center gap-1.5" aria-label={`${maxGuesses - guessesConsumed} guesses remaining`}>
                    {Array.from({ length: maxGuesses }).map((_, idx) => {
                      const isWrong = idx < wrongGuesses.length;
                      const isSkipped =
                        !isWrong && idx < guessesConsumed;
                      return (
                        <span
                          key={idx}
                          className={`w-3.5 h-3.5 rounded-full border transition-colors ${
                            isWrong
                              ? "bg-error border-error"
                              : isSkipped
                                ? "bg-warning/70 border-warning"
                                : idx === COMMUNITY_AUDIO_TRIES - 1 && !videoUnlocked
                                  ? "border-primary/80"
                                  : "border-base-content/35"
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="tabular-nums">
                    {`${maxGuesses - guessesConsumed} ${maxGuesses - guessesConsumed === 1 ? "guess" : "guesses"} left`}
                  </span>
                </div>

                {wrongGuesses.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {wrongGuesses.map((name, idx) => (
                      <span
                        key={`${name}-${idx}`}
                        className="badge badge-outline border-error/40 text-error bg-error/10 gap-1.5 py-2.5 px-3 text-xs"
                      >
                        <i className="ph ph-x text-xs" aria-hidden="true" />
                        <span>{name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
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
              totalRounds={activeTotalRounds}
              continueLabel={isCommunityGame && round >= activeTotalRounds ? "Continue" : undefined}
              onNextRound={nextRound}
            />
          </div>
        </div>
      )}

      {screen === "result" && (
        <ResultScreen
          score={score}
          totalRounds={activeTotalRounds}
          pointsAudio={POINTS_AUDIO}
          results={results}
          highScore={highScore}
          onPlayAgain={handlePlayAgain}
          onBackToMenu={backToMenu}
        />
      )}
    </div>
  );
}
