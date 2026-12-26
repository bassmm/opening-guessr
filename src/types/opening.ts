export type CompactOpeningMeta = [number, number | null, number[]];

export interface OpeningMeta {
  mal_id: number;
  rank?: number | null;
  genres: string[];
  slug?: string;
}

export interface DirectoryItem {
  mal_id: number;
  name: string;
  name_english: string | null;
  titles: string[];
  rank?: number | null;
  score?: number | null;
  year?: number | null;
  genres: string[];
  cover: string | null;
  slug: string;
}

export interface OpeningSong {
  title: string | null;
  artist: string | null;
}

export type CommunityDifficulty = "easy" | "medium" | "hard" | "niche";

export interface Opening extends Omit<DirectoryItem, "mal_id"> {
  mal_id: number | null;
  video: string | null;
  audio: string | null;
  song: OpeningSong;
  op_slug?: string;
  op_sequence?: number;
  difficulty?: CommunityDifficulty;
  submitted_by?: string | null;
  submission_count?: number;
  featured_date?: string | null;
}

export interface CommunityScoreBucket {
  score: number;
  count: number;
}

export interface CommunityScoreStats {
  totalPlays: number;
  averageScore: number | null;
  buckets: CommunityScoreBucket[];
}

export interface CommunityOpening extends Opening {
  id: number;
  animethemes_theme_id: number;
  op_slug: string;
  op_sequence: number;
  difficulty: CommunityDifficulty;
  submitted_by: string | null;
  submission_count: number;
  featured_date: string | null;
  stats?: CommunityScoreStats;
}

export interface GenreCount {
  name: string;
  count: number;
}

export interface RoundResult {
  correct: boolean;
  points: number;
  title: string;
  mode?: PlayMode;
  difficulty?: CommunityDifficulty;
  op_slug?: string;
  guessesUsed?: number;
  maxGuesses?: number;
}

export interface CommunityDailyRecord {
  date?: string;
  score: number;
  maxScore: number;
  results: RoundResult[];
  completedAt: string;
  guessesUsed?: number;
  maxGuesses?: number;
  won?: boolean;
}

export interface LatestChangelog {
  title: string;
  summary: string;
  tag: "New" | "Update" | "Fix";
  date: string;
}

export type GameKind = "standard" | "community";
export type ListMode = "difficulty" | "popular" | "mylist" | "community";
export type DifficultyLevel = "easy" | "medium" | "hard";
export type ListSource = "mal" | "anilist";
export type GameScreen = "menu" | "playing" | "result";
export type PlayMode = "audio" | "video";
