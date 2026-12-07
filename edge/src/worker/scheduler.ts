import type { Env } from '../config/env';
import { newPublicId } from '../lib/ids';
import { isoPlusSeconds, nowIso } from '../lib/time';
import { loadWorkerConfig, type WorkerConfig } from './config';
import { all, run } from './db';
import { retentionCutoffIso } from './retry';
import { workerLog } from './logger';

export interface SchedulerRunSummary {
  recovered: number;
  created: number;
  skipped: number;
  cleaned: number;
}

interface DueConfigRow {
  id: number;
  workspace_id: number;
  store_app_id: number;
  interval_minutes: number;
  next_sync_at: string;
}

interface ExpiredTaskRow {
  id: number;
  attempts: number;
  max_attempts: number;
}

interface ExpiredOutboxRow {
  id: number;
  attempts: number;
  max_attempts: number;
}

/**
 * Cron-side maintenance. D1 has no `SELECT ... FOR UPDATE SKIP LOCKED`, so
 * claiming is always "conditional UPDATE + changes === 1"; losing a race just
 * means the next tick or the other invocation owns the row.
 */
export class SchedulerService {
  private readonly config: WorkerConfig;

  constructor(
    private readonly env: Env,
    config?: WorkerConfig,
  ) {
    this.config = config ?? loadWorkerConfig(env);
  }

  private get db(): D1Database {
    return this.env.DB;
  }

  async recoverExpiredLeases(): Promise<{ tasks: number; notifications: number }> {
    const now = nowIso();
    const limit = this.config.schedulerBatchSize;
    const tasks = await all<ExpiredTaskRow>(
      this.db,
      `SELECT id, attempts, max_attempts FROM review_tasks
        WHERE status = 'running' AND locked_until IS NOT NULL AND locked_until < ?
        ORDER BY locked_until ASC LIMIT ?`,
      [now, limit],
    );
    let recoveredTasks = 0;
    for (const task of tasks) {
      const exhausted = task.attempts >= task.max_attempts;
      const changes = await run(
        this.db,
        `UPDATE review_tasks
            SET status = ?, next_retry_at = ?, locked_until = NULL,
                error_code = 'LEASE_EXPIRED', error_message = ?, finished_at = ?, updated_at = ?
          WHERE id = ? AND status = 'running' AND locked_until IS NOT NULL AND locked_until < ?`,
        [
          exhausted ? 'failed' : 'pending',
          exhausted ? null : now,
          'Worker 租约过期，任务已回收',
          exhausted ? now : null,
          now,
          task.id,
          now,
        ],
      );
      if (changes !== 1) continue;
      if (!exhausted) recoveredTasks += 1;
      await run(
        this.db,
        `UPDATE review_task_attempts
            SET status = 'failed', finished_at = ?, error_code = 'LEASE_EXPIRED', error_message = ?
          WHERE task_id = ? AND status = 'running'`,
        [now, 'Worker 租约过期', task.id],
      );
    }

    const notifications = await all<ExpiredOutboxRow>(
      this.db,
      `SELECT id, attempts, max_attempts FROM notification_outbox
        WHERE status = 'running' AND locked_until IS NOT NULL AND locked_until < ?
        ORDER BY locked_until ASC LIMIT ?`,
      [now, limit],
    );
    let recoveredNotifications = 0;
    for (const row of notifications) {
      const exhausted = row.attempts >= row.max_attempts;
      const changes = await run(
        this.db,
        `UPDATE notification_outbox
            SET status = ?, next_retry_at = ?, locked_until = NULL,
                error_code = 'LEASE_EXPIRED', error_message = ?, updated_at = ?
          WHERE id = ? AND status = 'running' AND locked_until IS NOT NULL AND locked_until < ?`,
        [
          exhausted ? 'failed' : 'pending',
          exhausted ? null : now,
          'Worker 租约过期，通知已回收',
          now,
          row.id,
          now,
        ],
      );
      if (changes !== 1) continue;
      if (!exhausted) recoveredNotifications += 1;
      await run(
        this.db,
        `UPDATE notification_attempts
            SET status = 'failed', finished_at = ?, error_code = 'LEASE_EXPIRED', error_message = ?
          WHERE outbox_id = ? AND status = 'running'`,
        [now, 'Worker 租约过期', row.id],
      );
    }

    if (tasks.length > 0 || notifications.length > 0) {
      workerLog.info('expired leases recovered', {
        tasks: recoveredTasks,
        notifications: recoveredNotifications,
      });
    }
    return { tasks: recoveredTasks, notifications: recoveredNotifications };
  }

