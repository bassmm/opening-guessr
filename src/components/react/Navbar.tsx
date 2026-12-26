import { useSyncExternalStore } from "react";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
} from "@ui-sdk/react/navigation-menu";
import {
  getGameHudSnapshot,
  getServerGameHudSnapshot,
  subscribeGameHud,
} from "../../scripts/game-hud-store";
import ThemePicker from "./ThemePicker";

const ISLAND_SURFACE =
  "pointer-events-auto bg-base-100/85 backdrop-blur-md border border-base-content/15 shadow-lg rounded-box flex items-center justify-center";
const SIDE_ISLAND = `${ISLAND_SURFACE} min-h-11 w-12 sm:w-36 px-1 sm:px-1.5 py-1`;
const PLAYING_SCORE_ISLAND = `${ISLAND_SURFACE} min-h-11 w-24 sm:w-36 px-2 sm:px-4 py-1.5 text-xs sm:text-base font-semibold whitespace-nowrap`;
const PLAYING_THEME_ISLAND = `${ISLAND_SURFACE} min-h-11 w-24 sm:w-36 px-1 sm:px-1.5 py-1`;
const CENTER_ISLAND = `${ISLAND_SURFACE} min-h-12 sm:min-h-14 min-w-36 sm:min-w-64 px-4 sm:px-6 py-1.5 sm:py-2`;
const PLAYING_CENTER_ISLAND = `${ISLAND_SURFACE} min-h-12 sm:min-h-14 min-w-32 sm:min-w-64 px-3 sm:px-6 py-1.5 sm:py-2`;

interface NavbarProps {
  leftHref?: string;
  leftLabel?: string;
  isHome?: boolean;
}

export default function Navbar({
  leftHref = "/",
  leftLabel = "Back",
  isHome = false,
}: NavbarProps) {
  const hud = useSyncExternalStore(
    subscribeGameHud,
    getGameHudSnapshot,
    getServerGameHudSnapshot
  );

  const isPlaying = isHome && hud.playing;
  const hasCenter = !isHome || isPlaying;

  return (
    <NavigationMenu
      aria-label="Main navigation"
      className="pointer-events-none mx-auto w-full max-w-6xl"
    >
      <NavigationMenuList className="pointer-events-none flex w-full min-h-12 sm:min-h-14 items-center justify-between gap-2 list-none m-0 p-0">
        {isPlaying ? (
          <NavigationMenuItem
            className={PLAYING_SCORE_ISLAND}
            aria-live="polite"
          >
            {hud.leftLabel ? (
              <span>{hud.leftLabel}</span>
            ) : (
              <span>
                Score: <span className="text-primary">{hud.score}</span>
              </span>
            )}
          </NavigationMenuItem>
        ) : isHome ? (
          <NavigationMenuItem className={SIDE_ISLAND}>
            <NavigationMenuLink
              href="/anime/"
              aria-label="Directory"
              title="Directory"
              className="btn btn-ghost btn-sm gap-1.5 w-full justify-center px-0 sm:px-3"
              data-umami-event="browse-directory"
            >
              <NavigationMenuLinkIcon className="inline-flex items-center shrink-0">
                <i className="ph ph-books text-2xl" />
              </NavigationMenuLinkIcon>
              <span className="hidden sm:inline">Directory</span>
            </NavigationMenuLink>
          </NavigationMenuItem>
        ) : (
          <NavigationMenuItem className={SIDE_ISLAND}>
            <NavigationMenuLink
              href={leftHref}
              aria-label={leftLabel}
              title={leftLabel}
              className="btn btn-ghost btn-sm gap-1.5 w-full justify-center px-0 sm:px-1"
            >
              <NavigationMenuLinkIcon className="inline-flex items-center shrink-0">
                <i className="ph ph-arrow-circle-left text-2xl" />
              </NavigationMenuLinkIcon>
              <span className="hidden sm:inline">{leftLabel}</span>
            </NavigationMenuLink>
          </NavigationMenuItem>
        )}

        {hasCenter &&
          (isPlaying ? (
            <NavigationMenuItem className={PLAYING_CENTER_ISLAND}>
              {hud.scoreInCenter ? (
                <span className="text-xl sm:text-2xl font-bold text-shadow-primary text-shadow-xs whitespace-nowrap">
                  Score: <span className="text-primary">{hud.score}</span>
                </span>
              ) : (
                <span className="text-xl sm:text-2xl font-bold text-shadow-primary text-shadow-xs whitespace-nowrap">
                  Round {hud.round}/{hud.totalRounds}
                </span>
              )}
            </NavigationMenuItem>
          ) : (
            <NavigationMenuItem className={CENTER_ISLAND}>
              <NavigationMenuLink
                href="/"
                className="text-xl sm:text-2xl font-bold text-shadow-primary text-shadow-xs whitespace-nowrap"
              >
                Opening Guessr
              </NavigationMenuLink>
            </NavigationMenuItem>
          ))}

        <NavigationMenuItem
          className={isPlaying ? PLAYING_THEME_ISLAND : SIDE_ISLAND}
        >
          <ThemePicker showLabelOnMobile={isPlaying} />
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}
