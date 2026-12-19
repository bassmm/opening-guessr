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

export interface Opening extends DirectoryItem {
  video: string | null;
  audio: string | null;
  song: OpeningSong;
}

export interface GenreCount {
  name: string;
  count: number;
}

export interface RoundResult {
  correct: boolean;
  points: number;
  title: string;
}

export type ListMode = "difficulty" | "popular" | "mylist";
export type DifficultyLevel = "easy" | "medium" | "hard";
export type ListSource = "mal" | "anilist";
export type GameScreen = "menu" | "playing" | "result";
export type PlayMode = "audio" | "video";
