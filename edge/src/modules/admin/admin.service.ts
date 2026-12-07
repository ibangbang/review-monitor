import { and, desc, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import {
  adminUsers,
  applications,
  auditLogs,
  notificationOutbox,
  reviewTaskAttempts,
  reviewTasks,
  storeApps,
  users,
  workspaces,
  type ReviewTaskRow,
} from '../../db/schema';
import { hashPassword } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { nowIso } from '../../lib/time';
import type {
  ApplicationQuery,
  AuditLogQuery,
  RangeQuery,
  TaskQuery,
  UserQuery,
  WorkspaceQuery,
} from './admin.schema';
import { STORE_LABELS, STORE_TYPES } from './admin.schema';
import { recordAdminAudit } from './admin.middleware';

type BindValue = string | number | null;

function num(value: unknown): number {
  return Number(value ?? 0);
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(',');
}

async function queryAll<T>(c: AppContext, statement: string, params: BindValue[] = []): Promise<T[]> {
  const prepared = c.env.DB.prepare(statement);
  const bound = params.length ? prepared.bind(...params) : prepared;
  const result = await bound.all<T>();
  return result.results ?? [];
}

function parseSummary(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export async function overview(c: AppContext) {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const rows = await queryAll<Record<string, unknown>>(
    c,
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM users WHERE status = 'active') AS activeUsers,
       (SELECT COUNT(*) FROM workspaces WHERE status = 'active') AS workspaces,
       (SELECT COUNT(*) FROM applications WHERE status = 'active') AS applications,
       (SELECT COUNT(*) FROM store_apps WHERE status = 'active') AS storeApps,
       (SELECT COUNT(*) FROM reviews) AS reviews,
       (SELECT COUNT(*) FROM reviews WHERE first_seen_at >= ?) AS reviews24h,
       (SELECT COUNT(*) FROM review_tasks WHERE status = 'pending') AS pendingTasks,
       (SELECT COUNT(*) FROM review_tasks WHERE status = 'running') AS runningTasks,
       (SELECT COUNT(*) FROM review_tasks WHERE status = 'failed' AND updated_at >= ?) AS failedTasks24h,
       (SELECT COUNT(*) FROM notification_outbox WHERE status = 'pending') AS pendingNotifications,
       (SELECT COUNT(*) FROM notification_outbox WHERE status = 'failed' AND updated_at >= ?) AS failedNotifications24h,
       (SELECT COUNT(*) FROM store_connections WHERE status = 'invalid') AS invalidConnections,
       (SELECT MAX(last_synced_at) FROM store_sync_configs) AS lastSyncedAt`,
    [since24h, since24h, since24h],
  );
  const row = rows[0] ?? {};
  return {
    asOf: nowIso(),
    totals: {
      users: num(row.users),
      activeUsers: num(row.activeUsers),
      workspaces: num(row.workspaces),
      applications: num(row.applications),
      storeApps: num(row.storeApps),
      reviews: num(row.reviews),
      reviews24h: num(row.reviews24h),
      pendingTasks: num(row.pendingTasks),
      runningTasks: num(row.runningTasks),
      failedTasks24h: num(row.failedTasks24h),
      pendingNotifications: num(row.pendingNotifications),
      failedNotifications24h: num(row.failedNotifications24h),
      invalidConnections: num(row.invalidConnections),
      lastSyncedAt: (row.lastSyncedAt as string | null) ?? null,
    },
  };
}

export async function listUsers(c: AppContext, query: UserQuery) {
  const db = c.get('db');
  const conds: SQL[] = [];
  if (query.status) conds.push(eq(users.status, query.status));
  if (query.keyword) {
    const keyword = `%${query.keyword.trim()}%`;
    const clause = or(like(users.email, keyword), like(users.displayName, keyword));
    if (clause) conds.push(clause);
  }
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select()
    .from(users)
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [countRow] = await db.select({ value: sql<number>`count(*)` }).from(users).where(where);
  const ids = rows.map((row) => row.id);
  const memberships = ids.length
    ? await queryAll<{ userId: number; count: number }>(
        c,
        `SELECT user_id AS userId, COUNT(*) AS count FROM workspace_members
         WHERE user_id IN (${placeholders(ids.length)}) AND status = 'active'
         GROUP BY user_id`,
        ids,
      )
    : [];
  const membershipMap = new Map(memberships.map((row) => [Number(row.userId), num(row.count)]));
  return {
    items: rows.map((user) => ({
      id: user.publicId,
      email: user.email,
      displayName: user.displayName,
      status: user.status,
      workspaceCount: membershipMap.get(user.id) ?? 0,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    })),
    page: query.page,
    pageSize: query.pageSize,
    total: num(countRow?.value),
  };
}

export async function resetUserPassword(c: AppContext, publicId: string, password: string) {
  const db = c.get('db');
  const [user] = await db.select().from(users).where(eq(users.publicId, publicId)).limit(1);
  if (!user) throw DomainError.notFound('USER_NOT_FOUND', 'User not found');
  const now = nowIso();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).bind(
      await hashPassword(password),
      now,
      user.id,
    ),
    c.env.DB.prepare(
      `UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
    ).bind(now, user.id),
  ]);
  const revoked = Number((results[1]?.meta as { changes?: number } | undefined)?.changes ?? 0);
  await recordAdminAudit(c, 'user.reset_password', 'user', user.publicId, null, {
    sessionsRevoked: revoked,
  });
  return { userPublicId: user.publicId, resetAt: now };
}

