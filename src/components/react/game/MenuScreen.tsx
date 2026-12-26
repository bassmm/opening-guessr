import { useState } from "react";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import { Field, FieldError } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from "@ui-sdk/react/progress";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import type {
  CommunityDailyRecord,
  DifficultyLevel,
  GenreCount,
  LatestChangelog,
  ListMode,
  ListSource,
  Opening,
  OpeningMeta,
} from "../../../types/opening";
import type { CommunityDayItem } from "../../../hooks/useCommunityDaily";
import CommunityTabPanel from "../CommunityTabPanel";
import {
  SEGMENTED_CONTROL_CLASS,
  SEGMENTED_CONTROL_ITEM_CLASS,
} from "./segmented-control-classes";

const LIST_MODE_ITEMS: { value: ListMode; label: string }[] = [
  { value: "difficulty", label: "Difficulty" },
  { value: "popular", label: "Popularity" },
  { value: "mylist", label: "My List" },
  { value: "community", label: "Community" },
];

const POPULARITY_OPTIONS = [
  { value: "50", label: "Top 50" },
  { value: "100", label: "Top 100" },
  { value: "500", label: "Top 500" },
  { value: "1000", label: "Top 1000" },
  { value: "2500", label: "Top 2500" },
];

const LIST_SOURCE_ITEMS = [
  { value: "mal", label: "MAL" },
  { value: "anilist", label: "AniList" },
];

