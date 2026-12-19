import { useSyncExternalStore } from "react";
import {
  getGameHudSnapshot,
  getServerGameHudSnapshot,
  subscribeGameHud,
} from "../../scripts/game-hud-store";
import ThemePicker from "./ThemePicker";

const ISLAND_SURFACE =
  "pointer-events-auto bg-base-100/85 backdrop-blur-md border border-base-content/15 shadow-lg rounded-box flex items-center justify-center";

export function HomeNavLeft() {
  const hud = useSyncExternalStore(
    subscribeGameHud,
    getGameHudSnapshot,
    getServerGameHudSnapshot,
  );

  if (hud.playing) {
    return (
      <div
        className={`${ISLAND_SURFACE} min-h-11 w-24 sm:w-36 px-2 sm:px-4 py-1.5 text-xs sm:text-base font-semibold whitespace-nowrap`}
        aria-live="polite"
      >
        <span>
          Score: <span className="text-primary">{hud.score}</span>
        </span>
      </div>
    );
  }

  return (
    <div
      className={`${ISLAND_SURFACE} min-h-11 w-12 sm:w-36 px-1 sm:px-1.5 py-1`}
    >
      <a
        href="/anime/"
        aria-label="Directory"
        title="Directory"
        className="btn btn-ghost btn-sm gap-1.5 w-full justify-center px-0 sm:px-3"
        data-umami-event="browse-directory"
      >
        <i className="ph ph-books text-2xl shrink-0" aria-hidden="true"></i>
        <span className="hidden sm:inline">Directory</span>
      </a>
    </div>
  );
}

export function HomeNavCenter() {
  const hud = useSyncExternalStore(
    subscribeGameHud,
    getGameHudSnapshot,
    getServerGameHudSnapshot,
  );

  if (!hud.playing) {
    return null;
  }

  return (
    <div
      className={`${ISLAND_SURFACE} min-h-12 sm:min-h-14 min-w-32 sm:min-w-64 px-3 sm:px-6 py-1.5 sm:py-2`}
    >
      <span className="text-xl sm:text-2xl font-bold text-shadow-primary text-shadow-xs whitespace-nowrap">
        Round {hud.round}/{hud.totalRounds}
      </span>
    </div>
  );
}

export function HomeNavRight() {
  const hud = useSyncExternalStore(
    subscribeGameHud,
    getGameHudSnapshot,
    getServerGameHudSnapshot,
  );

  return (
    <div
      className={`${ISLAND_SURFACE} min-h-11 ${
        hud.playing ? "w-24 sm:w-36" : "w-12 sm:w-36"
      } px-1 sm:px-1.5 py-1`}
    >
      <ThemePicker showLabelOnMobile={hud.playing} />
    </div>
  );
}
