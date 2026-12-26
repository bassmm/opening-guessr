import type { Opening, PlayMode } from "../../../types/opening";
import type { MediaType, PlyrInstance } from "../../../hooks/useMediaController";
import PlyrMedia from "./PlyrMedia";

interface MediaPlayerProps {
  answered: boolean;
  mode: PlayMode;
  videoUnlocked: boolean;
  fullOpening: boolean;
  current: Opening | null;
  pointsAudio: number;
  pointsVideo: number;
  currentPoints?: number;
  playersReady: { audio: boolean; video: boolean };
  mediaStuck: boolean;
  onRetryMedia: () => void;
  onOpenFullOpening: () => void;
  onElementAttached: (type: MediaType, el: HTMLMediaElement | null) => void;
  onPlayerReady: (type: MediaType, el: HTMLMediaElement, player: PlyrInstance) => void;
  onPlayerDestroy: (type: MediaType, player: PlyrInstance | null) => void;
  onLoadedMetadata: (type: MediaType) => void;
  onPlay: (type: MediaType) => void;
  onPlaying: (type: MediaType) => void;
  onPause: (type: MediaType) => void;
  onWaitingOrStalled: (type: MediaType) => void;
  onError: (type: MediaType) => void;
  onPlayerClick: (type: MediaType, event: MouseEvent) => void;
  clampSeek: (el: HTMLVideoElement) => void;
  stopAtEnd: (el: HTMLVideoElement) => void;
  restartIfNearEnd: (el: HTMLVideoElement) => void;
}

export default function MediaPlayer({
  answered,
  mode,
  videoUnlocked,
  fullOpening,
  current,
  pointsAudio,
  pointsVideo,
  currentPoints,
  playersReady,
  mediaStuck,
  onRetryMedia,
  onOpenFullOpening,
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
}: MediaPlayerProps) {
  const showAudio = mode === "audio" && !fullOpening;
  const showVideo = mode === "video" || fullOpening;
  const activePts = currentPoints ?? (videoUnlocked ? pointsVideo : pointsAudio);

  return (
    <>
      {!answered && (
        <div className="text-center text-sm opacity-50 w-full">
          <span>
            {mode === "audio"
              ? `Listen to the opening (${activePts} pts)`
              : `Watch the blurred opening (${activePts} pts)`}
          </span>
        </div>
      )}

      <div className="w-full">
        <div className="relative rounded-box" hidden={!showAudio}>
          {!playersReady.audio && mode === "audio" && (
            <div className="skeleton p-8 absolute inset-0 rounded-box" />
          )}
          <PlyrMedia
            type="audio"
            initialSrc={current?.audio ?? null}
            onElementAttached={onElementAttached}
            onPlayerReady={onPlayerReady}
            onPlayerDestroy={onPlayerDestroy}
            onLoadedMetadata={onLoadedMetadata}
            onPlay={onPlay}
            onPlaying={onPlaying}
            onPause={onPause}
            onWaitingOrStalled={onWaitingOrStalled}
            onError={onError}
            onPlayerClick={onPlayerClick}
          />
        </div>

        <div
          className={`grid transition-[grid-template-rows] duration-200 ease-out overflow-hidden ${
            showVideo ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          }`}
        >
          <div className="min-h-0">
            <div className="relative rounded-box aspect-video" hidden={!showVideo}>
              {!playersReady.video && showVideo && (
                <div className="skeleton absolute inset-0 rounded-box" />
              )}
              <PlyrMedia
                type="video"
                initialClip={true}
                blurred={!answered && !fullOpening}
                wrapperClassName="w-full h-full"
                onElementAttached={onElementAttached}
                onPlayerReady={onPlayerReady}
                onPlayerDestroy={onPlayerDestroy}
                onLoadedMetadata={onLoadedMetadata}
                onPlay={onPlay}
                onPlaying={onPlaying}
                onPause={onPause}
                onWaitingOrStalled={onWaitingOrStalled}
                onError={onError}
                onPlayerClick={onPlayerClick}
                clampSeek={clampSeek}
                stopAtEnd={stopAtEnd}
                restartIfNearEnd={restartIfNearEnd}
              />
            </div>
          </div>
        </div>

        {mediaStuck && (
          <div
            className="alert alert-warning alert-soft alert-horizontal mt-2 text-sm flex justify-between items-center"
            role="status"
          >
            <span>
              {showAudio ? "Audio" : "Video"} not playing?
            </span>
            <button
              className="btn btn-sm btn-warning"
              type="button"
              onClick={onRetryMedia}
            >
              Refresh
            </button>
          </div>
        )}

        {mode === "video" && !fullOpening && (
          <p className="text-base opacity-50 text-center mt-2">
            Video starts at 25s and stops at 65s
          </p>
        )}

        {answered && !fullOpening && (
          <div className="flex justify-center mt-3">
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={onOpenFullOpening}
            >
              <i className="ph ph-play-circle text-lg" aria-hidden="true"></i>
              Watch full opening
            </button>
          </div>
        )}
      </div>
    </>
  );
}
