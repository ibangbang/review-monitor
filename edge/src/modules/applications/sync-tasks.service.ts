import type { AppContext, Page } from '../../lib/http';
import { DomainError } from '../../lib/errors';

export type PublicSyncTask = {
  id: string;
  taskType: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  scheduledAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  application: { id: string; name: string };
  store: { storeType: string; externalAppId: string; displayName: string | null };
};

export type PublicSyncAttempt = {
  attemptNo: number;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  /** Parsed upstream trace (request URL + raw response snippets), null when nothing was received. */
  debug: unknown;
};

export type PublicSyncTaskDetail = PublicSyncTask & { attemptHistory: PublicSyncAttempt[] };

type TaskRow = {
  task_public_id: string;
  task_type: string;
  status: string;
  attempts: number;
  max_attempts: number;
  scheduled_at: string;
  started_at: string | null;
  finished_at: string | null;
  fetched_count: number;
  inserted_count: number;
  updated_count: number;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  application_public_id: string;
  application_name: string;
  store_type: string;
  external_app_id: string;
  store_display_name: string | null;
};

function parseDebug(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

type AttemptRow = {
  attempt_no: number;
  status: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  fetched_count: number;
  inserted_count: number;
  updated_count: number;
  error_code: string | null;
  error_message: string | null;
  debug: string | null;
};

type SyncTaskQuery = {
  status?: string;
  storeType?: string;
  applicationId?: string;
  days?: number;
  page: number;
  pageSize: number;
};

const TASK_NOT_FOUND = ['SYNC_TASK_NOT_FOUND', 'Sync task not found'] as const;

const SELECT_COLUMNS = `t.public_id AS task_public_id, t.task_type, t.status, t.attempts, t.max_attempts,
  t.scheduled_at, t.started_at, t.finished_at, t.fetched_count, t.inserted_count, t.updated_count,
  t.error_code, t.error_message, t.created_at,
  app.public_id AS application_public_id, app.name AS application_name,
  sa.store_type, sa.external_app_id, sa.display_name AS store_display_name`;

const JOIN = `FROM review_tasks t
  JOIN store_apps sa ON sa.id = t.store_app_id
  JOIN applications app ON app.id = sa.application_id`;

function toPublicTask(row: TaskRow): PublicSyncTask {
  const started = row.started_at ? Date.parse(row.started_at) : NaN;
  const finished = row.finished_at ? Date.parse(row.finished_at) : NaN;
  return {
    id: row.task_public_id,
    taskType: row.task_type,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    scheduledAt: row.scheduled_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs:
      Number.isFinite(started) && Number.isFinite(finished) && finished >= started
        ? finished - started
        : null,
    fetchedCount: row.fetched_count,
    insertedCount: row.inserted_count,
    updatedCount: row.updated_count,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    application: { id: row.application_public_id, name: row.application_name },
    store: {
      storeType: row.store_type,
      externalAppId: row.external_app_id,
      displayName: row.store_display_name,
    },
  };
}

export async function listSyncTasks(
  c: AppContext,
  query: SyncTaskQuery,
): Promise<Page<PublicSyncTask>> {
  const workspace = c.get('workspace')!;
  const conditions = ['t.workspace_id = ?'];
  const binds: unknown[] = [workspace.id];

  if (query.status) {
    conditions.push('t.status = ?');
    binds.push(query.status);
  }
  if (query.storeType) {
    conditions.push('sa.store_type = ?');
    binds.push(query.storeType);
  }
  if (query.applicationId) {
    conditions.push('app.public_id = ?');
    binds.push(query.applicationId);
  }
  if (query.days) {
    const since = new Date(Date.now() - query.days * 86_400_000).toISOString();
    conditions.push('t.created_at >= ?');
    binds.push(since);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const [rows, total] = await Promise.all([
    c.env.DB.prepare(
      `SELECT ${SELECT_COLUMNS} ${JOIN} ${where} ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`,
    )
      .bind(...binds, query.pageSize, (query.page - 1) * query.pageSize)
      .all<TaskRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS total ${JOIN} ${where}`)
      .bind(...binds)
      .first<{ total: number }>(),
  ]);

  return {
    items: rows.results.map(toPublicTask),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(total?.total ?? 0),
  };
}

export async function getSyncTask(c: AppContext, publicId: string): Promise<PublicSyncTaskDetail> {
  const workspace = c.get('workspace')!;
  const row = await c.env.DB.prepare(
    `SELECT ${SELECT_COLUMNS}, t.id AS task_id ${JOIN} WHERE t.workspace_id = ? AND t.public_id = ?`,
  )
    .bind(workspace.id, publicId)
    .first<TaskRow & { task_id: number }>();
  if (!row) throw DomainError.notFound(TASK_NOT_FOUND[0], TASK_NOT_FOUND[1]);

  const attempts = await c.env.DB.prepare(
    `SELECT attempt_no, status, started_at, finished_at, duration_ms, fetched_count,
            inserted_count, updated_count, error_code, error_message, debug
       FROM review_task_attempts WHERE task_id = ? ORDER BY attempt_no ASC`,
  )
    .bind(row.task_id)
    .all<AttemptRow>();

  return {
    ...toPublicTask(row),
    attemptHistory: attempts.results.map((attempt) => ({
      attemptNo: attempt.attempt_no,
      status: attempt.status,
      startedAt: attempt.started_at,
      finishedAt: attempt.finished_at,
      durationMs: attempt.duration_ms,
      fetchedCount: attempt.fetched_count,
      insertedCount: attempt.inserted_count,
      updatedCount: attempt.updated_count,
      errorCode: attempt.error_code,
      errorMessage: attempt.error_message,
      debug: parseDebug(attempt.debug),
    })),
  };
}
