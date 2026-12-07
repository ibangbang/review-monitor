import type { Env } from '../config/env';
import { CredentialCrypto } from '../lib/crypto';
import { newPublicId } from '../lib/ids';
import { isoPlusSeconds, nowIso } from '../lib/time';
import { adapterRegistry } from '../adapters/registry';
import { storeLabel, type DecryptedCredential, type NormalizedReview } from '../adapters/types';
import { refreshAppMeta, toStoreAppContext } from './app-meta';
import { loadWorkerConfig, type WorkerConfig } from './config';
import { all, one, run } from './db';
import { clampErrorMessage, isAuthErrorCode, toWorkerError, WorkerError } from './errors';
import { nextRetryIso } from './retry';
import { workerLog } from './logger';
import { buildOutboxForEvent, buildOutboxForReviewBatch, type NewReviewSummary } from './rule-matcher';
import type {
  ExistingReviewRow,
  ReviewTaskRow,
  StoreAppRow,
  SyncConfigRow,
  SyncContext,
  SyncResult,
} from './types';

const DEBUG_MAX_CHARS = 60_000;

/** Trace is written into review_task_attempts.debug (TEXT); cap it so D1 rows stay small. */
function serializeTrace(entries: Array<Record<string, unknown>>): string | null {
  if (!entries.length) return null;
  const json = JSON.stringify(entries);
  return json.length > DEBUG_MAX_CHARS ? `${json.slice(0, DEBUG_MAX_CHARS)}…[truncated]` : json;
}

interface PersistOutcome {
  inserted: number;
  updated: number;
  newReviews: NewReviewSummary[];
}

function isoOrNull(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function sameNullable(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? '') === (b ?? '');
}

export class ReviewSyncService {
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

  async claimTask(taskId: number, requestId: string): Promise<ReviewTaskRow | null> {
    const now = nowIso();
    const lockedUntil = isoPlusSeconds(this.config.lockSeconds);
    const changes = await run(
      this.db,
      `UPDATE review_tasks
          SET status = 'running', attempts = attempts + 1, started_at = ?,
              locked_until = ?, worker_request_id = ?,
              error_code = NULL, error_message = NULL, updated_at = ?
        WHERE id = ?
          AND (
            (status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?))
            OR (status = 'running' AND locked_until IS NOT NULL AND locked_until <= ?)
          )`,
      [now, lockedUntil, requestId.slice(0, 64), now, taskId, now, now],
    );
    if (changes !== 1) return null;
    return one<ReviewTaskRow>(this.db, 'SELECT * FROM review_tasks WHERE id = ?', [taskId]);
  }

  async loadContext(storeAppId: number): Promise<SyncContext | null> {
    const storeApp = await one<StoreAppRow>(
      this.db,
      `SELECT sa.*, a.name AS application_name, a.status AS application_status,
              sc.status AS connection_status, sc.store_type AS connection_type,
              sc.credential_ciphertext, sc.credential_key_version
         FROM store_apps sa
         JOIN applications a ON a.id = sa.application_id
         LEFT JOIN store_connections sc ON sc.id = sa.store_connection_id
        WHERE sa.id = ?
        LIMIT 1`,
      [storeAppId],
    );
    if (!storeApp) return null;
    const syncConfig = await one<SyncConfigRow>(
      this.db,
      'SELECT * FROM store_sync_configs WHERE store_app_id = ? LIMIT 1',
      [storeAppId],
    );
    if (!syncConfig) return null;
    return { storeApp, config: syncConfig };
  }

