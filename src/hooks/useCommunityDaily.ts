import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { CommunityDailyRecord, CommunityOpening } from "../types/opening";
import { formatCountdown, readAllDailyRecords } from "../scripts/community-daily-storage.js";

export interface CommunityDayItem {
  date: string;
  shortDate: string;
  editionNumber: number;
  isFallback: boolean;
  entries: CommunityOpening[];
}

interface ArchivePayload {
  entries: CommunityOpening[];
  queueCount: number;
  todayDate: string;
  todayIsFallback: boolean;
  todayEntries?: CommunityOpening[];
  nextRolloverUtc: string;
}

interface CommunityStoreState {
  archive: ArchivePayload | null;
  loading: boolean;
  error: string;
  selectedDate: string | null;
  records: Record<string, CommunityDailyRecord>;
}

const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function formatShortDate(isoDate: string): string {
  const parsed = Date.parse(`${isoDate}T00:00:00.000Z`);
  return Number.isFinite(parsed) ? SHORT_DATE_FMT.format(parsed) : isoDate;
}

const SERVER_STORE_STATE: CommunityStoreState = {
  archive: null,
  loading: false,
  error: "",
  selectedDate: null,
  records: {},
};

let storeState: CommunityStoreState | null = null;
let didInitSelection = false;
let inFlightArchive: Promise<void> | null = null;
let archiveReqId = 0;
const storeListeners = new Set<() => void>();

function notifyStore() {
  for (const listener of storeListeners) listener();
}

function getClientStoreState(): CommunityStoreState {
  if (!storeState) {
    storeState = {
      archive: null,
      loading: false,
      error: "",
      selectedDate: null,
      records:
        typeof window !== "undefined"
          ? (readAllDailyRecords() as Record<string, CommunityDailyRecord>)
          : {},
    };
  }
  return storeState;
}

function setStoreState(patch: Partial<CommunityStoreState>) {
  storeState = { ...getClientStoreState(), ...patch };
  notifyStore();
}

function reloadCommunityRecords() {
  if (typeof window === "undefined") return;
  setStoreState({
    records: readAllDailyRecords() as Record<string, CommunityDailyRecord>,
  });
}

function setCommunitySelectedDate(date: string | null) {
  setStoreState({ selectedDate: date });
}

function fetchCommunityArchive(force = false): Promise<void> {
  const current = getClientStoreState();
  if (!force && (current.archive || inFlightArchive)) {
    return inFlightArchive ?? Promise.resolve();
  }
  const reqId = ++archiveReqId;
  setStoreState({ loading: true, error: "" });
  const run = fetch("/.netlify/functions/community-archive?limit=400&offset=0", {
    cache: "no-store",
  })
    .then(async (res) => {
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        throw new Error(json?.error || "Failed to load community picks.");
      }
      if (reqId !== archiveReqId) return;
      const payload = json as ArchivePayload;
      let nextSelected = getClientStoreState().selectedDate;
      if (!didInitSelection) {
        didInitSelection = true;
        const dateSet = new Set<string>();
        for (const item of payload.entries) {
          if (item.featured_date) dateSet.add(item.featured_date);
        }
        if (payload.todayEntries && payload.todayEntries.length > 0) {
          dateSet.add(payload.todayDate);
        }
        const sortedAsc = [...dateSet].sort((a, b) => a.localeCompare(b));
        const requested =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("date")
            : null;
        nextSelected =
          requested && dateSet.has(requested)
            ? requested
            : sortedAsc[sortedAsc.length - 1] ?? payload.todayDate;
      }
      setStoreState({
        archive: payload,
        records:
          typeof window !== "undefined"
            ? (readAllDailyRecords() as Record<string, CommunityDailyRecord>)
            : {},
        selectedDate: nextSelected,
        loading: false,
      });
    })
    .catch((err) => {
      if (reqId !== archiveReqId) return;
      setStoreState({
        error: err instanceof Error ? err.message : "Failed to load community picks.",
        loading: false,
      });
    })
    .finally(() => {
      if (reqId === archiveReqId) inFlightArchive = null;
    });
  inFlightArchive = run;
  return run;
}