export async function listWorkspaces(c: AppContext, query: WorkspaceQuery) {
  const db = c.get('db');
  const conds: SQL[] = [];
  if (query.status) conds.push(eq(workspaces.status, query.status));
  if (query.keyword) conds.push(like(workspaces.name, `%${query.keyword.trim()}%`));
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select()
    .from(workspaces)
    .where(where)
    .orderBy(desc(workspaces.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [countRow] = await db.select({ value: sql<number>`count(*)` }).from(workspaces).where(where);
  const ids = rows.map((row) => row.id);
  const ownerIds = [...new Set(rows.map((row) => row.ownerUserId))];
  const [owners, appCounts, reviewCounts, memberCounts] = await Promise.all([
    ownerIds.length ? db.select().from(users).where(inArray(users.id, ownerIds)) : [],
    ids.length
      ? queryAll<{ workspaceId: number; count: number }>(
          c,
          `SELECT workspace_id AS workspaceId, COUNT(*) AS count FROM applications
           WHERE workspace_id IN (${placeholders(ids.length)}) GROUP BY workspace_id`,
          ids,
        )
      : [],
    ids.length
      ? queryAll<{ workspaceId: number; count: number }>(
          c,
          `SELECT workspace_id AS workspaceId, COUNT(*) AS count FROM reviews
           WHERE workspace_id IN (${placeholders(ids.length)}) GROUP BY workspace_id`,
          ids,
        )
      : [],
    ids.length
      ? queryAll<{ workspaceId: number; count: number }>(
          c,
          `SELECT workspace_id AS workspaceId, COUNT(*) AS count FROM workspace_members
           WHERE workspace_id IN (${placeholders(ids.length)}) AND status = 'active'
           GROUP BY workspace_id`,
          ids,
        )
      : [],
  ]);
  const ownerById = new Map(owners.map((owner) => [owner.id, owner]));
  const appMap = new Map(appCounts.map((row) => [Number(row.workspaceId), num(row.count)]));
  const reviewMap = new Map(reviewCounts.map((row) => [Number(row.workspaceId), num(row.count)]));
  const memberMap = new Map(memberCounts.map((row) => [Number(row.workspaceId), num(row.count)]));
  return {
    items: rows.map((workspace) => {
      const owner = ownerById.get(workspace.ownerUserId);
      return {
        id: workspace.publicId,
        name: workspace.name,
        status: workspace.status,
        owner: owner
          ? { id: owner.publicId, email: owner.email, displayName: owner.displayName }
          : null,
        applicationCount: appMap.get(workspace.id) ?? 0,
        reviewCount: reviewMap.get(workspace.id) ?? 0,
        memberCount: memberMap.get(workspace.id) ?? 0,
        createdAt: workspace.createdAt,
        updatedAt: workspace.updatedAt,
      };
    }),
    page: query.page,
    pageSize: query.pageSize,
    total: num(countRow?.value),
  };
}

export async function listApplications(c: AppContext, query: ApplicationQuery) {
  const db = c.get('db');
  const conds: SQL[] = [];
  if (query.keyword) {
    const keyword = `%${query.keyword.trim()}%`;
    const clause = or(
      like(applications.name, keyword),
      like(applications.bundleId, keyword),
      like(applications.packageName, keyword),
    );
    if (clause) conds.push(clause);
  }
  if (query.storeType) {
    conds.push(
      sql`EXISTS (SELECT 1 FROM store_apps sa WHERE sa.application_id = ${applications.id} AND sa.store_type = ${query.storeType})`,
    );
  }
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select()
    .from(applications)
    .where(where)
    .orderBy(desc(applications.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(applications)
    .where(where);
  const ids = rows.map((row) => row.id);
  const workspaceIds = [...new Set(rows.map((row) => row.workspaceId))];
  const [workspaceRows, storeAppRows, reviewCounts] = await Promise.all([
    workspaceIds.length ? db.select().from(workspaces).where(inArray(workspaces.id, workspaceIds)) : [],
    ids.length ? db.select().from(storeApps).where(inArray(storeApps.applicationId, ids)) : [],
    ids.length
      ? queryAll<{ applicationId: number; count: number; avgRating: number | null }>(
          c,
          `SELECT application_id AS applicationId, COUNT(*) AS count, AVG(rating) AS avgRating
           FROM reviews WHERE application_id IN (${placeholders(ids.length)})
           GROUP BY application_id`,
          ids,
        )
      : [],
  ]);
  const workspaceById = new Map(workspaceRows.map((workspace) => [workspace.id, workspace]));
  const storeAppsByApp = new Map<number, typeof storeAppRows>();
  for (const storeApp of storeAppRows) {
    const list = storeAppsByApp.get(storeApp.applicationId) ?? [];
    list.push(storeApp);
    storeAppsByApp.set(storeApp.applicationId, list);
  }
  const reviewMap = new Map(reviewCounts.map((row) => [Number(row.applicationId), row]));
  return {
    items: rows.map((application) => {
      const workspace = workspaceById.get(application.workspaceId);
      const review = reviewMap.get(application.id);
      return {
        id: application.publicId,
        name: application.name,
        iconUrl: application.iconUrl,
        bundleId: application.bundleId,
        packageName: application.packageName,
        status: application.status,
        workspace: workspace ? { id: workspace.publicId, name: workspace.name } : null,
        storeApps: (storeAppsByApp.get(application.id) ?? []).map((storeApp) => ({
          id: storeApp.publicId,
          storeType: storeApp.storeType,
          externalAppId: storeApp.externalAppId,
          status: storeApp.status,
        })),
        reviewCount: num(review?.count),
        averageRating:
          review?.avgRating == null ? null : Number(Number(review.avgRating).toFixed(2)),
        createdAt: application.createdAt,
      };
    }),
    page: query.page,
    pageSize: query.pageSize,
    total: num(countRow?.value),
  };
}

export async function contentStats(c: AppContext, query: RangeQuery) {
  const days = query.days ?? 30;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [totalRows, ratingRows, storeRows, countryRows, trendRows, statusRows, scaleRows] =
    await Promise.all([
      queryAll<Record<string, unknown>>(
        c,
        `SELECT COUNT(*) AS total, AVG(rating) AS averageRating, SUM(rating <= 2) AS lowRating FROM reviews`,
      ),
      queryAll<Record<string, unknown>>(
        c,
        `SELECT rating, COUNT(*) AS count FROM reviews GROUP BY rating ORDER BY rating DESC`,
      ),
      queryAll<Record<string, unknown>>(
        c,
        `SELECT store_type AS storeType, COUNT(*) AS reviews, SUM(rating <= 2) AS lowRating, AVG(rating) AS averageRating
         FROM reviews GROUP BY store_type`,
      ),
      queryAll<Record<string, unknown>>(
        c,
        `SELECT country_code AS countryCode, COUNT(*) AS reviews, SUM(rating <= 2) AS lowRating
         FROM reviews WHERE country_code IS NOT NULL AND country_code <> ''
         GROUP BY country_code ORDER BY reviews DESC LIMIT 8`,
      ),
      queryAll<Record<string, unknown>>(
        c,
        `SELECT substr(source_created_at, 1, 10) AS bucket, COUNT(*) AS reviews, SUM(rating <= 2) AS lowRating
         FROM reviews WHERE source_created_at >= ?
         GROUP BY bucket ORDER BY bucket`,
        [cutoff],
      ),
      queryAll<Record<string, unknown>>(
        c,
        `SELECT internal_status AS status, COUNT(*) AS count FROM reviews GROUP BY internal_status`,
      ),
      queryAll<Record<string, unknown>>(
        c,
        `SELECT
           (SELECT COUNT(*) FROM applications) AS applications,
           (SELECT COUNT(*) FROM store_apps) AS storeApps,
           (SELECT COUNT(*) FROM workspaces WHERE status = 'active') AS workspaces,
           (SELECT COUNT(*) FROM reviews WHERE first_seen_at >= ?) AS reviews24h`,
        [cutoff24h],
      ),
    ]);
  const total = num(totalRows[0]?.total);
  const lowRating = num(totalRows[0]?.lowRating);
  const scale = scaleRows[0] ?? {};
  const countByRating = new Map(ratingRows.map((row) => [num(row.rating), num(row.count)]));
  const trend = trendRows.map((row) => ({
    bucket: String(row.bucket),
    reviews: num(row.reviews),
    lowRating: num(row.lowRating),
  }));
  return {
    asOf: nowIso(),
    days,
    totals: {
      reviews: total,
      lowRating,
      lowRatingRatio: total ? lowRating / total : 0,
      averageRating: Number(Number(totalRows[0]?.averageRating ?? 0).toFixed(2)),
      reviewsInRange: trend.reduce((sum, point) => sum + point.reviews, 0),
      applications: num(scale.applications),
      storeApps: num(scale.storeApps),
      workspaces: num(scale.workspaces),
      reviews24h: num(scale.reviews24h),
    },
    ratingDistribution: [5, 4, 3, 2, 1].map((rating) => {
      const count = countByRating.get(rating) ?? 0;
      return { rating, count, ratio: total ? count / total : 0 };
    }),
    byStore: storeRows.map((row) => ({
      storeType: String(row.storeType),
      label:
        STORE_LABELS[row.storeType as keyof typeof STORE_LABELS] ?? String(row.storeType),
      reviews: num(row.reviews),
      lowRating: num(row.lowRating),
      averageRating: Number(Number(row.averageRating ?? 0).toFixed(2)),
    })),
    byCountry: countryRows.map((row) => ({
      countryCode: String(row.countryCode),
      reviews: num(row.reviews),
      lowRating: num(row.lowRating),
    })),
    trend,
    byStatus: statusRows.map((row) => ({ status: String(row.status), count: num(row.count) })),
  };
}

export async function listTasks(c: AppContext, query: TaskQuery) {
  const db = c.get('db');
  const conds: SQL[] = [];
  if (query.status) conds.push(eq(reviewTasks.status, query.status));
  if (query.workspaceId) {
    const [workspace] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.publicId, query.workspaceId))
      .limit(1);
    if (!workspace) {
      return { items: [], page: query.page, pageSize: query.pageSize, total: 0 };
    }
    conds.push(eq(reviewTasks.workspaceId, workspace.id));
  }
  if (query.storeAppId) {
    const [storeApp] = await db
      .select({ id: storeApps.id })
      .from(storeApps)
      .where(eq(storeApps.publicId, query.storeAppId))
      .limit(1);
    if (!storeApp) {
      return { items: [], page: query.page, pageSize: query.pageSize, total: 0 };
    }
    conds.push(eq(reviewTasks.storeAppId, storeApp.id));
  }
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select()
    .from(reviewTasks)
    .where(where)
    .orderBy(desc(reviewTasks.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(reviewTasks)
    .where(where);
  return {
    items: await decorateTasks(c, rows),
    page: query.page,
    pageSize: query.pageSize,
    total: num(countRow?.value),
  };
}

async function decorateTasks(c: AppContext, rows: ReviewTaskRow[]) {
  if (!rows.length) return [];
  const db = c.get('db');
  const storeAppIds = [...new Set(rows.map((row) => row.storeAppId))];
  const workspaceIds = [...new Set(rows.map((row) => row.workspaceId))];
  const [storeAppRows, workspaceRows] = await Promise.all([
    db.select().from(storeApps).where(inArray(storeApps.id, storeAppIds)),
    db.select().from(workspaces).where(inArray(workspaces.id, workspaceIds)),
  ]);
  const applicationIds = [...new Set(storeAppRows.map((storeApp) => storeApp.applicationId))];
  const applicationRows = applicationIds.length
    ? await db.select().from(applications).where(inArray(applications.id, applicationIds))
    : [];
  const storeAppById = new Map(storeAppRows.map((storeApp) => [storeApp.id, storeApp]));
  const workspaceById = new Map(workspaceRows.map((workspace) => [workspace.id, workspace]));
  const applicationById = new Map(applicationRows.map((application) => [application.id, application]));
  return rows.map((task) => {
    const storeApp = storeAppById.get(task.storeAppId);
    const workspace = workspaceById.get(task.workspaceId);
    const application = storeApp ? applicationById.get(storeApp.applicationId) : undefined;
    return {
      id: task.publicId,
      taskType: task.taskType,
      status: task.status,
      priority: task.priority,
      attempts: task.attempts,
      maxAttempts: task.maxAttempts,
      scheduledAt: task.scheduledAt,
      nextRetryAt: task.nextRetryAt,
      startedAt: task.startedAt,
      finishedAt: task.finishedAt,
      lockedUntil: task.lockedUntil,
      fetchedCount: task.fetchedCount,
      insertedCount: task.insertedCount,
      updatedCount: task.updatedCount,
      errorCode: task.errorCode,
      errorMessage: task.errorMessage,
      workspace: workspace ? { id: workspace.publicId, name: workspace.name } : null,
      application: application ? { id: application.publicId, name: application.name } : null,
      storeApp: storeApp
        ? {
            id: storeApp.publicId,
            storeType: storeApp.storeType,
            externalAppId: storeApp.externalAppId,
          }
        : null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  });
}

async function findTask(c: AppContext, publicId: string): Promise<ReviewTaskRow> {
  const [task] = await c
    .get('db')
    .select()
    .from(reviewTasks)
    .where(eq(reviewTasks.publicId, publicId))
    .limit(1);
  if (!task) throw DomainError.notFound('REVIEW_TASK_NOT_FOUND', 'Review task not found');
  return task;
}

export async function taskDetail(c: AppContext, publicId: string) {
  const task = await findTask(c, publicId);
  const [decorated] = await decorateTasks(c, [task]);
  const attempts = await c
    .get('db')
    .select()
    .from(reviewTaskAttempts)
    .where(eq(reviewTaskAttempts.taskId, task.id))
    .orderBy(desc(reviewTaskAttempts.attemptNo));
  return {
    ...decorated,
    attempts: attempts.map((attempt) => ({
      attemptNo: attempt.attemptNo,
      status: attempt.status,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
      durationMs: attempt.durationMs,
      fetchedCount: attempt.fetchedCount,
      insertedCount: attempt.insertedCount,
      updatedCount: attempt.updatedCount,
      errorCode: attempt.errorCode,
      errorMessage: attempt.errorMessage,
    })),
  };
}

export async function retryTask(c: AppContext, publicId: string) {
  const task = await findTask(c, publicId);
  if (task.status !== 'failed' && task.status !== 'cancelled') {
    throw DomainError.conflict('TASK_NOT_RETRYABLE', 'Only failed or cancelled tasks can be retried');
  }
  const before = { status: task.status, attempts: task.attempts, errorCode: task.errorCode };
  const now = nowIso();
  const maxAttempts = task.attempts >= task.maxAttempts ? task.attempts + 1 : task.maxAttempts;
  await c
    .get('db')
    .update(reviewTasks)
    .set({
      status: 'pending',
      nextRetryAt: now,
      scheduledAt: now,
      lockedUntil: null,
      workerRequestId: null,
      errorCode: null,
      errorMessage: null,
      finishedAt: null,
      maxAttempts,
      updatedAt: now,
    })
    .where(eq(reviewTasks.id, task.id));
  await recordAdminAudit(c, 'review_task.retry', 'review_task', task.publicId, before, {
    status: 'pending',
  });
  return taskDetail(c, publicId);
}

export async function syncHealth(c: AppContext) {
  const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const cutoff7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const [typeRows, statusRows, configRows, storeAppRows, errorRows] = await Promise.all([
    queryAll<Record<string, unknown>>(
      c,
      `SELECT store_type AS storeType,
              COUNT(*) AS connections,
              SUM(status = 'active') AS active,
              SUM(status = 'invalid') AS invalid
       FROM store_connections GROUP BY store_type`,
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT status, COUNT(*) AS count FROM store_connections GROUP BY status`,
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT COUNT(*) AS total,
              SUM(enabled = 1) AS enabled,
              SUM(last_synced_at IS NULL) AS neverSynced,
              SUM(last_synced_at >= ?) AS syncedLast24h,
              SUM(last_synced_at IS NOT NULL AND last_synced_at < ?) AS staleOver7d,
              MAX(last_synced_at) AS lastSyncedAt
       FROM store_sync_configs`,
      [cutoff24h, cutoff7d],
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT store_type AS storeType, COUNT(*) AS storeApps FROM store_apps GROUP BY store_type`,
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT error_code AS errorCode, COUNT(*) AS count, MAX(updated_at) AS lastAt
       FROM review_tasks
       WHERE status = 'failed' AND updated_at >= ?
       GROUP BY error_code ORDER BY count DESC LIMIT 10`,
      [cutoff24h],
    ),
  ]);
  const appByType = new Map(storeAppRows.map((row) => [String(row.storeType), num(row.storeApps)]));
  const summary = STORE_TYPES.map((storeType) => {
    const row = typeRows.find((item) => String(item.storeType) === storeType);
    return {
      storeType,
      label: STORE_LABELS[storeType],
      connections: num(row?.connections),
      active: num(row?.active),
      invalid: num(row?.invalid),
      storeApps: appByType.get(storeType) ?? 0,
    };
  });
  const config = configRows[0] ?? {};
  const connectionStatuses = statusRows.map((row) => ({
    status: String(row.status),
    count: num(row.count),
  }));
  const connections = connectionStatuses.reduce((sum, row) => sum + row.count, 0);
  return {
    asOf: nowIso(),
    connections: {
      total: connections,
      active: connectionStatuses.find((row) => row.status === 'active')?.count ?? 0,
      invalid: connectionStatuses.find((row) => row.status === 'invalid')?.count ?? 0,
      byStatus: connectionStatuses,
      byStore: summary,
    },
    syncConfigs: {
      total: num(config.total),
      enabled: num(config.enabled),
      neverSynced: num(config.neverSynced),
      syncedLast24h: num(config.syncedLast24h),
      staleOver7d: num(config.staleOver7d),
      lastSyncedAt: (config.lastSyncedAt as string | null) ?? null,
    },
    failedTasks24h: errorRows.reduce((sum, row) => sum + num(row.count), 0),
    topErrors: errorRows.map((row) => ({
      errorCode: String(row.errorCode ?? 'UNKNOWN'),
      count: num(row.count),
      lastAt: (row.lastAt as string | null) ?? null,
    })),
  };
}

export async function notificationStats(c: AppContext, query: RangeQuery) {
  const days = query.days ?? 7;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const [statusRows, channelRows, errorRows, failureRows] = await Promise.all([
    queryAll<Record<string, unknown>>(
      c,
      `SELECT status, COUNT(*) AS count FROM notification_outbox
       WHERE created_at >= ? GROUP BY status`,
      [cutoff],
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT nc.channel_type AS channelType, o.status AS status, COUNT(*) AS count
       FROM notification_outbox o
       JOIN notification_channels nc ON nc.id = o.channel_id
       WHERE o.created_at >= ?
       GROUP BY nc.channel_type, o.status`,
      [cutoff],
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT error_code AS errorCode, COUNT(*) AS count, MAX(updated_at) AS lastAt
       FROM notification_outbox
       WHERE status = 'failed' AND updated_at >= ?
       GROUP BY error_code ORDER BY count DESC LIMIT 10`,
      [cutoff],
    ),
    queryAll<Record<string, unknown>>(
      c,
      `SELECT public_id AS id, status, attempts, max_attempts AS maxAttempts, error_code AS errorCode,
              next_retry_at AS nextRetryAt, created_at AS createdAt, updated_at AS updatedAt
       FROM notification_outbox WHERE status = 'failed'
       ORDER BY updated_at DESC LIMIT 20`,
    ),
  ]);
  const byStatus = statusRows.map((row) => ({ status: String(row.status), count: num(row.count) }));
  const channelMap = new Map<
    string,
    { channelType: string; total: number; sent: number; failed: number; pending: number }
  >();
  for (const row of channelRows) {
    const channelType = String(row.channelType);
    const entry = channelMap.get(channelType) ?? {
      channelType,
      total: 0,
      sent: 0,
      failed: 0,
      pending: 0,
    };
    const count = num(row.count);
    entry.total += count;
    if (row.status === 'sent') entry.sent += count;
    else if (row.status === 'failed') entry.failed += count;
    else entry.pending += count;
    channelMap.set(channelType, entry);
  }
  return {
    asOf: nowIso(),
    days,
    totals: {
      total: byStatus.reduce((sum, row) => sum + row.count, 0),
      sent: byStatus.find((row) => row.status === 'sent')?.count ?? 0,
      failed: byStatus.find((row) => row.status === 'failed')?.count ?? 0,
      pending: byStatus.find((row) => row.status === 'pending')?.count ?? 0,
    },
    byStatus,
    byChannel: [...channelMap.values()].sort((a, b) => b.total - a.total),
    topErrors: errorRows.map((row) => ({
      errorCode: String(row.errorCode ?? 'UNKNOWN'),
      count: num(row.count),
      lastAt: (row.lastAt as string | null) ?? null,
    })),
    recentFailures: failureRows.map((row) => ({
      id: String(row.id),
      status: String(row.status),
      attempts: num(row.attempts),
      maxAttempts: num(row.maxAttempts),
      errorCode: String(row.errorCode ?? 'UNKNOWN'),
      nextRetryAt: (row.nextRetryAt as string | null) ?? null,
      createdAt: row.createdAt as string,
      updatedAt: row.updatedAt as string,
    })),
  };
}

export async function retryNotification(c: AppContext, publicId: string) {
  const db = c.get('db');
  const [entry] = await db
    .select()
    .from(notificationOutbox)
    .where(eq(notificationOutbox.publicId, publicId))
    .limit(1);
  if (!entry) {
    throw DomainError.notFound('NOTIFICATION_NOT_FOUND', 'Notification not found');
  }
  if (entry.status !== 'failed') {
    throw DomainError.conflict(
      'NOTIFICATION_NOT_RETRYABLE',
      'Only failed notifications can be retried',
    );
  }
  const before = { status: entry.status, attempts: entry.attempts, errorCode: entry.errorCode };
  const now = nowIso();
  const maxAttempts =
    entry.attempts >= entry.maxAttempts ? entry.attempts + 1 : entry.maxAttempts;
  await db
    .update(notificationOutbox)
    .set({
      status: 'pending',
      nextRetryAt: now,
      lockedUntil: null,
      errorCode: null,
      errorMessage: null,
      maxAttempts,
      updatedAt: now,
    })
    .where(eq(notificationOutbox.id, entry.id));
  await recordAdminAudit(c, 'notification.retry', 'notification', entry.publicId, before, {
    status: 'pending',
  });
  return { id: entry.publicId, status: 'pending', nextRetryAt: now };
}

export async function systemHealth(c: AppContext) {
  const started = Date.now();
  let databaseOk = true;
  let databaseLatencyMs = 0;
  try {
    await c.env.DB.prepare('SELECT 1').first();
    databaseLatencyMs = Date.now() - started;
  } catch {
    databaseOk = false;
  }
  const now = nowIso();
  const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const rows = await queryAll<Record<string, unknown>>(
    c,
    `SELECT
       (SELECT COUNT(*) FROM review_tasks WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?)) AS pendingTasks,
       (SELECT COUNT(*) FROM review_tasks WHERE status = 'running' AND locked_until < ?) AS stuckTasks,
       (SELECT COUNT(*) FROM review_tasks WHERE status = 'failed' AND updated_at >= ?) AS failedTasks24h,
       (SELECT COUNT(*) FROM notification_outbox WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= ?)) AS pendingNotifications,
       (SELECT COUNT(*) FROM notification_outbox WHERE status = 'failed' AND updated_at >= ?) AS failedNotifications24h,
       (SELECT MAX(last_synced_at) FROM store_sync_configs) AS lastSyncedAt,
       (SELECT COUNT(*) FROM store_sync_configs WHERE enabled = 1) AS enabledSyncs`,
    [now, now, cutoff24h, now, cutoff24h],
  );
  const row = rows[0] ?? {};
  return {
    asOf: nowIso(),
    database: { ok: databaseOk, latencyMs: databaseLatencyMs },
    queue: {
      pendingTasks: num(row.pendingTasks),
      stuckTasks: num(row.stuckTasks),
      failedTasks24h: num(row.failedTasks24h),
    },
    notifications: {
      pending: num(row.pendingNotifications),
      failed24h: num(row.failedNotifications24h),
    },
    sync: {
      lastSyncedAt: (row.lastSyncedAt as string | null) ?? null,
      enabledConfigs: num(row.enabledSyncs),
    },
    // Workers 没有 process：保留字段以兼容 dash，数值取中性常量。
    process: {
      uptimeSeconds: 0,
      memoryRssMb: 0,
      nodeVersion: 'workerd',
    },
  };
}

export async function listAuditLogs(c: AppContext, query: AuditLogQuery) {
  const db = c.get('db');
  const conds: SQL[] = [];
  if (query.actorType) conds.push(eq(auditLogs.actorType, query.actorType));
  if (query.action) conds.push(like(auditLogs.action, `%${query.action}%`));
  if (query.resourceType) conds.push(eq(auditLogs.resourceType, query.resourceType));
  if (query.from) conds.push(sql`${auditLogs.createdAt} >= ${new Date(query.from).toISOString()}`);
  if (query.to) conds.push(sql`${auditLogs.createdAt} <= ${new Date(query.to).toISOString()}`);
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select()
    .from(auditLogs)
    .where(where)
    .orderBy(desc(auditLogs.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [countRow] = await db
    .select({ value: sql<number>`count(*)` })
    .from(auditLogs)
    .where(where);
  const adminIds = [...new Set(rows.map((row) => row.adminUserId).filter((id): id is number => Boolean(id)))];
  const userIds = [...new Set(rows.map((row) => row.actorUserId).filter((id): id is number => Boolean(id)))];
  const [adminRows, userRows] = await Promise.all([
    adminIds.length ? db.select().from(adminUsers).where(inArray(adminUsers.id, adminIds)) : [],
    userIds.length ? db.select().from(users).where(inArray(users.id, userIds)) : [],
  ]);
  const adminById = new Map(adminRows.map((admin) => [admin.id, admin]));
  const userById = new Map(userRows.map((user) => [user.id, user]));
  return {
    items: rows.map((log) => {
      const admin = log.adminUserId ? adminById.get(log.adminUserId) : undefined;
      const user = log.actorUserId ? userById.get(log.actorUserId) : undefined;
      return {
        id: String(log.id),
        actorType: log.actorType,
        actor: admin
          ? { id: admin.publicId, email: admin.email, displayName: admin.displayName }
          : user
            ? { id: user.publicId, email: user.email, displayName: user.displayName }
            : null,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        beforeSummary: parseSummary(log.beforeSummary),
        afterSummary: parseSummary(log.afterSummary),
        ip: log.ip,
        createdAt: log.createdAt,
      };
    }),
    page: query.page,
    pageSize: query.pageSize,
    total: num(countRow?.value),
  };
}
