// Shared Plyr player setup for the game and the anime detail page.
// Plyr and its CSS are loaded lazily so they never block initial page load.
// The CSS is injected via a ?url import because Astro hoists regular CSS
// imports (even dynamic ones) into a render-blocking <link> in the page head.
import plyrCssUrl from "plyr/dist/plyr.css?url";
import { clipPercents } from "./media-recovery.js";

let plyrCssPromise = null;

function loadPlyrCss() {
  plyrCssPromise ??= new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = plyrCssUrl;
    link.onload = resolve;
    document.head.appendChild(link);
  });
  return plyrCssPromise;
}

export function preloadPlyr() {
  import("plyr");
  loadPlyrCss();
}

export const CLIP_START = 25;
export const CLIP_END = 65;

export function destroyPlyr(player) {
  if (!player) return;
  player._detach?.();
  if (player.ready) player.destroy();
}

export function initPlyr(el, type, { clip = true } = {}) {
  if (!el) return Promise.resolve(null);
  if (el.plyr) {
    if (type === "video") el.plyr.setClip?.(clip);
    return Promise.resolve(el.plyr);
  }
  if (el._plyrInit) return el._plyrInit;

  el.style.opacity = "0";
  const init = Promise.all([loadPlyrCss(), import("plyr")])
    .then(([, { default: Plyr }]) => {
      el.style.opacity = "";
      if (!el.isConnected) return null;
      if (el.plyr) {
        if (type === "video") el.plyr.setClip?.(clip);
        return el.plyr;
      }

      const player = new Plyr(el, {
        controls: [
          "play-large",
          "play",
          "progress",
          "current-time",
          "mute",
          "volume",
          "fullscreen",
        ],
      });
      // Plyr clones the media element into elements.original for destroy().
      // Clear its src/preload synchronously so the detached clone never fires a
      // duplicate ghost fetch to the media CDN.
      const original = player.elements?.original;
      if (original) {
        original.removeAttribute("src");
        original.preload = "none";
        original.load();
      }

      let clipEnabled = Boolean(clip) && type === "video";

      const applyClipBar = () => {
        const pcts = clipEnabled
          ? clipPercents(el.duration, CLIP_START, CLIP_END)
          : null;
        player.elements?.container?.classList.toggle("plyr--clip", Boolean(pcts));
        for (const target of [player.elements?.container, player.elements?.progress]) {
          if (!target) continue;
          if (pcts) {
            target.style.setProperty("--min-percent", pcts.min + "%");
            target.style.setProperty("--max-percent", pcts.max + "%");
          } else {
            target.style.removeProperty("--min-percent");
            target.style.removeProperty("--max-percent");
          }
        }
      };

      const clearLoading = () => {
        clearTimeout(player.timers?.loading);
        player.elements?.container?.classList.remove(player.config.classNames.loading);
      };

      const onEmptied = () => {
        clearLoading();
        const buffer = player.elements?.display?.buffer;
        if (buffer) buffer.value = 0;
        const seek = player.elements?.inputs?.seek;
        if (seek) {
          seek.value = 0;
          seek.style.setProperty("--value", "0%");
        }
        if (type === "video") applyClipBar();
      };

      player.setClip = (enabled) => {
        clipEnabled = Boolean(enabled) && type === "video";
        applyClipBar();
      };

      el.addEventListener("emptied", onEmptied);
      el.addEventListener("error", clearLoading);
      if (type === "video") {
        el.addEventListener("loadedmetadata", applyClipBar);
        el.addEventListener("durationchange", applyClipBar);
        player.on("ready", applyClipBar);
        if (el.readyState >= 1) applyClipBar();
      }

      player._detach = () => {
        el.removeEventListener("emptied", onEmptied);
        el.removeEventListener("error", clearLoading);
        if (type === "video") {
          el.removeEventListener("loadedmetadata", applyClipBar);
          el.removeEventListener("durationchange", applyClipBar);
          if (player.elements?.container) player.off?.("ready", applyClipBar);
        }
      };

      return player;
    })
    .catch((err) => {
      el.style.opacity = "";
      throw err;
    })
    .finally(() => {
      delete el._plyrInit;
    });

  el._plyrInit = init;
  return init;
}
