import { useSyncExternalStore } from "react";
import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";

const THEMES = [
  "light",
  "dark",
  "cupcake",
  "bumblebee",
  "emerald",
  "synthwave",
  "retro",
  "cyberpunk",
  "valentine",
  "halloween",
  "garden",
  "forest",
  "lofi",
  "wireframe",
  "black",
  "dracula",
  "cmyk",
  "autumn",
  "lemonade",
  "night",
  "coffee",
  "dim",
  "nord",
  "sunset",
] as const;

const DEFAULT_THEME = "dracula";
const themeListeners = new Set<() => void>();

function readTheme(): string {
  try {
    return (
      document.documentElement.getAttribute("data-theme") ||
      localStorage.getItem("openingGuessr_theme") ||
      DEFAULT_THEME
    );
  } catch {
    return DEFAULT_THEME;
  }
}

function getThemeServerSnapshot(): string {
  return DEFAULT_THEME;
}

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === "openingGuessr_theme") {
      if (e.newValue) {
        document.documentElement.setAttribute("data-theme", e.newValue);
      }
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    themeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

interface ThemePickerProps {
  showLabelOnMobile?: boolean;
}

export default function ThemePicker({
  showLabelOnMobile = false,
}: ThemePickerProps) {
  const current = useSyncExternalStore(
    subscribeTheme,
    readTheme,
    getThemeServerSnapshot
  );

  const handleThemeChange = (theme: string) => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("openingGuessr_theme", theme);
    } catch {
      // Ignore storage access errors
    }
    for (const listener of themeListeners) {
      listener();
    }
  };

  return (
    <Menu presentation="popover">
      <MenuTrigger
        className={`btn btn-ghost btn-sm w-full justify-center ${
          showLabelOnMobile
            ? "gap-1 sm:gap-1.5 px-1.5 sm:px-3"
            : "gap-1.5 px-0 sm:px-3"
        }`}
        aria-label="Theme selector"
        title="Theme"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
          className={
            showLabelOnMobile ? "size-4 sm:size-5 shrink-0" : "size-5 shrink-0"
          }
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9.53 16.122a3 3 0 0 0-5.78 1.128 2.25 2.25 0 0 1-2.4 2.245 4.5 4.5 0 0 0 8.4-2.245c0-.399-.078-.78-.22-1.128Zm0 0a15.998 15.998 0 0 0 3.388-1.62m-5.043-.025a15.994 15.994 0 0 1 1.622-3.395m3.42 3.42a15.995 15.995 0 0 0 4.764-4.648l3.876-5.814a1.151 1.151 0 0 0-1.597-1.597L14.146 6.32a15.996 15.996 0 0 0-4.649 4.763m3.42 3.42a6.776 6.776 0 0 0-3.42-3.42"
          />
        </svg>
        <span
          className={
            showLabelOnMobile ? "inline text-xs sm:text-sm" : "hidden sm:inline"
          }
        >
          Themes
        </span>
      </MenuTrigger>
      <MenuContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="bg-base-100 rounded-box shadow-xl border border-base-300 max-h-80 overflow-y-auto overflow-x-hidden w-44 p-1.5 z-50 outline-none"
      >
        <MenuRadioGroup
          value={current}
          onValueChange={handleThemeChange}
          className="flex flex-col gap-0.5"
        >
          {THEMES.map((theme) => (
            <MenuRadioItem
              key={theme}
              value={theme}
              className={({ checked, highlighted }) =>
                `flex items-center justify-between gap-2 px-3 py-1.5 rounded-field text-sm cursor-pointer select-none outline-none transition-colors ${
                  checked
                    ? "bg-neutral text-neutral-content font-medium"
                    : highlighted
                      ? "bg-base-200 text-base-content"
                      : "text-base-content hover:bg-base-200"
                }`
              }
            >
              <span>{theme}</span>
              <MenuItemIndicator className="inline-flex items-center shrink-0">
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
              </MenuItemIndicator>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
