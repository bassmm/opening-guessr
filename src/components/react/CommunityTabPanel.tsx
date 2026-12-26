import { useCallback, useRef, useState } from "react";
import type { CommunityDailyRecord } from "../../types/opening";
import type { CommunityDayItem } from "../../hooks/useCommunityDaily";
import CommunityDayPanel from "./CommunityDayPanel";

interface ExitingCard {
  day: CommunityDayItem;
  record: CommunityDailyRecord | null;
  direction: 1 | -1;
  key: number;
}

// Must match w-20 (80px) + gap-1.5 (6px) in the scroll-wheel track below.
const WHEEL_STEP = 86;

interface CommunityTabPanelProps {
  days: CommunityDayItem[];
  records: Record<string, CommunityDailyRecord>;
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
  queueCount: number;
  todayDate: string | null;
  hasLoaded: boolean;
  countdown: string;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onPlayDay: (day: CommunityDayItem) => void;
  playLoading: boolean;
}

export default function CommunityTabPanel({
  days,
  records,
  selectedDate,
  onSelectDate,
  queueCount,
  todayDate,
  hasLoaded,
  countdown,
  loading,
  error,
  onRetry,
  onPlayDay,
  playLoading,
}: CommunityTabPanelProps) {
  const selectedIdx = selectedDate
    ? Math.max(
        0,
        days.findIndex((d) => d.date === selectedDate)
      )
    : Math.max(0, days.length - 1);

  const [isDragging, setIsDragging] = useState(false);
  const [isSettled, setIsSettled] = useState(true);
  const [exiting, setExiting] = useState<ExitingCard | null>(null);
  const [enterDirection, setEnterDirection] = useState<1 | -1 | 0>(0);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef({
    active: false,
    wasDragged: false,
    startX: 0,
    startScroll: 0,
  });
  const scrollSettleTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const exitKeyRef = useRef(0);
  const didInitialScrollRef = useRef(false);
  const selectedIdxRef = useRef(selectedIdx);
  selectedIdxRef.current = selectedIdx;
  const daysLengthRef = useRef(days.length);
  daysLengthRef.current = days.length;

  const commitIndex = useCallback(
    (rawIdx: number, { scroll = true, smooth = true } = {}) => {
      if (!days.length) return;
      const nextIdx = Math.max(0, Math.min(days.length - 1, rawIdx));
      if (scroll && trackRef.current) {
        trackRef.current.scrollTo({
          left: nextIdx * WHEEL_STEP,
          behavior: smooth ? "smooth" : "instant",
        });
      }
      const prevIdx = selectedIdxRef.current;
      setIsSettled(true);
      if (nextIdx === prevIdx) return;

      const direction: 1 | -1 = nextIdx > prevIdx ? 1 : -1;
      const prevDay = days[prevIdx];
      if (prevDay) {
        exitKeyRef.current += 1;
        setExiting({
          day: prevDay,
          record: records[prevDay.date] ?? null,
          direction,
          key: exitKeyRef.current,
        });
        if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = window.setTimeout(() => {
          setExiting(null);
          exitTimerRef.current = null;
        }, 250);
      }

      setEnterDirection(direction);
      const nextDay = days[nextIdx];
      if (nextDay) {
        onSelectDate(nextDay.date);
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.set("mode", "community");
          url.searchParams.set("date", nextDay.date);
          window.history.replaceState({}, "", url.pathname + url.search);
        }
      }
    },
    [days, records, onSelectDate]
  );

  const commitIndexRef = useRef(commitIndex);
  commitIndexRef.current = commitIndex;

  const rootRefCallback = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  // Snap on first mount and settle after native touch swipe momentum completes.
  const trackRefCallback = useCallback((el: HTMLDivElement | null) => {
    trackRef.current = el;
    if (!el) return;
    if (!didInitialScrollRef.current && daysLengthRef.current > 0) {
      didInitialScrollRef.current = true;
      el.scrollTo({ left: selectedIdxRef.current * WHEEL_STEP, behavior: "instant" });
    }
    const ac = new AbortController();
    const onScrollEnd = () => {
      if (dragRef.current.active || !daysLengthRef.current) return;
      const nearest = Math.max(
        0,
        Math.min(daysLengthRef.current - 1, Math.round(el.scrollLeft / WHEEL_STEP))
      );
      commitIndexRef.current(nearest, { scroll: false });
    };
    const onScroll = () => {
      if (dragRef.current.active) return;
      setIsSettled(false);
      if (scrollSettleTimerRef.current !== null) window.clearTimeout(scrollSettleTimerRef.current);
      scrollSettleTimerRef.current = window.setTimeout(onScrollEnd, 120);
    };
    el.addEventListener("scroll", onScroll, { passive: true, signal: ac.signal });
    el.addEventListener("scrollend", onScrollEnd, { signal: ac.signal });
    return () => {
      ac.abort();
      if (scrollSettleTimerRef.current !== null) {
        window.clearTimeout(scrollSettleTimerRef.current);
        scrollSettleTimerRef.current = null;
      }
      trackRef.current = null;
    };
  }, []);

  const wheelRegionRefCallback = useCallback((region: HTMLDivElement | null) => {
    if (!region) return;
    const ac = new AbortController();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || !daysLengthRef.current) return;
      e.preventDefault();
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        if (e.deltaY !== 0) {
          commitIndexRef.current(selectedIdxRef.current + (e.deltaY > 0 ? 1 : -1));
        }
      } else if (trackRef.current && e.deltaX !== 0) {
        trackRef.current.scrollLeft += e.deltaX;
      }
    };
    region.addEventListener("wheel", onWheel, { passive: false, signal: ac.signal });
    return () => ac.abort();
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" || !trackRef.current) return;
    dragRef.current = {
      active: true,
      wasDragged: false,
      startX: e.clientX,
      startScroll: trackRef.current.scrollLeft,
    };
    setIsDragging(true);
    setIsSettled(false);
    trackRef.current.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !trackRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 4) dragRef.current.wasDragged = true;
    trackRef.current.scrollLeft = dragRef.current.startScroll - dx;
  };

  const handlePointerEnd = () => {
    if (!dragRef.current.active || !trackRef.current) return;
    dragRef.current.active = false;
    setIsDragging(false);
    const nearest = Math.max(0, Math.min(days.length - 1, Math.round(trackRef.current.scrollLeft / WHEEL_STEP)));
    commitIndex(nearest, { scroll: true, smooth: true });
    window.setTimeout(() => {
      dragRef.current.wasDragged = false;
    }, 50);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      commitIndex(selectedIdxRef.current - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      commitIndex(selectedIdxRef.current + 1);
    }
  };

  if (loading && !hasLoaded) {
    return (
      <div className="flex flex-col gap-3 w-full">
        <div className="skeleton h-14 w-full rounded-field" />
        <div className="skeleton h-80 w-full concentric-card" />
      </div>
    );
  }

  if (error && !loading) {
    return (
      <div className="alert alert-error alert-soft flex items-center justify-between gap-3 w-full">
        <span className="text-sm">{error}</span>
        <button type="button" className="btn btn-sm btn-error" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  if (!hasLoaded) return null;

  const activeDay = days[selectedIdx] ?? null;
  const activeRecord = activeDay ? records[activeDay.date] ?? null : null;
  const incomingAnimClass =
    enterDirection === 1
      ? "community-slide-in-right"
      : enterDirection === -1
        ? "community-slide-in-left"
        : "";
  const exitingAnimClass =
    exiting?.direction === 1
      ? "community-slide-out-left"
      : exiting?.direction === -1
        ? "community-slide-out-right"
        : "";

  return (
    <div ref={rootRefCallback} className="flex flex-col gap-3 w-full min-w-0">
      {days.length > 0 && (
        <div
          ref={wheelRegionRefCallback}
          className="flex items-center gap-1 bg-transparent w-full min-w-0 overscroll-contain"
          role="region"
          aria-label="Select community opening"
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square shrink-0 disabled:opacity-25"
            aria-label="Previous pick"
            disabled={selectedIdx <= 0}
            onClick={() => commitIndex(selectedIdx - 1)}
          >
            <i className="ph ph-caret-left text-lg" aria-hidden="true" />
          </button>

          <div className="relative flex-1 min-w-0 overflow-hidden">
            <div
              className="pointer-events-none absolute left-1/2 top-0.5 bottom-0.5 w-20 -translate-x-1/2 rounded-field border-2 border-primary/80 bg-primary/10 z-10"
              aria-hidden="true"
            />
            <div
              ref={trackRefCallback}
              role="listbox"
              aria-label="Community editions"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              className={`relative z-20 flex items-center gap-1.5 overflow-x-auto overscroll-contain px-[calc(50%-2.5rem)] py-1 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,transparent_0%,black_12%,black_88%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,transparent_0%,black_12%,black_88%,transparent_100%)] ${
                isDragging ? "cursor-grabbing snap-none" : "cursor-grab snap-x snap-mandatory"
              }`}
            >
              {days.map((day, idx) => {
                const rec = records[day.date];
                const attempted = Boolean(rec);
                const won = Boolean(rec && (rec.won ?? rec.results.some((r) => r.correct)));
                const isSelected = idx === selectedIdx;
                const enlarge = isSelected && isSettled && !isDragging;
                const numColor = attempted
                  ? won
                    ? "text-success"
                    : "text-error"
                  : enlarge
                    ? "text-primary"
                    : "text-base-content";
                const dist = Math.abs(idx - selectedIdx);

                return (
                  <button
                    key={day.date}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      if (dragRef.current.wasDragged) return;
                      commitIndex(idx);
                    }}
                    className={`snap-center shrink-0 w-20 h-13 rounded-field flex flex-col items-center justify-center gap-0.5 bg-transparent border-0 transition-opacity duration-150 cursor-pointer ${
                      isSelected ? "opacity-100" : dist === 1 ? "opacity-80" : "opacity-50 hover:opacity-75"
                    }`}
                  >
                    <span
                      className={`font-bold tabular-nums leading-tight transition-all duration-150 ${numColor} ${
                        enlarge ? "text-base scale-110" : "text-sm scale-95"
                      }`}
                    >
                      #{day.editionNumber}
                    </span>
                    <span className="text-[10px] opacity-65 tabular-nums leading-tight">
                      {day.shortDate}
                    </span>
                  </button>
                );
              })}

              <div
                className="shrink-0 w-20 h-13 rounded-field border border-dashed border-base-content/20 flex flex-col items-center justify-center gap-0.5 opacity-40 select-none pointer-events-none"
                aria-hidden="true"
              >
                <span className="text-sm font-bold tabular-nums leading-tight">
                  #{days.length + 1}
                </span>
                <span className="text-[10px] opacity-75 leading-tight">Tomorrow</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square shrink-0 disabled:opacity-25"
            aria-label="Next pick"
            disabled={selectedIdx >= days.length - 1}
            onClick={() => commitIndex(selectedIdx + 1)}
          >
            <i className="ph ph-caret-right text-lg" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="relative overflow-hidden w-full">
        {exiting && (
          <div
            key={`exit-${exiting.key}`}
            className={`absolute inset-0 pointer-events-none z-10 ${exitingAnimClass}`}
            aria-hidden="true"
          >
            <CommunityDayPanel
              date={exiting.day.date}
              shortDate={exiting.day.shortDate}
              editionNumber={exiting.day.editionNumber}
              entries={exiting.day.entries}
              isFallback={exiting.day.isFallback}
              completionRecord={exiting.record}
              submitHref="/submit"
            />
          </div>
        )}

        <div key={activeDay?.date ?? "empty"} className={incomingAnimClass}>
          <CommunityDayPanel
            date={activeDay?.date ?? todayDate ?? ""}
            shortDate={activeDay?.shortDate}
            editionNumber={activeDay?.editionNumber}
            entries={activeDay?.entries ?? []}
            isFallback={activeDay?.isFallback ?? false}
            completionRecord={activeRecord}
            onPlay={activeDay ? () => onPlayDay(activeDay) : undefined}
            playLoading={playLoading}
            submitHref="/submit"
            emptyMessage="No community openings queued yet — be the first to submit one!"
          />
        </div>
      </div>

      <div className="flex items-center justify-between px-1 text-xs opacity-65 tabular-nums">
        <span>
          <strong>{queueCount}</strong> in queue
        </span>
        <span>Next pick in {countdown}</span>
      </div>
    </div>
  );
}
