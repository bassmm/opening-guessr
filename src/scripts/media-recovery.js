// Pure playback-recovery helpers, unit-testable without DOM or Vite imports.
// Slow networks and buffering are never auto-reloaded: only definite element
// errors trigger bounded retries, while silent hangs surface the Refresh banner.

export const STUCK_CHECK_INTERVAL_MS = 4000;
export const STUCK_THRESHOLD_CHECKS = 3;
export const ACTIVE_RETRY_DELAYS = [1000, 2500, 5000];
export const BACKGROUND_RETRY_DELAYS = [2000];

const clampPct = (v) => Math.min(100, Math.max(0, v));

/**
 * Computes clamped [0, 100] clip-bar percentages for the blocked track segments,
 * or null until a finite positive duration is known.
 */
export function clipPercents(duration, start, end) {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  return {
    min: clampPct((start / duration) * 100),
    max: clampPct((end / duration) * 100),
  };
}

/**
 * Returns the backoff delay (ms) for the next retry attempt, or null once
 * the retry schedule is exhausted.
 */
export function nextRetryDelay(attempts, { active = true } = {}) {
  const schedule = active ? ACTIVE_RETRY_DELAYS : BACKGROUND_RETRY_DELAYS;
  return attempts < schedule.length ? schedule[attempts] : null;
}

/**
 * Evaluates whether a stalled/waiting check should keep waiting, show the
 * Refresh banner, reset on progress, go idle, or defer to error recovery.
 * Never triggers an automatic media reload.
 */
export function checkStuckState({ error, wanted, readyState, progressed, stalledChecks }) {
  if (error) return "defer";
  if (!wanted || readyState >= 3) return "idle";
  if (progressed) return "progress";
  return stalledChecks + 1 >= STUCK_THRESHOLD_CHECKS ? "show" : "wait";
}
