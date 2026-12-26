import { useCallback, useRef } from "react";
import { destroyPlyr, initPlyr } from "../../../scripts/plyr.js";
import type { MediaType, PlyrInstance } from "../../../hooks/useMediaController";

interface PlyrMediaProps {
  type: MediaType;
  initialSrc?: string | null;
  initialClip?: boolean;
  preload?: "none" | "metadata" | "auto";
  blurred?: boolean;
  wrapperClassName?: string;
  onElementAttached?: (type: MediaType, el: HTMLMediaElement | null) => void;
  onPlayerReady?: (type: MediaType, el: HTMLMediaElement, player: PlyrInstance) => void;
  onPlayerDestroy?: (type: MediaType, player: PlyrInstance | null) => void;
  onLoadedMetadata?: (type: MediaType) => void;
  onPlay?: (type: MediaType) => void;
  onPlaying?: (type: MediaType) => void;
  onPause?: (type: MediaType) => void;
  onWaitingOrStalled?: (type: MediaType) => void;
  onError?: (type: MediaType) => void;
  onPlayerClick?: (type: MediaType, event: MouseEvent) => void;
  clampSeek?: (el: HTMLVideoElement) => void;
  stopAtEnd?: (el: HTMLVideoElement) => void;
  restartIfNearEnd?: (el: HTMLVideoElement) => void;
}

export default function PlyrMedia({
  type,
  initialSrc = null,
  initialClip = false,
  preload,
  blurred = false,
  wrapperClassName = "w-full",
  onElementAttached,
  onPlayerReady,
  onPlayerDestroy,
  onLoadedMetadata,
  onPlay,
  onPlaying,
  onPause,
  onWaitingOrStalled,
  onError,
  onPlayerClick,
  clampSeek,
  stopAtEnd,
  restartIfNearEnd,
}: PlyrMediaProps) {
  const initialSrcRef = useRef(initialSrc);
  initialSrcRef.current = initialSrc;
  const initialClipRef = useRef(initialClip);
  initialClipRef.current = initialClip;
  const preloadRef = useRef(preload);
  preloadRef.current = preload;

  const callbacksRef = useRef({
    onElementAttached,
    onPlayerReady,
    onPlayerDestroy,
    onLoadedMetadata,
    onPlay,
    onPlaying,
    onPause,
    onWaitingOrStalled,
    onError,
    onPlayerClick,
    clampSeek,
    stopAtEnd,
    restartIfNearEnd,
  });
  callbacksRef.current = {
    onElementAttached,
    onPlayerReady,
    onPlayerDestroy,
    onLoadedMetadata,
    onPlay,
    onPlaying,
    onPause,
    onWaitingOrStalled,
    onError,
    onPlayerClick,
    clampSeek,
    stopAtEnd,
    restartIfNearEnd,
  };

  const hostRefCallback = useCallback(
    (host: HTMLDivElement | null) => {
      if (!host) return;
      let cancelled = false;
      let player: PlyrInstance | null = null;
      const ac = new AbortController();
      const { signal } = ac;

      const el = document.createElement(type);
      el.controls = true;
      el.preload = preloadRef.current ?? (type === "video" && initialClipRef.current ? "metadata" : "auto");
      el.className = type === "video" ? "w-full object-contain" : "w-full";

      if (type === "video") {
        const video = el as HTMLVideoElement;
        video.playsInline = true;
        video.disablePictureInPicture = true;
      }

      if (initialSrcRef.current) {
        el.setAttribute("src", initialSrcRef.current);
      }

      host.replaceChildren(el);
      callbacksRef.current.onElementAttached?.(type, el);

      el.addEventListener(
        "loadedmetadata",
        () => callbacksRef.current.onLoadedMetadata?.(type),
        { signal }
      );
      el.addEventListener(
        "play",
        () => {
          if (type === "video") {
            callbacksRef.current.restartIfNearEnd?.(el as HTMLVideoElement);
          }
          callbacksRef.current.onPlay?.(type);
        },
        { signal }
      );
      el.addEventListener(
        "playing",
        () => callbacksRef.current.onPlaying?.(type),
        { signal }
      );
      el.addEventListener(
        "pause",
        () => callbacksRef.current.onPause?.(type),
        { signal }
      );
      el.addEventListener(
        "waiting",
        () => callbacksRef.current.onWaitingOrStalled?.(type),
        { signal }
      );
      el.addEventListener(
        "stalled",
        () => callbacksRef.current.onWaitingOrStalled?.(type),
        { signal }
      );
      el.addEventListener(
        "error",
        () => callbacksRef.current.onError?.(type),
        { signal }
      );

      if (type === "video") {
        el.addEventListener(
          "seeking",
          () => callbacksRef.current.clampSeek?.(el as HTMLVideoElement),
          { signal }
        );
        el.addEventListener(
          "timeupdate",
          () => callbacksRef.current.stopAtEnd?.(el as HTMLVideoElement),
          { signal }
        );
      }

      host.addEventListener(
        "click",
        (event) => callbacksRef.current.onPlayerClick?.(type, event),
        { signal }
      );

      initPlyr(el, type, { clip: type === "video" && initialClipRef.current }).then(
        (instance: PlyrInstance | null) => {
          if (!instance) return;
          if (cancelled || !el.isConnected) {
            destroyPlyr(instance);
            return;
          }
          player = instance;
          callbacksRef.current.onPlayerReady?.(type, el, instance);
        }
      );

      return () => {
        cancelled = true;
        ac.abort();
        const activePlayer = player;
        player = null;
        el.pause();
        destroyPlyr(activePlayer);
        callbacksRef.current.onPlayerDestroy?.(type, activePlayer);
        callbacksRef.current.onElementAttached?.(type, null);
        host.replaceChildren();
      };
    },
    [type]
  );

  return (
    <div
      ref={hostRefCallback}
      className={`${wrapperClassName}${type === "video" && blurred ? " [&_video]:blur-[9px]" : ""}`}
    />
  );
}
