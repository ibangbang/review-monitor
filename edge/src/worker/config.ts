import type { Env } from '../config/env';

/**
 * Bounded, configurable limits for one Cron tick. Workers have a CPU budget
 * per invocation and D1 has no long-running transactions, so every loop in
 * `src/worker/**` takes its ceiling from here and lets the next tick continue.
 */
export interface WorkerConfig {
  /** Lease on a claimed task / outbox row (seconds). */
  lockSeconds: number;
  /** Stop starting new pages after this much wall time inside one tick. */
  timeBudgetMs: number;
  /** Review tasks executed inline per tick. */
  workerBatchSize: number;
  /** Due sync configs examined per tick. */
  schedulerBatchSize: number;
  /** Notification outbox rows delivered per tick. */
  notificationBatchSize: number;
  analysisBatchSize: number;
  /** 每日摘要推送的 UTC 小时（0–23）。 */
  digestHourUtc: number;
  syncPageSize: number;
  syncMaxPages: number;
  syncOverlapMinutes: number;
  notifyMaxReviewAgeDays: number;
  taskRetentionDays: number;
  retryBaseSeconds: number;
  retryMaxSeconds: number;
  allowPrivateWebhooks: boolean;
  telegramApiBase: string;
}

function intValue(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export function loadWorkerConfig(env: Env): WorkerConfig {
  return {
    lockSeconds: intValue(env.WORKER_LOCK_SECONDS, 300, 30, 3600),
    timeBudgetMs: intValue(env.WORKER_TIME_BUDGET_MS, 25_000, 1_000, 120_000),
    workerBatchSize: intValue(env.WORKER_BATCH_SIZE, 5, 1, 50),
    schedulerBatchSize: intValue(env.SCHEDULER_BATCH_SIZE, 50, 1, 200),
    notificationBatchSize: intValue(env.NOTIFICATION_BATCH_SIZE, 20, 1, 100),
    analysisBatchSize: intValue(env.ANALYSIS_BATCH_SIZE, 40, 1, 200),
    digestHourUtc: intValue(env.DIGEST_HOUR_UTC, 1, 0, 23),
    syncPageSize: intValue(env.SYNC_PAGE_SIZE, 30, 1, 200),
    syncMaxPages: intValue(env.SYNC_MAX_PAGES, 10, 1, 100),
    syncOverlapMinutes: intValue(env.SYNC_OVERLAP_MINUTES, 10, 0, 24 * 60),
    notifyMaxReviewAgeDays: intValue(env.NOTIFY_MAX_REVIEW_AGE_DAYS, 30, 1, 3650),
    taskRetentionDays: intValue(env.TASK_RETENTION_DAYS, 30, 1, 3650),
    retryBaseSeconds: intValue(env.RETRY_BASE_SECONDS, 60, 5, 3600),
    retryMaxSeconds: intValue(env.RETRY_MAX_SECONDS, 3600, 60, 86_400),
    allowPrivateWebhooks:
      env.ALLOW_PRIVATE_WEBHOOKS === 'true' && env.ENVIRONMENT !== 'production',
    telegramApiBase: (env.TELEGRAM_API_BASE ?? 'https://api.telegram.org').replace(/\/+$/, ''),
  };
}
