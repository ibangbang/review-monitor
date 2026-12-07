import { analyzePendingReviews } from '../analysis/pipeline';
import { detectAndQueueAlerts } from './alerts';
import type { Env } from '../config/env';
import { newPublicId } from '../lib/ids';
import { loadWorkerConfig } from './config';
import { workerLog } from './logger';
import { NotificationService } from './notification';
import { ReviewSyncService } from './review-sync';
import { SchedulerService } from './scheduler';

export interface TickSummary {
  recovered: number;
  created: number;
  skipped: number;
  tasks: { run: number; succeeded: number; failed: number; retry: number };
  notifications: { run: number; sent: number; failed: number; retry: number };
  analysis: { analyzed: number; remaining: number };
  alerts: { spikes: number; digests: number; queued: number };
  cleaned: number;
  durationMs: number;
}

/**
 * One Cron tick. Every stage is bounded (scheduler batch, worker batch,
 * notification batch) and the tick stops starting new work once the wall-clock
 * budget is spent; the next minute continues where this one left off.
 */
export async function runScheduledTick(env: Env, scheduledTime = Date.now()): Promise<TickSummary> {
  const startedAt = Date.now();
  const config = loadWorkerConfig(env);
  const scheduler = new SchedulerService(env, config);
  const reviewSync = new ReviewSyncService(env, config);
  const notifications = new NotificationService(env, config);
  const requestId = `sched_${newPublicId()}`;

  const summary: TickSummary = {
    recovered: 0,
    created: 0,
    skipped: 0,
    tasks: { run: 0, succeeded: 0, failed: 0, retry: 0 },
    notifications: { run: 0, sent: 0, failed: 0, retry: 0 },
    analysis: { analyzed: 0, remaining: 0 },
    alerts: { spikes: 0, digests: 0, queued: 0 },
    cleaned: 0,
    durationMs: 0,
  };

  const leases = await scheduler.recoverExpiredLeases();
  summary.recovered = leases.tasks + leases.notifications;

  const due = await scheduler.createDueTasks();
  summary.created = due.created;
  summary.skipped = due.skipped;

  const taskIds = await scheduler.duePendingTaskIds(config.workerBatchSize);
  for (const taskId of taskIds) {
    if (Date.now() - startedAt >= config.timeBudgetMs) break;
    summary.tasks.run += 1;
    const result = await reviewSync.runTask(taskId, requestId);
    if (result.status === 'succeeded') summary.tasks.succeeded += 1;
    else if (result.status === 'retry') summary.tasks.retry += 1;
    else if (result.status === 'failed') summary.tasks.failed += 1;
  }

  const outboxIds = await scheduler.duePendingNotificationIds(config.notificationBatchSize);
  for (const outboxId of outboxIds) {
    if (Date.now() - startedAt >= config.timeBudgetMs) break;
    summary.notifications.run += 1;
    const result = await notifications.run(outboxId);
    if (result.status === 'sent') summary.notifications.sent += 1;
    else if (result.status === 'pending') summary.notifications.retry += 1;
    else if (result.status === 'failed') summary.notifications.failed += 1;
  }

  try {
    summary.alerts = await detectAndQueueAlerts(env.DB, { digestHourUtc: config.digestHourUtc });
  } catch (error) {
    workerLog.warn('alert detection skipped', { error: String(error) });
  }

  if (Date.now() - startedAt < config.timeBudgetMs) {
    try {
      const analyzed = await analyzePendingReviews(env.DB, { limit: config.analysisBatchSize });
      summary.analysis = { analyzed: analyzed.analyzed, remaining: analyzed.remaining };
    } catch (error) {
      workerLog.warn('review analysis skipped', { error: String(error) });
    }
  }

  summary.cleaned = await scheduler.cleanupRetention();
  summary.durationMs = Date.now() - startedAt;
  workerLog.info('scheduled tick finished', {
    scheduledTime,
    ...summary,
  });
  return summary;
}
