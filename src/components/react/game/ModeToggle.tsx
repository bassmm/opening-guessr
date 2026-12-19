import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type { Opening, PlayMode } from "../../../types/opening";
import {
  SEGMENTED_CONTROL_CLASS,
  SEGMENTED_CONTROL_ITEM_CLASS,
} from "./segmented-control-classes";

interface ModeToggleProps {
  mode: PlayMode;
  videoUnlocked: boolean;
  current: Opening | null;
  onModeChange: (mode: PlayMode) => void;
}

export default function ModeToggle({
  mode,
  videoUnlocked,
  current,
  onModeChange,
}: ModeToggleProps) {
  return (
    <div className="w-full sm:w-auto">
      <SegmentedControl
        value={mode}
        onValueChange={(next) => {
          if (next) onModeChange(next);
        }}
        aria-label="Clue mode"
        className={SEGMENTED_CONTROL_CLASS}
      >
        <SegmentedControlIndicator className="bg-base-100 rounded-field shadow-sm" />
        <SegmentedControlItem
          value="audio"
          disabled={!current?.audio}
          className={SEGMENTED_CONTROL_ITEM_CLASS}
        >
          <span className="hidden whitespace-nowrap sm:inline">Audio only</span>
          <span className="whitespace-nowrap sm:hidden">Audio</span>
          <span className="whitespace-nowrap text-sm text-base-content/60">
            {videoUnlocked ? "500" : "1000"}
          </span>
          <span className="whitespace-nowrap text-xs text-base-content/70">
            pts
          </span>
        </SegmentedControlItem>
        <SegmentedControlItem
          value="video"
          disabled={!current?.video}
          className={SEGMENTED_CONTROL_ITEM_CLASS}
        >
          {({ checked }) => (
            <>
              <span
                className={`inline-flex items-center ${checked ? "opacity-100" : "opacity-60"}`}
              >
                <i
                  className={
                    videoUnlocked
                      ? "ph ph-lock-open text-primary"
                      : "ph ph-lock text-primary"
                  }
                  aria-hidden="true"
                ></i>
              </span>
              <span className="hidden whitespace-nowrap sm:inline">
                {videoUnlocked ? "Video Unlocked" : "Unlock Video"}
              </span>
              <span className="whitespace-nowrap sm:hidden">Video</span>
              <span className="whitespace-nowrap text-sm text-base-content/60">
                {videoUnlocked ? "500" : "-500"}
              </span>
              <span className="whitespace-nowrap text-xs text-base-content/70">
                pts
              </span>
            </>
          )}
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  );
}