  private async decryptCredential(row: StoreAppRow): Promise<DecryptedCredential> {
    if (row.store_type === 'mock') return {};
    if (!row.store_connection_id || !row.credential_ciphertext) {
      throw WorkerError.permanent('STORE_CREDENTIAL_INVALID', '该策略缺少可用的商店凭据');
    }
    try {
      const crypto = await CredentialCrypto.create(
        this.env.CREDENTIAL_ENCRYPTION_KEY,
        row.credential_key_version ?? 1,
      );
      const plaintext = await crypto.decrypt(row.credential_ciphertext);
      const parsed = JSON.parse(plaintext) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('credential payload is not an object');
      }
      return parsed as DecryptedCredential;
    } catch (error) {
      throw WorkerError.permanent(
        'STORE_CREDENTIAL_UNREADABLE',
        `商店凭据解密失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async startAttempt(task: ReviewTaskRow, requestId: string): Promise<void> {
    const now = nowIso();
    await run(
      this.db,
      `INSERT OR IGNORE INTO review_task_attempts
         (task_id, attempt_no, function_request_id, status, started_at, created_at)
       VALUES (?, ?, ?, 'running', ?, ?)`,
      [task.id, Math.max(1, task.attempts), requestId.slice(0, 64), now, now],
    );
  }

  private isRecent(value: Date): boolean {
    const cutoff = Date.now() - this.config.notifyMaxReviewAgeDays * 24 * 60 * 60 * 1000;
    return value.getTime() >= cutoff;
  }

  /**
   * Two D1 batches: reviews first (so `last_row_id` is known), then events and
   * the cursor. D1 has no interactive transactions; unique indexes
   * (`uk_reviews_app_store_ext`) are the final duplicate guard, hence
   * INSERT OR IGNORE + changes check.
   */
  private async persistPage(
    task: ReviewTaskRow,
    context: SyncContext,
    reviews: NormalizedReview[],
    nextCursor: string | null,
  ): Promise<PersistOutcome> {
    if (reviews.length === 0) {
      await this.saveCursor(context.config.id, nextCursor);
      return { inserted: 0, updated: 0, newReviews: [] };
    }
    const { storeApp } = context;
    const placeholders = reviews.map(() => '?').join(', ');
    const now = nowIso();
    const byExternal = new Map<string, ExistingReviewRow & { external_review_id: string }>();
    const rows = await all<ExistingReviewRow & { external_review_id: string }>(
      this.db,
      `SELECT id, external_review_id, rating, title, content, developer_reply,
              developer_reply_at, source_created_at, source_updated_at
         FROM reviews
        WHERE application_id = ? AND store_type = ?
          AND external_review_id IN (${placeholders})`,
      [
        storeApp.application_id,
        storeApp.store_type,
        ...reviews.map((review) => review.externalReviewId),
      ],
    );
    for (const row of rows) byExternal.set(row.external_review_id, row);
    const previousByRowId = new Map<number, ExistingReviewRow>();
    for (const row of rows) previousByRowId.set(row.id, row);

    const statements: D1PreparedStatement[] = [];
    const meta: Array<{
      kind: 'insert' | 'update';
      review: NormalizedReview;
      publicId: string;
      existingId?: number;
    }> = [];

    for (const review of reviews) {
      const previous = byExternal.get(review.externalReviewId);
      if (previous) {
        statements.push(
          this.db
            .prepare(
              `UPDATE reviews SET
                 rating = ?, title = ?, content = ?, author_name = ?, country_code = ?,
                 language_code = ?, app_version = ?, device = ?, os_version = ?,
                 source_created_at = ?, source_updated_at = ?, developer_reply = ?,
                 developer_reply_at = ?, raw_data = ?, last_synced_at = ?, updated_at = ?
               WHERE id = ?`,
            )
            .bind(
              review.rating,
              review.title,
              review.content,
              review.authorName,
              review.countryCode,
              review.languageCode,
              review.appVersion,
              review.device,
              review.osVersion,
              review.sourceCreatedAt.toISOString(),
              isoOrNull(review.sourceUpdatedAt),
              review.developerReply,
              isoOrNull(review.developerReplyAt),
              review.raw === undefined ? null : JSON.stringify(review.raw),
              now,
              now,
              previous.id,
            ),
        );
        meta.push({
          kind: 'update',
          review,
          publicId: newPublicId(),
          existingId: previous.id,
        });
        // Store the previous row on the review meta for change detection.
        previousByRowId.set(previous.id, previous);
      } else {
        const publicId = newPublicId();
        statements.push(
          this.db
            .prepare(
              `INSERT OR IGNORE INTO reviews
                 (public_id, workspace_id, application_id, store_app_id, store_type,
                  external_review_id, rating, title, content, author_name, country_code,
                  language_code, app_version, device, os_version, source_created_at,
                  source_updated_at, developer_reply, developer_reply_at, internal_status,
                  raw_data, first_seen_at, last_synced_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                       'unprocessed', ?, ?, ?, ?, ?)`,
            )
            .bind(
              publicId,
              storeApp.workspace_id,
              storeApp.application_id,
              storeApp.id,
              storeApp.store_type,
              review.externalReviewId,
              review.rating,
              review.title,
              review.content,
              review.authorName,
              review.countryCode,
              review.languageCode,
              review.appVersion,
              review.device,
              review.osVersion,
              review.sourceCreatedAt.toISOString(),
              isoOrNull(review.sourceUpdatedAt),
              review.developerReply,
              isoOrNull(review.developerReplyAt),
              review.raw === undefined ? null : JSON.stringify(review.raw),
              now,
              now,
              now,
              now,
            ),
        );
        meta.push({ kind: 'insert', review, publicId });
      }
    }

    const results = statements.length > 0 ? await this.db.batch(statements) : [];
    let inserted = 0;
    let updated = 0;
    const newReviews: NewReviewSummary[] = [];
    const createdEvents: Array<{ reviewId: number; review: NormalizedReview }> = [];
    const updatedEvents: Array<{
      reviewId: number;
      previous: ExistingReviewRow;
      review: NormalizedReview;
    }> = [];

    for (let index = 0; index < meta.length; index += 1) {
      const entry = meta[index];
      if (!entry) continue;
      const result = results[index];
      if (entry.kind === 'insert') {
        if ((result?.meta.changes ?? 0) === 1) {
          inserted += 1;
          const reviewId = Number(result?.meta.last_row_id ?? 0);
          if (reviewId > 0) createdEvents.push({ reviewId, review: entry.review });
          if (this.isRecent(entry.review.sourceCreatedAt)) {
            newReviews.push({
              publicId: entry.publicId,
              rating: entry.review.rating,
              title: entry.review.title,
              content: entry.review.content,
            });
          }
        } else {
          updated += 1;
        }
      } else {
        updated += 1;
        const previous = entry.existingId ? previousByRowId.get(entry.existingId) : undefined;
        if (previous) {
          const changed =
            previous.rating !== entry.review.rating ||
            !sameNullable(previous.title, entry.review.title) ||
            !sameNullable(previous.content, entry.review.content) ||
            !sameNullable(previous.developer_reply, entry.review.developerReply) ||
            !sameNullable(previous.source_updated_at, isoOrNull(entry.review.sourceUpdatedAt));
          if (changed && this.isRecent(entry.review.sourceCreatedAt)) {
            updatedEvents.push({ reviewId: previous.id, previous, review: entry.review });
          }
        }
      }
    }
    previousByRowId.clear();

    const secondBatch: D1PreparedStatement[] = [];
    for (const event of createdEvents) {
      secondBatch.push(
        this.db
          .prepare(
            `INSERT INTO review_events
               (public_id, workspace_id, review_id, event_type, old_values, new_values, source, created_at)
             VALUES (?, ?, ?, 'created', NULL, ?, 'worker', ?)`,
          )
          .bind(
            newPublicId(),
            storeApp.workspace_id,
            event.reviewId,
            JSON.stringify({
              rating: event.review.rating,
              title: event.review.title,
              content: event.review.content,
            }),
            now,
          ),
      );
    }
    for (const event of updatedEvents) {
      secondBatch.push(
        this.db
          .prepare(
            `INSERT INTO review_events
               (public_id, workspace_id, review_id, event_type, old_values, new_values, source, created_at)
             VALUES (?, ?, ?, 'updated', ?, ?, 'worker', ?)`,
          )
          .bind(
            newPublicId(),
            storeApp.workspace_id,
            event.reviewId,
            JSON.stringify({
              rating: event.previous.rating,
              title: event.previous.title,
              content: event.previous.content,
              developerReply: event.previous.developer_reply,
            }),
            JSON.stringify({
              rating: event.review.rating,
              title: event.review.title,
              content: event.review.content,
              developerReply: event.review.developerReply,
            }),
            now,
          ),
      );
    }
    secondBatch.push(this.cursorStatement(context.config.id, nextCursor, now));
    if (secondBatch.length > 0) await this.db.batch(secondBatch);

    return { inserted, updated, newReviews };
  }

  private cursorStatement(
    configId: number,
    cursor: string | null,
    now: string,
  ): D1PreparedStatement {
    return this.db
      .prepare('UPDATE store_sync_configs SET "cursor" = ?, updated_at = ? WHERE id = ?')
      .bind(cursor, now, configId);
  }

  private async saveCursor(configId: number, cursor: string | null): Promise<void> {
    await this.cursorStatement(configId, cursor, nowIso()).run();
  }

  private async markSucceeded(
    task: ReviewTaskRow,
    counts: { fetched: number; inserted: number; updated: number },
    trace: Array<Record<string, unknown>> = [],
  ): Promise<void> {
    const now = nowIso();
    const changes = await run(
      this.db,
      `UPDATE review_tasks
          SET status = 'succeeded', fetched_count = ?, inserted_count = ?, updated_count = ?,
              finished_at = ?, locked_until = NULL, error_code = NULL, error_message = NULL,
              updated_at = ?
        WHERE id = ? AND status = 'running'`,
      [counts.fetched, counts.inserted, counts.updated, now, now, task.id],
    );
    if (changes !== 1) {
      workerLog.warn('task lease lost before success was recorded', { taskId: task.id });
    }
    await run(
      this.db,
      `UPDATE review_task_attempts
          SET status = 'succeeded', finished_at = ?, duration_ms = ?,
              fetched_count = ?, inserted_count = ?, updated_count = ?, debug = ?
        WHERE task_id = ? AND attempt_no = ?`,
      [
        now,
        Math.max(0, Date.now() - Date.parse(task.started_at ?? now)),
        counts.fetched,
        counts.inserted,
        counts.updated,
        serializeTrace(trace),
        task.id,
        Math.max(1, task.attempts),
      ],
    );
    await run(
      this.db,
      `UPDATE store_sync_configs
          SET last_synced_at = ?, last_error_at = NULL, last_error_code = NULL,
              last_error_message = NULL, updated_at = ?
        WHERE store_app_id = ?`,
      [now, now, task.store_app_id],
    );
  }

  private async createContinuation(task: ReviewTaskRow): Promise<void> {
    const now = nowIso();
    const active = await all<{ id: number }>(
      this.db,
      `SELECT id FROM review_tasks
        WHERE store_app_id = ? AND status IN ('pending', 'running') LIMIT 1`,
      [task.store_app_id],
    );
    if (active.length > 0) return;
    await run(
      this.db,
      `INSERT INTO review_tasks
         (public_id, workspace_id, store_app_id, task_type, status, priority,
          attempts, max_attempts, scheduled_at, created_at, updated_at)
       VALUES (?, ?, ?, 'sync_reviews', 'pending', ?, 0, 5, ?, ?, ?)`,
      [newPublicId(), task.workspace_id, task.store_app_id, task.priority, now, now, now],
    );
  }

  private async enqueueFailureNotifications(
    task: ReviewTaskRow,
    context: SyncContext | null,
    error: WorkerError,
  ): Promise<void> {
    const eventType = isAuthErrorCode(error.code) ? 'auth.invalid' : 'sync.failed';
    try {
      const storeApp = context?.storeApp;
      if (!storeApp) return;
      await buildOutboxForEvent(this.db, {
        workspaceId: task.workspace_id,
        eventType,
        dedupeKey: `${task.public_id}:${eventType}`,
        applicationId: storeApp.application_id,
        payload: {
          title:
            eventType === 'auth.invalid'
              ? `${storeApp.application_name ?? storeApp.display_name ?? '应用'} 的商店授权失效`
              : `${storeApp.application_name ?? storeApp.display_name ?? '应用'} 同步失败`,
          message: error.message,
          applicationName: storeApp.application_name ?? storeApp.display_name ?? null,
          storeType: storeApp.store_type,
          fields: [
            { label: '市场', value: storeLabel(storeApp.store_type) },
            { label: '错误码', value: error.code },
          ],
        },
      });
    } catch (notifyError) {
      workerLog.error('failure notification enqueue failed', {
        taskId: task.id,
        error: notifyError instanceof Error ? notifyError.message : String(notifyError),
      });
    }
  }

  private async markFailed(
    task: ReviewTaskRow,
    context: SyncContext | null,
    error: WorkerError,
    trace: Array<Record<string, unknown>> = [],
  ): Promise<SyncResult> {
    const now = nowIso();
    const retryable = error.retryable && task.attempts < task.max_attempts;
    const nextRetryAt = retryable
      ? nextRetryIso(task.attempts, this.config.retryBaseSeconds, this.config.retryMaxSeconds)
      : null;
    await run(
      this.db,
      `UPDATE review_tasks
          SET status = ?, next_retry_at = ?, finished_at = ?, locked_until = NULL,
              error_code = ?, error_message = ?, updated_at = ?
        WHERE id = ? AND status = 'running'`,
      [
        retryable ? 'pending' : 'failed',
        nextRetryAt,
        retryable ? null : now,
        error.code,
        clampErrorMessage(error.message),
        now,
        task.id,
      ],
    );
    await run(
      this.db,
      `UPDATE review_task_attempts
          SET status = 'failed', finished_at = ?, duration_ms = ?,
              error_code = ?, error_message = ?, debug = ?
        WHERE task_id = ? AND attempt_no = ?`,
      [
        now,
        Math.max(0, Date.now() - Date.parse(task.started_at ?? now)),
        error.code,
        clampErrorMessage(error.message),
        serializeTrace(trace),
        task.id,
        Math.max(1, task.attempts),
      ],
    );
    await run(
      this.db,
      `UPDATE store_sync_configs
          SET last_error_at = ?, last_error_code = ?, last_error_message = ?, updated_at = ?
        WHERE store_app_id = ?`,
      [now, error.code, clampErrorMessage(error.message), now, task.store_app_id],
    );
    if (isAuthErrorCode(error.code) && context?.storeApp.store_connection_id) {
      await run(
        this.db,
        `UPDATE store_connections
            SET status = 'invalid', last_validated_at = ?, last_error_code = ?, last_error_message = ?,
                updated_at = ?
          WHERE id = ?`,
        [now, error.code, clampErrorMessage(error.message), now, context.storeApp.store_connection_id],
      );
    }
    if (!retryable) {
      await this.enqueueFailureNotifications(task, context, error);
    }
    workerLog.warn('sync task failed', {
      taskId: task.id,
      code: error.code,
      retryable,
      attempts: task.attempts,
    });
    return {
      taskId: task.id,
      status: retryable ? 'retry' : 'failed',
      fetched: 0,
      inserted: 0,
      updated: 0,
      pages: 0,
      errorCode: error.code,
      errorMessage: error.message,
    };
  }

  private async failWithoutContext(
    task: ReviewTaskRow,
    error: WorkerError,
  ): Promise<SyncResult> {
    const now = nowIso();
    await run(
      this.db,
      `UPDATE review_tasks
          SET status = 'failed', finished_at = ?, locked_until = NULL,
              error_code = ?, error_message = ?, updated_at = ?
        WHERE id = ? AND status = 'running'`,
      [now, error.code, clampErrorMessage(error.message), now, task.id],
    );
    await run(
      this.db,
      `UPDATE review_task_attempts
          SET status = 'failed', finished_at = ?, error_code = ?, error_message = ?
        WHERE task_id = ? AND status = 'running'`,
      [now, error.code, clampErrorMessage(error.message), task.id],
    );
    return {
      taskId: task.id,
      status: 'failed',
      fetched: 0,
      inserted: 0,
      updated: 0,
      pages: 0,
      errorCode: error.code,
      errorMessage: error.message,
    };
  }

  async runTask(taskId: number, requestId: string): Promise<SyncResult> {
    const task = await this.claimTask(taskId, requestId);
    if (!task) {
      return {
        taskId: null,
        status: 'not_claimed',
        fetched: 0,
        inserted: 0,
        updated: 0,
        pages: 0,
      };
    }
    await this.startAttempt(task, requestId);

    const context = await this.loadContext(task.store_app_id);
    if (!context) {
      return this.failWithoutContext(
        task,
        WorkerError.permanent('STORE_APP_NOT_FOUND', '同步策略指向的商店应用不存在'),
      );
    }

    const startedAt = Date.now();
    const deadline = startedAt + this.config.timeBudgetMs;
    let fetched = 0;
    let inserted = 0;
    let updated = 0;
    let pages = 0;
    const trace: Array<Record<string, unknown>> = [];
    const newReviews: NewReviewSummary[] = [];
    let continuation = false;

    try {
      const adapter = adapterRegistry.get(context.storeApp.store_type);
      const credential = await this.decryptCredential(context.storeApp);
      const storeApp = toStoreAppContext(context.storeApp);

      let pageToken: string | null = context.config.cursor;
      const overlapSince = context.config.last_synced_at
        ? new Date(
            Math.max(
              0,
              Date.parse(context.config.last_synced_at) -
                this.config.syncOverlapMinutes * 60 * 1000,
            ),
          )
        : null;

      while (true) {
        const page = await adapter.fetchReviews({
          storeApp,
          credential,
          cursor: pageToken,
          since: pageToken ? null : overlapSince,
          pageToken,
          pageSize: this.config.syncPageSize,
        });
        pages += 1;
        fetched += page.reviews.length;
        if (page.debug) trace.push({ page: pages, ...page.debug });
        const nextCursor = page.pageToken ?? page.nextCursor ?? null;
        const outcome = await this.persistPage(task, context, page.reviews, nextCursor);
        inserted += outcome.inserted;
        updated += outcome.updated;
        newReviews.push(...outcome.newReviews);

        if (!page.hasMore || !nextCursor) break;
        pageToken = nextCursor;
        if (pages >= this.config.syncMaxPages || Date.now() >= deadline) {
          continuation = true;
          break;
        }
      }

      await refreshAppMeta(this.env, context.storeApp, credential);
      await this.markSucceeded(task, { fetched, inserted, updated }, trace);
      if (newReviews.length > 0) {
        await this.enqueueBatchNotifications(task, context, newReviews);
      }
      if (continuation) await this.createContinuation(task);

      workerLog.info('sync task succeeded', {
        taskId: task.id,
        fetched,
        inserted,
        updated,
        pages,
        continuation,
      });
      return {
        taskId: task.id,
        status: 'succeeded',
        fetched,
        inserted,
        updated,
        pages,
      };
    } catch (error) {
      const workerError = toWorkerError(error, 'SYNC_FAILED');
      if (workerError.debug) trace.push({ page: pages + 1, ...workerError.debug });
      const failed = await this.markFailed(task, context, workerError, trace);
      return { ...failed, fetched, inserted, updated, pages };
    }
  }

  private async enqueueBatchNotifications(
    task: ReviewTaskRow,
    context: SyncContext,
    reviews: NewReviewSummary[],
  ): Promise<void> {
    try {
      await buildOutboxForReviewBatch(this.db, {
        workspaceId: task.workspace_id,
        applicationId: context.storeApp.application_id,
        applicationName:
          context.storeApp.application_name ?? context.storeApp.display_name ?? '应用',
        storeType: context.storeApp.store_type,
        storeLabel: storeLabel(context.storeApp.store_type),
        storeUrl: context.storeApp.store_url,
        dedupeKey: `${task.public_id}:review.created`,
        reviews,
      });
    } catch (error) {
      // Notifications must not roll back reviews.
      workerLog.error('batch notification enqueue failed', {
        taskId: task.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async retryTask(taskId: number): Promise<number> {
    const now = nowIso();
    return run(
      this.db,
      `UPDATE review_tasks
          SET status = 'pending', attempts = 0, next_retry_at = NULL, locked_until = NULL,
              error_code = NULL, error_message = NULL, finished_at = NULL, updated_at = ?
        WHERE id = ? AND status = 'failed'`,
      [now, taskId],
    );
  }
}