function subscribeCommunityStore(enabled: boolean, listener: () => void): () => void {
  storeListeners.add(listener);
  if (enabled && typeof window !== "undefined") {
    const s = getClientStoreState();
    if (!s.archive && !s.loading && !s.error && !inFlightArchive) {
      queueMicrotask(() => {
        const cur = getClientStoreState();
        if (!cur.archive && !cur.loading && !cur.error && !inFlightArchive) {
          void fetchCommunityArchive(false);
        }
      });
    }
  }
  return () => {
    storeListeners.delete(listener);
  };
}

let clockNowMs = 0;
let clockTimer: number | null = null;
const clockListeners = new Set<() => void>();

function getClockSnapshot(): number {
  if (clockNowMs === 0 && typeof window !== "undefined") {
    clockNowMs = Date.now();
  }
  return clockNowMs;
}

function getClockServerSnapshot(): number {
  return 0;
}

function subscribeClock(active: boolean, listener: () => void): () => void {
  if (!active || typeof window === "undefined") return () => {};
  clockListeners.add(listener);
  queueMicrotask(() => {
    if (!clockListeners.size) return;
    clockNowMs = Date.now();
    for (const l of clockListeners) l();
  });
  if (clockTimer === null) {
    clockTimer = window.setInterval(() => {
      clockNowMs = Date.now();
      for (const l of clockListeners) l();
    }, 1000);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockTimer !== null) {
      window.clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}

export function useCommunityDaily({ enabled }: { enabled: boolean }) {
  const subscribeStore = useCallback(
    (listener: () => void) => subscribeCommunityStore(enabled, listener),
    [enabled]
  );
  const state = useSyncExternalStore(
    subscribeStore,
    getClientStoreState,
    () => SERVER_STORE_STATE
  );

  const clockActive = Boolean(state.archive?.nextRolloverUtc);
  const subscribeCountdown = useCallback(
    (listener: () => void) => subscribeClock(clockActive, listener),
    [clockActive]
  );
  const nowMs = useSyncExternalStore(
    subscribeCountdown,
    getClockSnapshot,
    getClockServerSnapshot
  );

  const days = useMemo<CommunityDayItem[]>(() => {
    if (!state.archive) return [];
    const map = new Map<string, { isFallback: boolean; entries: CommunityOpening[] }>();
    for (const item of state.archive.entries) {
      if (!item.featured_date) continue;
      const existing = map.get(item.featured_date);
      if (existing) existing.entries.push(item);
      else map.set(item.featured_date, { isFallback: false, entries: [item] });
    }
    if (
      state.archive.todayDate &&
      state.archive.todayEntries &&
      state.archive.todayEntries.length > 0
    ) {
      map.set(state.archive.todayDate, {
        isFallback: state.archive.todayIsFallback,
        entries: state.archive.todayEntries,
      });
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, info], idx) => ({
        date,
        shortDate: formatShortDate(date),
        editionNumber: idx + 1,
        isFallback: info.isFallback,
        entries: info.entries,
      }));
  }, [state.archive]);

  const countdown =
    state.archive?.nextRolloverUtc && nowMs > 0
      ? formatCountdown(state.archive.nextRolloverUtc, nowMs)
      : "00:00:00";

  const refresh = useCallback(() => fetchCommunityArchive(true), []);

  return {
    days,
    records: state.records,
    selectedDate: state.selectedDate,
    setSelectedDate: setCommunitySelectedDate,
    queueCount: state.archive?.queueCount ?? 0,
    todayDate: state.archive?.todayDate ?? null,
    hasLoaded: Boolean(state.archive),
    countdown,
    loading: state.loading,
    error: state.error,
    refresh,
    reloadRecords: reloadCommunityRecords,
  };
}
