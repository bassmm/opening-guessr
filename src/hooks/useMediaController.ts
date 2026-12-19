import { useCallback, useRef, useState } from "react";
import type { GameScreen, Opening, PlayMode } from "../types/opening";
import { CLIP_END, CLIP_START } from "../scripts/plyr.js";
import {
  checkStuckState,
  nextRetryDelay,
  STUCK_CHECK_INTERVAL_MS,
} from "../scripts/media-recovery.js";
import { trackEvent } from "../scripts/analytics.js";

export type MediaType = "audio" | "video";

export interface PlyrInstance {
  ready?: boolean;
  setClip?: (enabled: boolean) => void;
  _detach?: () => void;
  destroy?: () => void;
}

interface MediaInternalState {
  attempts: number;
  timer: number | null;
  wantPlay: boolean;
  pendingSeek: number | null;
  clipPositioned: boolean;
}

function freshMediaState(): MediaInternalState {
  return {
    attempts: 0,
    timer: null,
    wantPlay: false,
    pendingSeek: null,
    clipPositioned: false,
  };
}

interface UseMediaControllerArgs {
  screen: GameScreen;
  mode: PlayMode;
  fullOpening: boolean;
  current: Opening | null;
}

export function useMediaController({
  screen,
  mode,
  fullOpening,
  current,
}: UseMediaControllerArgs) {
  const [playersReady, setPlayersReady] = useState<{ audio: boolean; video: boolean }>({
    audio: false,
    video: false,
  });
  const [mediaStuck, setMediaStuck] = useState(false);

  const screenRef = useRef(screen);
  screenRef.current = screen;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const fullOpeningRef = useRef(fullOpening);
  fullOpeningRef.current = fullOpening;
  const currentRef = useRef(current);
  currentRef.current = current;

  const mediaEpochRef = useRef(0);
  const elementsRef = useRef<{ audio: HTMLMediaElement | null; video: HTMLMediaElement | null }>({
    audio: null,
    video: null,
  });
  const playersRef = useRef<{ audio: PlyrInstance | null; video: PlyrInstance | null }>({
    audio: null,
    video: null,
  });
  const mediaStateRef = useRef<{ audio: MediaInternalState; video: MediaInternalState }>({
    audio: freshMediaState(),
    video: freshMediaState(),
  });
  const stuckTimerRef = useRef<number | null>(null);
  const stuckSnapshotRef = useRef<string | null>(null);
  const stalledChecksRef = useRef(0);
  const prefetchElRef = useRef<HTMLAudioElement | null>(null);

  const activeMediaType = useCallback((): MediaType => {
    return fullOpeningRef.current || modeRef.current === "video" ? "video" : "audio";
  }, []);

  const mediaUrl = useCallback((type: MediaType): string | null => {
    return type === "video"
      ? currentRef.current?.video ?? null
      : currentRef.current?.audio ?? null;
  }, []);

  const clearStuck = useCallback(() => {
    if (stuckTimerRef.current !== null) {
      window.clearTimeout(stuckTimerRef.current);
      stuckTimerRef.current = null;
    }
    stuckSnapshotRef.current = null;
    stalledChecksRef.current = 0;
    setMediaStuck(false);
  }, []);

  const mediaSnapshot = (el: HTMLMediaElement): string => {
    let bufferedEnd = 0;
    try {
      if (el.buffered.length) {
        bufferedEnd = el.buffered.end(el.buffered.length - 1);
      }
    } catch {
      // Ignore buffered range access errors
    }
    return `${bufferedEnd.toFixed(2)}@${el.currentTime.toFixed(2)}`;
  };

  const armStuckCheckRef = useRef<(type: MediaType) => void>(() => {});

  const onStuckCheck = useCallback(
    (type: MediaType) => {
      if (screenRef.current !== "playing" || type !== activeMediaType()) {
        clearStuck();
        return;
      }
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el || !state) {
        clearStuck();
        return;
      }
      const snapshot = mediaSnapshot(el);
      const progressed =
        stuckSnapshotRef.current !== null && stuckSnapshotRef.current !== snapshot;
      stuckSnapshotRef.current = snapshot;
      const verdict = checkStuckState({
        error: el.error,
        wanted: !el.paused || Boolean(state.wantPlay),
        readyState: el.readyState,
        progressed,
        stalledChecks: stalledChecksRef.current,
      });
      if (verdict === "defer") return;
      if (verdict === "idle") {
        clearStuck();
        return;
      }
      if (verdict === "progress") {
        stalledChecksRef.current = 0;
        armStuckCheckRef.current(type);
        return;
      }
      if (verdict === "wait") {
        stalledChecksRef.current += 1;
        armStuckCheckRef.current(type);
        return;
      }
      setMediaStuck(true);
    },
    [activeMediaType, clearStuck]
  );

  const armStuckCheck = useCallback(
    (type: MediaType) => {
      if (screenRef.current !== "playing" || type !== activeMediaType()) return;
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el || el.error || !state) return;
      const wanted = !el.paused || state.wantPlay;
      if (!wanted || stuckTimerRef.current !== null) return;
      if (stuckSnapshotRef.current === null) {
        stuckSnapshotRef.current = mediaSnapshot(el);
        stalledChecksRef.current = 0;
      }
      const epoch = mediaEpochRef.current;
      stuckTimerRef.current = window.setTimeout(() => {
        stuckTimerRef.current = null;
        if (epoch !== mediaEpochRef.current) return;
        onStuckCheck(type);
      }, STUCK_CHECK_INTERVAL_MS);
    },
    [activeMediaType, onStuckCheck]
  );

  armStuckCheckRef.current = armStuckCheck;

  const reloadMedia = useCallback(
    (type: MediaType) => {
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el || !state) return;
      if (type === "video" && !fullOpeningRef.current) {
        state.clipPositioned = false;
      }
      el.preload = type === "video" && !fullOpeningRef.current ? "metadata" : "auto";
      el.load();
      if (type === activeMediaType() && state.wantPlay) {
        armStuckCheck(type);
      }
    },
    [activeMediaType, armStuckCheck]
  );

  const onMediaLoadedMetadata = useCallback(
    (type: MediaType) => {
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el || !state) return;
      if (type === "video" && !fullOpeningRef.current && !state.clipPositioned) {
        state.clipPositioned = true;
        el.preload = "auto";
        const dur = el.duration;
        const start = Number.isFinite(dur) ? Math.min(CLIP_START, dur) : CLIP_START;
        const end = Number.isFinite(dur) ? Math.min(CLIP_END, dur) : CLIP_END;
        if (el.currentTime < start || el.currentTime > end) {
          try {
            el.currentTime = start;
          } catch {
            // Ignore seek errors before ready
          }
        }
      } else if (state.pendingSeek != null) {
        const dur = el.duration;
        const target = Number.isFinite(dur)
          ? Math.min(state.pendingSeek, dur)
          : state.pendingSeek;
        state.pendingSeek = null;
        try {
          el.currentTime = target;
        } catch {
          // Ignore seek errors before ready
        }
      }
      if (type === activeMediaType() && state.wantPlay && el.paused) {
        el.play().catch(() => {});
      }
    },
    [activeMediaType]
  );

  const onMediaPlay = useCallback(
    (type: MediaType) => {
      const state = mediaStateRef.current[type];
      if (!state) return;
      state.wantPlay = true;
      if (type === activeMediaType()) {
        armStuckCheck(type);
      }
    },
    [activeMediaType, armStuckCheck]
  );

  const onMediaPlaying = useCallback(
    (type: MediaType) => {
      const state = mediaStateRef.current[type];
      if (state) {
        state.attempts = 0;
        state.pendingSeek = null;
      }
      if (type === activeMediaType()) {
        clearStuck();
      }
    },
    [activeMediaType, clearStuck]
  );

  const onMediaPause = useCallback(
    (type: MediaType) => {
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el || el.error || !state) return;
      state.wantPlay = false;
      if (type === activeMediaType()) {
        clearStuck();
      }
    },
    [activeMediaType, clearStuck]
  );

  const onPlayerClick = useCallback(
    (type: MediaType, event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.('[data-plyr="play"], .plyr__video-wrapper')) return;
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el?.error || !state) return;
      state.wantPlay = true;
      if (state.timer === null) {
        state.attempts = 0;
        clearStuck();
        reloadMedia(type);
      }
    },
    [clearStuck, reloadMedia]
  );

  const onMediaError = useCallback(
    (type: MediaType) => {
      if (screenRef.current !== "playing") return;
      if (type !== activeMediaType()) return;
      const el = elementsRef.current[type];
      const state = mediaStateRef.current[type];
      if (!el || !el.error || !state) return;
      if (!el.getAttribute("src") || !mediaUrl(type)) return;
      if (state.timer !== null) return;

      if (
        fullOpeningRef.current &&
        state.pendingSeek == null &&
        Number.isFinite(el.currentTime) &&
        el.currentTime > 0
      ) {
        state.pendingSeek = el.currentTime;
      }

      const delay = nextRetryDelay(state.attempts);
      if (delay === null) {
        trackEvent("media-giveup", {
          type: type === "video" && fullOpeningRef.current ? "full-video" : type,
        });
        setMediaStuck(true);
        return;
      }

      state.attempts += 1;
      const epoch = mediaEpochRef.current;
      state.timer = window.setTimeout(() => {
        state.timer = null;
        if (epoch !== mediaEpochRef.current || screenRef.current !== "playing") return;
        reloadMedia(type);
      }, delay);
    },
    [activeMediaType, mediaUrl, reloadMedia]
  );

  const retryMedia = useCallback(() => {
    const type = activeMediaType();
    const el = elementsRef.current[type];
    const state = mediaStateRef.current[type];
    if (!el || !state) return;
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
    state.attempts = 0;
    state.wantPlay = true;
    if (
      fullOpeningRef.current &&
      state.pendingSeek == null &&
      Number.isFinite(el.currentTime) &&
      el.currentTime > 0
    ) {
      state.pendingSeek = el.currentTime;
    }
    clearStuck();
    reloadMedia(type);
  }, [activeMediaType, clearStuck, reloadMedia]);

  const clampSeek = useCallback((el: HTMLVideoElement) => {
    if (fullOpeningRef.current || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const start = Math.min(CLIP_START, el.duration);
    const end = Math.min(CLIP_END, el.duration);
    if (el.currentTime < start || el.currentTime > end) {
      el.currentTime = Math.min(Math.max(el.currentTime, start), end);
    }
  }, []);

  const stopAtEnd = useCallback((el: HTMLVideoElement) => {
    if (fullOpeningRef.current) return;
    if (el.currentTime >= CLIP_END) el.pause();
  }, []);

  const restartIfNearEnd = useCallback((el: HTMLVideoElement) => {
    if (fullOpeningRef.current) return;
    if (el.currentTime >= CLIP_END - 2) {
      el.currentTime = Math.min(CLIP_START, el.duration || CLIP_START);
    }
  }, []);

  const onPlayerReady = useCallback(
    (type: MediaType, el: HTMLMediaElement, player: PlyrInstance) => {
      elementsRef.current[type] = el;
      playersRef.current[type] = player;
      setPlayersReady((prev) => (prev[type] ? prev : { ...prev, [type]: true }));
      if (type === "video") {
        player.setClip?.(!fullOpeningRef.current);
        if (el.readyState >= 1 && !fullOpeningRef.current && !mediaStateRef.current.video.clipPositioned) {
          onMediaLoadedMetadata("video");
        }
      }
    },
    [onMediaLoadedMetadata]
  );

  const onElementAttached = useCallback((type: MediaType, el: HTMLMediaElement | null) => {
    elementsRef.current[type] = el;
  }, []);

  const onPlayerDestroy = useCallback((type: MediaType, player: PlyrInstance | null) => {
    if (playersRef.current[type] === player) {
      playersRef.current[type] = null;
    }
    setPlayersReady((prev) => (prev[type] ? { ...prev, [type]: false } : prev));
  }, []);

  const resetRoundMedia = useCallback(
    (nextOpening?: Opening | null) => {
      fullOpeningRef.current = false;
      modeRef.current = "audio";
      currentRef.current = nextOpening ?? null;
      clearStuck();
      mediaEpochRef.current += 1;
      for (const type of ["audio", "video"] as const) {
        const existing = mediaStateRef.current[type];
        if (existing?.timer !== null) {
          window.clearTimeout(existing.timer);
        }
        mediaStateRef.current[type] = freshMediaState();
        const el = elementsRef.current[type];
        if (!el) continue;
        el.pause();
        if (type === "video") {
          if (el.hasAttribute("src")) {
            el.removeAttribute("src");
            el.load();
          }
          el.preload = "metadata";
        } else {
          el.preload = "auto";
          const audioUrl = nextOpening?.audio ?? null;
          if (audioUrl) {
            if (el.getAttribute("src") !== audioUrl) {
              el.setAttribute("src", audioUrl);
            }
          } else if (el.hasAttribute("src")) {
            el.removeAttribute("src");
            el.load();
          }
        }
      }
      playersRef.current.video?.setClip?.(true);
    },
    [clearStuck]
  );

  const teardownPlayers = useCallback(() => {
    clearStuck();
    mediaEpochRef.current += 1;
    for (const type of ["audio", "video"] as const) {
      const existing = mediaStateRef.current[type];
      if (existing?.timer !== null) {
        window.clearTimeout(existing.timer);
      }
      mediaStateRef.current[type] = freshMediaState();
      elementsRef.current[type]?.pause();
    }
    setPlayersReady({ audio: false, video: false });
  }, [clearStuck]);

  const startFullOpeningPlayback = useCallback(() => {
    const url = mediaUrl("video");
    if (!url) return;
    fullOpeningRef.current = true;
    clearStuck();
    elementsRef.current.audio?.pause();
    const video = elementsRef.current.video;
    const state = mediaStateRef.current.video;
    if (!video || !state) return;
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
    state.attempts = 0;
    state.wantPlay = true;
    state.pendingSeek = 0;
    video.preload = "auto";
    playersRef.current.video?.setClip?.(false);
    if (video.getAttribute("src") !== url) {
      video.setAttribute("src", url);
      video.play().catch(() => {});
      armStuckCheck("video");
    } else if (video.error || (video.readyState === 0 && video.networkState !== 2)) {
      video.load();
      armStuckCheck("video");
    } else if (video.readyState >= 1) {
      state.pendingSeek = null;
      video.currentTime = 0;
      video.play().catch(() => {});
    } else {
      armStuckCheck("video");
    }
  }, [armStuckCheck, clearStuck, mediaUrl]);

  const prefetchNext = useCallback((nextOpening: Opening | undefined) => {
    try {
      if (!nextOpening?.audio) return;
      if (!prefetchElRef.current) {
        prefetchElRef.current = new Audio();
        prefetchElRef.current.preload = "auto";
      }
      if (prefetchElRef.current.src !== nextOpening.audio) {
        prefetchElRef.current.src = nextOpening.audio;
      }
    } catch {
      // Ignore audio prefetch errors
    }
  }, []);

  const switchMode = useCallback(
    (prevMode: PlayMode, nextMode: PlayMode, opening: Opening | null) => {
      if (
        prevMode === nextMode ||
        screenRef.current !== "playing" ||
        fullOpeningRef.current
      ) {
        return;
      }
      modeRef.current = nextMode;
      elementsRef.current[prevMode]?.pause();
      clearStuck();

      if (nextMode === "video") {
        const videoEl = elementsRef.current.video;
        const videoUrl = opening?.video ?? null;
        if (videoEl && videoUrl && videoEl.getAttribute("src") !== videoUrl) {
          videoEl.setAttribute("src", videoUrl);
        }
      }

      const target: MediaType = nextMode === "video" ? "video" : "audio";
      const el = elementsRef.current[target];
      const state = mediaStateRef.current[target];
      const targetUrl =
        target === "video" ? (opening?.video ?? null) : (opening?.audio ?? null);
      if (el?.error && state && targetUrl && el.getAttribute("src") === targetUrl) {
        if (state.timer !== null) {
          window.clearTimeout(state.timer);
          state.timer = null;
        }
        state.attempts = 0;
        reloadMedia(target);
      }
    },
    [clearStuck, reloadMedia]
  );

  const containerRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    return () => {
      if (stuckTimerRef.current !== null) {
        window.clearTimeout(stuckTimerRef.current);
        stuckTimerRef.current = null;
      }
      for (const type of ["audio", "video"] as const) {
        const timer = mediaStateRef.current[type].timer;
        if (timer !== null) {
          window.clearTimeout(timer);
          mediaStateRef.current[type].timer = null;
        }
      }
      if (prefetchElRef.current) {
        prefetchElRef.current.pause();
        prefetchElRef.current.removeAttribute("src");
        prefetchElRef.current = null;
      }
    };
  }, []);

  return {
    containerRef,
    playersReady,
    mediaStuck,
    onElementAttached,
    onPlayerReady,
    onPlayerDestroy,
    onMediaLoadedMetadata,
    onMediaPlay,
    onMediaPlaying,
    onMediaPause,
    onMediaError,
    onPlayerClick,
    armStuckCheck,
    clampSeek,
    stopAtEnd,
    restartIfNearEnd,
    resetRoundMedia,
    switchMode,
    teardownPlayers,
    retryMedia,
    startFullOpeningPlayback,
    prefetchNext,
  };
}
