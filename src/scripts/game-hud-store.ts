export interface GameHudState {
  playing: boolean;
  round: number;
  totalRounds: number;
  score: number;
  leftLabel?: string;
  scoreInCenter?: boolean;
}

const DEFAULT_STATE: GameHudState = {
  playing: false,
  round: 1,
  totalRounds: 5,
  score: 0,
};

let state: GameHudState = DEFAULT_STATE;
const listeners = new Set<() => void>();

export function getGameHudSnapshot(): GameHudState {
  return state;
}

export function getServerGameHudSnapshot(): GameHudState {
  return DEFAULT_STATE;
}

export function subscribeGameHud(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setGameHud(next: GameHudState): void {
  if (
    state.playing === next.playing &&
    state.round === next.round &&
    state.totalRounds === next.totalRounds &&
    state.score === next.score &&
    state.leftLabel === next.leftLabel &&
    state.scoreInCenter === next.scoreInCenter
  ) {
    return;
  }
  state = { ...next };
  for (const listener of listeners) {
    listener();
  }
}