  async createDueTasks(): Promise<{ created: number; skipped: number }> {
    const now = nowIso();
    const due = await all<DueConfigRow>(
      this.db,
      `SELECT c.id, c.workspace_id, c.store_app_id, c.interval_minutes, c.next_sync_at
         FROM store_sync_configs c
         JOIN store_apps sa ON sa.id = c.store_app_id
         JOIN applications a ON a.id = sa.application_id
         LEFT JOIN store_connections sc ON sc.id = sa.store_connection_id
        WHERE c.enabled = 1
          AND c.next_sync_at IS NOT NULL
          AND c.next_sync_at <= ?
          AND sa.status = 'active'
          AND a.status != 'archived'
          AND (sa.store_connection_id IS NULL OR sc.status = 'active')
        ORDER BY c.next_sync_at ASC
        LIMIT ?`,
      [now, this.config.schedulerBatchSize],
    );

    let created = 0;
    let skipped = 0;
    for (const config of due) {
      const nextSyncAt = isoPlusSeconds(Math.max(1, config.interval_minutes) * 60);
      // CAS on the value we read: another invocation that already advanced
      // `next_sync_at` wins, and this one does not create a duplicate task.
      const claimed = await run(
        this.db,
        `UPDATE store_sync_configs
            SET next_sync_at = ?, last_started_at = ?, updated_at = ?
          WHERE id = ? AND enabled = 1 AND next_sync_at = ?`,
        [nextSyncAt, now, now, config.id, config.next_sync_at],
      );
      if (claimed !== 1) {
        skipped += 1;
        continue;
      }
      const active = await all<{ id: number }>(
        this.db,
        `SELECT id FROM review_tasks
          WHERE store_app_id = ? AND status IN ('pending', 'running') LIMIT 1`,
        [config.store_app_id],
      );
      if (active.length > 0) {
        skipped += 1;
        continue;
      }
      await run(
        this.db,
        `INSERT INTO review_tasks
           (public_id, workspace_id, store_app_id, task_type, status, priority,
            attempts, max_attempts, scheduled_at, created_at, updated_at)
         VALUES (?, ?, ?, 'sync_reviews', 'pending', 0, 0, 5, ?, ?, ?)`,
        [newPublicId(), config.workspace_id, config.store_app_id, now, now, now],
      );
      created += 1;
    }
    return { created, skipped };
  }

  async duePendingTaskIds(limit = this.config.workerBatchSize): Promise<number[]> {
    const rows = await all<{ id: number }>(
      this.db,
      `SELECT id FROM review_tasks
        WHERE status = 'pending' AND scheduled_at <= ?
          AND (next_retry_at IS NULL OR next_retry_at <= ?)
        ORDER BY priority DESC, scheduled_at ASC
        LIMIT ?`,
      [nowIso(), nowIso(), limit],
    );
    return rows.map((row) => row.id);
  }

  async duePendingNotificationIds(limit = this.config.notificationBatchSize): Promise<number[]> {
    const rows = await all<{ id: number }>(
      this.db,
      `SELECT id FROM notification_outbox
        WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?)
        ORDER BY created_at ASC
        LIMIT ?`,
      [nowIso(), limit],
    );
    return rows.map((row) => row.id);
  }

  async cleanupRetention(): Promise<number> {
    const cutoff = retentionCutoffIso(this.config.taskRetentionDays);
    const taskRows = await all<{ id: number }>(
      this.db,
      `SELECT id FROM review_tasks
        WHERE status IN ('succeeded', 'failed', 'cancelled')
          AND COALESCE(finished_at, updated_at) < ?
        LIMIT ?`,
      [cutoff, this.config.schedulerBatchSize],
    );
    let cleaned = 0;
    for (const row of taskRows) {
      await run(this.db, 'DELETE FROM review_task_attempts WHERE task_id = ?', [row.id]);
      cleaned += await run(this.db, 'DELETE FROM review_tasks WHERE id = ?', [row.id]);
    }
    const outboxRows = await all<{ id: number }>(
      this.db,
      `SELECT id FROM notification_outbox
        WHERE status IN ('sent', 'failed') AND created_at < ?
        LIMIT ?`,
      [cutoff, this.config.schedulerBatchSize],
    );
    for (const row of outboxRows) {
      await run(this.db, 'DELETE FROM notification_attempts WHERE outbox_id = ?', [row.id]);
      cleaned += await run(this.db, 'DELETE FROM notification_outbox WHERE id = ?', [row.id]);
    }
    return cleaned;
  }

  async run(): Promise<SchedulerRunSummary> {
    const recovered = await this.recoverExpiredLeases();
    const due = await this.createDueTasks();
    const cleaned = await this.cleanupRetention();
    return {
      recovered: recovered.tasks + recovered.notifications,
      created: due.created,
      skipped: due.skipped,
      cleaned,
    };
  }
}
