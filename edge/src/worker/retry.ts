/**
 * Exponential backoff with ±20% jitter, matching the legacy cloudworker
 * (`2^(attempt-1) * base`, capped, then jittered). Jitter keeps a burst of
 * failures from retrying in lockstep.
 */
export function backoffSeconds(
  attempt: number,
  baseSeconds: number,
  maxSeconds: number,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(1, Math.trunc(Number.isFinite(attempt) ? attempt : 1));
  const base = Math.max(1, baseSeconds);
  const exponential = base * 2 ** Math.min(safeAttempt - 1, 30);
  const capped = Math.min(exponential, Math.max(base, maxSeconds));
  const jitter = 0.8 + random() * 0.4;
  return Math.max(1, Math.round(capped * jitter));
}

export function nextRetryIso(
  attempt: number,
  baseSeconds: number,
  maxSeconds: number,
  now: number = Date.now(),
  random: () => number = Math.random,
): string {
  return new Date(now + backoffSeconds(attempt, baseSeconds, maxSeconds, random) * 1000).toISOString();
}

/** Retention cutoff: rows older than `days` become eligible for deletion. */
export function retentionCutoffIso(days: number, now: number = Date.now()): string {
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}