const DIFFICULTIES: { value: DifficultyLevel; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

interface MenuScreenProps {
  listMode: ListMode;
  onListModeChange: (mode: ListMode) => void;
  difficultyLevel: DifficultyLevel;
  onDifficultyLevelChange: (level: DifficultyLevel) => void;
  difficulty: number;
  onDifficultyChange: (limit: number) => void;
  listSource: ListSource;
  onListSourceChange: (source: ListSource) => void;
  listUsername: string;
  onListUsernameChange: (username: string) => void;
  listLoading: boolean;
  listProgress: string;
  listProgressCounts: { done: number; total: number } | null;
  listError: string;
  listPool: Opening[];
  onLoadMyList: (force?: boolean) => void;
  activeGenres: GenreCount[];
  selectedGenres: string[];
  onSelectedGenresChange: (genres: string[]) => void;
  filteredPoolCount: number;
  totalRounds: number;
  dataset: Array<OpeningMeta | Opening>;
  dataError: string;
  loading: boolean;
  pointsAudio: number;
  pointsVideo: number;
  onStartGame: () => void;
  communityDays: CommunityDayItem[];
  communityRecords: Record<string, CommunityDailyRecord>;
  communitySelectedDate: string | null;
  onSelectCommunityDate: (date: string) => void;
  communityQueueCount: number;
  communityTodayDate: string | null;
  communityHasLoaded: boolean;
  communityLoading: boolean;
  communityError: string;
  communityCountdown: string;
  onRetryCommunity: () => void;
  onPlayCommunityDay: (day: CommunityDayItem) => void;
  latestChangelog?: LatestChangelog | null;
}

export default function MenuScreen({
  listMode,
  onListModeChange,
  difficultyLevel,
  onDifficultyLevelChange,
  difficulty,
  onDifficultyChange,
  listSource,
  onListSourceChange,
  listUsername,
  onListUsernameChange,
  listLoading,
  listProgress,
  listProgressCounts,
  listError,
  listPool,
  onLoadMyList,
  activeGenres,
  selectedGenres,
  onSelectedGenresChange,
  filteredPoolCount,
  totalRounds,
  dataset,
  dataError,
  loading,
  pointsAudio,
  pointsVideo,
  onStartGame,
  communityDays,
  communityRecords,
  communitySelectedDate,
  onSelectCommunityDate,
  communityQueueCount,
  communityTodayDate,
  communityHasLoaded,
  communityLoading,
  communityError,
  communityCountdown,
  onRetryCommunity,
  onPlayCommunityDay,
  latestChangelog = null,
}: MenuScreenProps) {
  const [genreOpen, setGenreOpen] = useState(false);
  const genreFilterDisabled = listMode === "mylist" && listPool.length === 0;
  const isCommunity = listMode === "community";
  const showInsufficientMessage =
    !isCommunity &&
    filteredPoolCount < totalRounds &&
    (listMode === "mylist" ? listPool.length > 0 : dataset.length > 0);

  const changelogTagClass =
    latestChangelog?.tag === "New"
      ? "badge-primary"
      : latestChangelog?.tag === "Fix"
        ? "badge-info"
        : "badge-secondary";

  return (
    <div className="hero min-h-screen bg-base-200 pt-20 sm:pt-24">
      <div className="hero-content w-full max-w-[37rem] text-center">
        <div className="w-full min-w-0">
          <div className="mb-12 flex flex-col items-center">
            {latestChangelog && (
              <a
                href="/changelogs"
                className="mb-5 inline-flex max-w-full items-center gap-2 rounded-full border border-base-content/15 bg-base-100/85 px-3.5 py-1.5 text-xs sm:text-sm shadow-sm backdrop-blur-sm transition-colors hover:border-primary/50 hover:bg-base-100"
              >
                <span className={`badge badge-xs shrink-0 ${changelogTagClass}`}>
                  {latestChangelog.tag}
                </span>
                <span className="truncate opacity-85">{latestChangelog.summary}</span>
                <i className="ph ph-arrow-right text-xs opacity-60 shrink-0" aria-hidden="true" />
              </a>
            )}
            <h1 className="text-7xl font-bold text-shadow-primary text-shadow-sm text-shadow">
              Opening Guessr
            </h1>
            <p className="py-6 text-2xl">
              Guess the anime from its opening theme!
            </p>
          </div>

          <div className="flex flex-col gap-6">
            <SegmentedControl
              value={listMode}
              onValueChange={(next) => {
                if (next) {
                  if (next === "mylist" && listPool.length === 0) {
                    setGenreOpen(false);
                  }
                  onListModeChange(next);
                }
              }}
              aria-label="Game pool mode"
              className={SEGMENTED_CONTROL_CLASS}
            >
              <SegmentedControlIndicator className="bg-base-100 rounded-field shadow-sm" />
              {LIST_MODE_ITEMS.map((item) => (
                <SegmentedControlItem
                  key={item.value}
                  value={item.value}
                  data-badge={item.value === "community" ? "New" : undefined}
                  className={`${SEGMENTED_CONTROL_ITEM_CLASS}${item.value === "community" ? " feature-highlight" : ""}`}
                >
                  {item.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>

            {listMode === "difficulty" && (
              <div className="join w-full border border-base-content/20 rounded-field p-0.75">
                {DIFFICULTIES.map((item, idx) => (
                  <input
                    key={item.value}
                    className={`join-item btn btn-md btn-soft flex-1 ${
                      idx === 0
                        ? "rounded-l-[calc(var(--radius-field)-3px)]"
                        : idx === DIFFICULTIES.length - 1
                          ? "rounded-r-[calc(var(--radius-field)-3px)]"
                          : ""
                    }`}
                    type="radio"
                    name="difficulty"
                    aria-label={item.label}
                    value={item.value}
                    checked={difficultyLevel === item.value}
                    onChange={() => onDifficultyLevelChange(item.value)}
                  />
                ))}
              </div>
            )}

            {listMode === "popular" && (
              <Select
                value={String(difficulty)}
                items={POPULARITY_OPTIONS}
                onValueChange={(val) => {
                  if (val) onDifficultyChange(Number(val));
                }}
                presentation="popover"
              >
                <SelectTrigger
                  aria-label="Popularity pool limit"
                  className="select select-bordered select-lg w-full text-lg justify-between"
                >
                  <SelectValue>
                    {POPULARITY_OPTIONS.find(
                      (o) => o.value === String(difficulty)
                    )?.label ?? `Top ${difficulty}`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent
                  side="bottom"
                  align="start"
                  sideOffset={6}
                  className="bg-base-100 rounded-box shadow-xl border border-base-300 w-[var(--anchor-width)] p-1.5 z-50 outline-none flex flex-col gap-0.5"
                >
                  {POPULARITY_OPTIONS.map((opt) => (
                    <SelectItem
                      key={opt.value}
                      value={opt.value}
                      label={opt.label}
                      className={({ selected, highlighted }) =>
                        `flex items-center justify-between gap-2 px-3 py-2 rounded-field text-base cursor-pointer select-none outline-none transition-colors ${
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
            )}

            {listMode === "mylist" && (
              <div className="flex flex-col gap-3">
                <div className="flex w-full items-start">
                  <Select
                    value={listSource}
                    items={LIST_SOURCE_ITEMS}
                    disabled={listLoading}
                    onValueChange={(val) => {
                      if (val === "mal" || val === "anilist") {
                        setGenreOpen(false);
                        onListSourceChange(val);
                      }
                    }}
                    presentation="popover"
                  >
                    <SelectTrigger
                      aria-label="List source"
                      className="btn btn-lg w-36 shrink-0 gap-2 border-base-content/20 px-3 outline-none rounded-r-none justify-between"
                    >
                      {({ open }) => (
                        <>
                          <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                            <img
                              src={
                                listSource === "anilist"
                                  ? "https://anilist.co/img/icons/icon.svg"
                                  : "https://cdn.myanimelist.net/images/favicon.svg"
                              }
                              width={20}
                              height={20}
                              alt=""
                              aria-hidden="true"
                              className="shrink-0"
                            />
                            <span className="truncate">
                              {listSource === "anilist" ? "AniList" : "MAL"}
                            </span>
                          </span>
                          <span
                            className={`select-caret shrink-0 ${open ? "rotate-180" : ""}`}
                            aria-hidden="true"
                          />
                        </>
                      )}
                    </SelectTrigger>
                    <SelectContent
                      side="bottom"
                      align="start"
                      sideOffset={6}
                      className="bg-base-100 rounded-box shadow-xl border border-base-300 w-36 p-1.5 z-50 outline-none flex flex-col gap-0.5"
                    >
                      <SelectItem
                        value="mal"
                        label="MAL"
                        className={({ selected, highlighted }) =>
                          `flex items-center gap-2 px-3 py-2 rounded-field text-sm cursor-pointer select-none outline-none transition-colors ${
                            selected
                              ? "bg-neutral text-neutral-content font-medium"
                              : highlighted
                                ? "bg-base-200 text-base-content"
                                : "text-base-content hover:bg-base-200"
                          }`
                        }
                      >
                        <img
                          src="https://cdn.myanimelist.net/images/favicon.svg"
                          width={20}
                          height={20}
                          alt=""
                          aria-hidden="true"
                        />
                        <span>MAL</span>
                      </SelectItem>
                      <SelectItem
                        value="anilist"
                        label="AniList"
                        className={({ selected, highlighted }) =>
                          `flex items-center gap-2 px-3 py-2 rounded-field text-sm cursor-pointer select-none outline-none transition-colors ${
                            selected
                              ? "bg-neutral text-neutral-content font-medium"
                              : highlighted
                                ? "bg-base-200 text-base-content"
                                : "text-base-content hover:bg-base-200"
                          }`
                        }
                      >
                        <img
                          src="https://anilist.co/img/icons/icon.svg"
                          width={20}
                          height={20}
                          alt=""
                          aria-hidden="true"
                        />
                        <span>AniList</span>
                      </SelectItem>
                    </SelectContent>
                  </Select>

                  <Field
                    name="listUsername"
                    invalid={listError ? true : undefined}
                    disabled={listLoading}
                    className="flex-1 min-w-0"
                  >
                    <div className="relative">
                      <Input
                        type="text"
                        aria-label={
                          listSource === "anilist"
                            ? "AniList username"
                            : "MAL username"
                        }
                        placeholder={
                          listSource === "anilist"
                            ? "AniList username"
                            : "MAL username"
                        }
                        className={`input input-bordered input-lg w-full rounded-l-none pr-16 text-lg ${listError ? "input-error" : ""}`}
                        value={listUsername}
                        onValueChange={onListUsernameChange}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            onLoadMyList(false);
                          }
                        }}
                      />
                      <Tooltip>
                        <TooltipTrigger
                          className="btn btn-primary btn-ghost rounded-[calc(var(--radius-field)-2px)] absolute top-1/2 right-1 z-10 h-10 min-h-10 w-12 -translate-y-1/2 p-0 outline-none"
                          onClick={() => onLoadMyList(false)}
                          disabled={listLoading || !listUsername.trim()}
                          aria-label="Load list"
                        >
                          {!listLoading ? (
                            <span className="text-2xl pt-1">
                              <i
                                className="ph ph-key-return"
                                aria-hidden="true"
                              ></i>
                            </span>
                          ) : (
                            <span className="loading loading-spinner"></span>
                          )}
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          sideOffset={6}
                          className="bg-neutral text-neutral-content text-xs rounded-field px-2.5 py-1 shadow-md z-50 pointer-events-none"
                        >
                          Load list
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    {listError && (
                      <FieldError
                        match
                        className="text-error text-sm mt-2 text-left"
                      >
                        {listError}
                      </FieldError>
                    )}
                  </Field>
                </div>

                {listProgress && (
                  <Progress
                    value={listProgressCounts ? listProgressCounts.done : null}
                    max={listProgressCounts ? listProgressCounts.total : 100}
                    className="flex flex-col gap-1 text-left"
                  >
                    <div className="flex items-center justify-between gap-2 text-sm opacity-75">
                      <ProgressLabel>{listProgress}</ProgressLabel>
                      {listProgressCounts && (
                        <ProgressValue className="tabular-nums text-xs" />
                      )}
                    </div>
                    <ProgressTrack className="h-2 w-full overflow-hidden rounded-full bg-base-300">
                      <ProgressIndicator className="h-full rounded-full bg-primary transition-[width] duration-200" />
                    </ProgressTrack>
                  </Progress>
                )}
                {listPool.length > 0 && !listLoading && (
                  <div className="text-sm opacity-75 flex items-center justify-between px-1">
                    <span>
                      Openings found:{" "}
                      <span className="font-bold">{listPool.length}</span>
                    </span>
                    <Tooltip>
                      <TooltipTrigger
                        className="btn btn-xs btn-ghost"
                        onClick={() => onLoadMyList(true)}
                      >
                        Reload list
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        sideOffset={6}
                        className="bg-neutral text-neutral-content text-xs rounded-field px-2.5 py-1 shadow-md z-50 pointer-events-none"
                      >
                        Re-fetch list and ignore cache
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            )}

            {isCommunity && (
              <CommunityTabPanel
                days={communityDays}
                records={communityRecords}
                selectedDate={communitySelectedDate}
                onSelectDate={onSelectCommunityDate}
                queueCount={communityQueueCount}
                todayDate={communityTodayDate}
                hasLoaded={communityHasLoaded}
                countdown={communityCountdown}
                loading={communityLoading}
                error={communityError}
                onRetry={onRetryCommunity}
                onPlayDay={onPlayCommunityDay}
                playLoading={loading}
              />
            )}

            {!isCommunity && (
              <Collapsible
                open={genreFilterDisabled ? false : genreOpen}
                onOpenChange={(next) => {
                  if (!genreFilterDisabled) setGenreOpen(next);
                }}
                disabled={genreFilterDisabled}
                className={`border border-base-content/20 bg-base-100 rounded-field text-left w-full max-w-[calc(var(--container-xl)-18px)] overflow-hidden ${
                  genreFilterDisabled ? "opacity-50" : ""
                }`}
              >
                <CollapsibleTrigger
                  className={`w-full flex items-center justify-between px-4 py-3.5 font-medium text-left ${
                    genreFilterDisabled ? "cursor-not-allowed" : "cursor-pointer"
                  }`}
                >
                  {({ open }) => (
                    <>
                      <span className="flex items-center">
                        <span>Filter by Genre (Optional)</span>
                        {selectedGenres.length > 0 && (
                          <span className="badge badge-primary ml-2">
                            {selectedGenres.length}
                          </span>
                        )}
                      </span>
                      <span
                        className={`select-caret transition-transform duration-200 ${open ? "rotate-180" : ""}`}
                        aria-hidden="true"
                      />
                    </>
                  )}
                </CollapsibleTrigger>
                <CollapsiblePanel className="px-4 pb-4 max-h-60 overflow-y-auto overflow-x-hidden [contain:inline-size]">
                  <ToggleGroup
                    multiple
                    value={selectedGenres}
                    onValueChange={onSelectedGenresChange}
                    aria-label="Filter by genre"
                    className="flex flex-wrap gap-2 justify-start"
                  >
                    {activeGenres.map((g) => (
                      <Toggle
                        key={g.name}
                        value={g.name}
                        className={({ pressed }) =>
                          `btn btn-xs sm:btn-sm ${pressed ? "btn-primary" : "btn-outline"}`
                        }
                      >
                        <span>{g.name}</span>
                        <span className="opacity-60 text-xs">({g.count})</span>
                      </Toggle>
                    ))}
                  </ToggleGroup>
                </CollapsiblePanel>
              </Collapsible>
            )}

            {!isCommunity && (
              <div className="text-sm opacity-75 flex justify-between px-1">
                <span>Matching anime in pool:</span>
                <span className="font-bold">{filteredPoolCount}</span>
              </div>
            )}

            {dataError && (
              <p className="text-error text-sm text-center">{dataError}</p>
            )}

            {!isCommunity && (
              <button
                type="button"
                className="btn btn-primary btn-block btn-lg text-lg"
                onClick={onStartGame}
                disabled={loading || listLoading || filteredPoolCount < totalRounds}
              >
                {loading ? (
                  <span className="loading loading-spinner"></span>
                ) : (
                  <span>Start Game</span>
                )}
              </button>
            )}

            <a
              href="/anime/"
              className="btn btn-soft btn-primary"
              data-umami-event="browse-directory"
            >
              Browse Anime Directory
            </a>

            {showInsufficientMessage && (
              <p className="text-error text-sm text-center max-w-prose">
                {listMode === "popular" &&
                  "Not enough anime match your criteria (need at least 5). Try broadening your rank or genre filters."}
                {listMode === "difficulty" &&
                  "Not enough anime match your criteria (need at least 5). Try a different difficulty or removing genre filters."}
                {listMode === "mylist" &&
                  "Not enough anime match your criteria (need at least 5). Try removing genre filters."}
              </p>
            )}
          </div>

          <div className="mt-12 text-lg opacity-60">
            <p>
              {isCommunity
                ? "Daily community pick · 5–8 tries by difficulty · Video unlocks after 4 tries"
                : `5 rounds · Audio mode: ${pointsAudio} pts · Video mode: ${pointsVideo} pts`}
            </p>
            <div className="flex gap-4 justify-center mt-4">
              <kbd className="kbd kbd-lg">Enter</kbd>
              <span className="text-sm">Submit answer</span>
              <kbd className="kbd kbd-lg">Esc</kbd>
              <span className="text-sm">Close suggestions</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
