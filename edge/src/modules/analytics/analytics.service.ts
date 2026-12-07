import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { nowIso } from '../../lib/time';
import type {
  AnalyticsRangeQuery,
  SyncHealthQuery,
  TrendQuery,
} from './analytics.schema';

const DEFAULT_RANGE_DAYS = 30;
const MAX_RANGE_DAYS = 366;

interface Range {
  from: Date;
  to: Date;
}

export async function overview(c: AppContext, query: AnalyticsRangeQuery) {
  const workspace = c.get('workspace')!;
  const range = resolveRange(query);
  const applicationId = await resolveApplication(c, workspace.id, query.applicationId);
  const scopeSql = applicationId ? ' AND application_id = ?' : '';
  const scopeParams = applicationId ? [applicationId] : [];
  const fromIso = range.from.toISOString();
  const toIso = range.to.toISOString();

  const current = await c.env.DB.prepare(
    `SELECT COUNT(*) AS reviewCount,
            COALESCE(SUM(CASE WHEN rating <= 2 THEN 1 ELSE 0 END), 0) AS lowRatingCount,
            AVG(rating) AS averageRating
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ? AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}`,
  )
    .bind(workspace.id, fromIso, toIso, ...scopeParams)
    .first<{ reviewCount: number; lowRatingCount: number; averageRating: number | null }>();

  const span = range.to.getTime() - range.from.getTime();
  const previousFrom = new Date(range.from.getTime() - span).toISOString();
  const previous = await c.env.DB.prepare(
    `SELECT COUNT(*) AS reviewCount
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at < ? AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}`,
  )
    .bind(workspace.id, previousFrom, fromIso, ...scopeParams)
    .first<{ reviewCount: number }>();

  const pending = await c.env.DB.prepare(
    `SELECT COUNT(*) AS pendingCount
       FROM reviews
      WHERE workspace_id = ? AND internal_status IN ('unprocessed', 'processing') AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}`,
  )
    .bind(workspace.id, ...scopeParams)
    .first<{ pendingCount: number }>();

  const counts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM applications WHERE workspace_id = ? AND status = 'active') AS applicationCount,
       (SELECT COUNT(*) FROM store_apps WHERE workspace_id = ? AND status = 'active') AS storeAppCount`,
  )
    .bind(workspace.id, workspace.id)
    .first<{ applicationCount: number; storeAppCount: number }>();

  const sync = await c.env.DB.prepare(
    'SELECT MAX(last_synced_at) AS lastSyncedAt FROM store_sync_configs WHERE workspace_id = ?',
  )
    .bind(workspace.id)
    .first<{ lastSyncedAt: string | null }>();

  const reviewCount = Number(current?.reviewCount ?? 0);
  const previousCount = Number(previous?.reviewCount ?? 0);
  const lowRatingCount = Number(current?.lowRatingCount ?? 0);

  return {
    asOf: nowIso(),
    range: { from: fromIso, to: toIso },
    scope: { applicationId: query.applicationId ?? null },
    totals: {
      reviewCount,
      previousReviewCount: previousCount,
      changePercent:
        previousCount === 0
          ? null
          : Number((((reviewCount - previousCount) / previousCount) * 100).toFixed(1)),
      lowRatingCount,
      lowRatingRatio:
        reviewCount === 0 ? null : Number(((lowRatingCount / reviewCount) * 100).toFixed(1)),
      averageRating:
        current?.averageRating == null ? null : Number(Number(current.averageRating).toFixed(2)),
      pendingCount: Number(pending?.pendingCount ?? 0),
      applicationCount: Number(counts?.applicationCount ?? 0),
      storeAppCount: Number(counts?.storeAppCount ?? 0),
      lastSyncedAt: sync?.lastSyncedAt ?? null,
    },
  };
}

export async function trend(c: AppContext, query: TrendQuery) {
  const workspace = c.get('workspace')!;
  const range = resolveRange(query);
  const applicationId = await resolveApplication(c, workspace.id, query.applicationId);
  const granularity = query.granularity ?? 'day';
  const bucket =
    granularity === 'week'
      ? "strftime('%Y-W%W', source_created_at)"
      : "strftime('%Y-%m-%d', source_created_at)";
  const params: Array<string | number> = [
    workspace.id,
    range.from.toISOString(),
    range.to.toISOString(),
  ];
  let scopeSql = '';
  if (applicationId) {
    scopeSql = ' AND application_id = ?';
    params.push(applicationId);
  }

  const rows = await c.env.DB.prepare(
    `SELECT ${bucket} AS bucket,
            COUNT(*) AS reviewCount,
            AVG(rating) AS averageRating,
            COALESCE(SUM(CASE WHEN rating <= 2 THEN 1 ELSE 0 END), 0) AS lowRatingCount
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ? AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}
      GROUP BY bucket
      ORDER BY bucket ASC`,
  )
    .bind(...params)
    .all<{
      bucket: string;
      reviewCount: number;
      averageRating: number | null;
      lowRatingCount: number;
    }>();

  return {
    asOf: nowIso(),
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    granularity,
    scope: { applicationId: query.applicationId ?? null },
    points: rows.results.map((row) => ({
      bucket: row.bucket,
      reviewCount: Number(row.reviewCount ?? 0),
      averageRating:
        row.averageRating == null ? null : Number(Number(row.averageRating).toFixed(2)),
      lowRatingCount: Number(row.lowRatingCount ?? 0),
    })),
  };
}

export async function distribution(c: AppContext, query: AnalyticsRangeQuery) {
  const workspace = c.get('workspace')!;
  const range = resolveRange(query);
  const applicationId = await resolveApplication(c, workspace.id, query.applicationId);
  const params: Array<string | number> = [
    workspace.id,
    range.from.toISOString(),
    range.to.toISOString(),
  ];
  let scopeSql = '';
  if (applicationId) {
    scopeSql = ' AND application_id = ?';
    params.push(applicationId);
  }

  const rows = await c.env.DB.prepare(
    `SELECT rating, COUNT(*) AS reviewCount
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ? AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}
      GROUP BY rating`,
  )
    .bind(...params)
    .all<{ rating: number; reviewCount: number }>();

  const counts = new Map<number, number>(
    rows.results.map((row) => [Number(row.rating), Number(row.reviewCount)]),
  );
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  const buckets = [5, 4, 3, 2, 1].map((rating) => {
    const reviewCount = counts.get(rating) ?? 0;
    return {
      rating,
      reviewCount,
      ratio: total === 0 ? null : Number(((reviewCount / total) * 100).toFixed(1)),
    };
  });
  const weighted =
    total === 0
      ? null
      : [...counts.entries()].reduce((sum, [rating, count]) => sum + rating * count, 0) / total;

  return {
    asOf: nowIso(),
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    scope: { applicationId: query.applicationId ?? null },
    total,
    averageRating: weighted == null ? null : Number(weighted.toFixed(2)),
    buckets,
  };
}

export async function comparison(c: AppContext, query: AnalyticsRangeQuery) {
  const workspace = c.get('workspace')!;
  const range = resolveRange(query);

  const rows = await c.env.DB.prepare(
    `SELECT a.public_id AS id,
            a.name,
            a.icon_url AS iconUrl,
            COUNT(r.id) AS reviewCount,
            AVG(r.rating) AS averageRating,
            COALESCE(SUM(CASE WHEN r.rating <= 2 THEN 1 ELSE 0 END), 0) AS lowRatingCount
       FROM applications a
       LEFT JOIN reviews r
         ON r.application_id = a.id
        AND r.source_created_at >= ?
        AND r.source_created_at <= ?
      WHERE a.workspace_id = ? AND a.status = 'active'
      GROUP BY a.id, a.public_id, a.name, a.icon_url
      ORDER BY reviewCount DESC, a.name ASC`,
  )
    .bind(range.from.toISOString(), range.to.toISOString(), workspace.id)
    .all<{
      id: string;
      name: string;
      iconUrl: string | null;
      reviewCount: number;
      averageRating: number | null;
      lowRatingCount: number;
    }>();

  return {
    asOf: nowIso(),
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    applications: rows.results.map((row) => ({
      id: row.id,
      name: row.name,
      iconUrl: row.iconUrl,
      reviewCount: Number(row.reviewCount ?? 0),
      averageRating:
        row.averageRating == null ? null : Number(Number(row.averageRating).toFixed(2)),
      lowRatingCount: Number(row.lowRatingCount ?? 0),
    })),
  };
}

export async function syncHealth(c: AppContext, query: SyncHealthQuery) {
  const workspace = c.get('workspace')!;
  const applicationId = await resolveApplication(c, workspace.id, query.applicationId);
  const params: Array<string | number> = [workspace.id];
  let filterSql = '';
  if (applicationId) {
    filterSql = ' AND sa.application_id = ?';
    params.push(applicationId);
  }

  const rows = await c.env.DB.prepare(
    `SELECT sa.public_id AS id,
            sa.store_type AS storeType,
            sa.external_app_id AS externalAppId,
            sa.status,
            a.public_id AS applicationId,
            a.name AS applicationName,
            c.enabled AS syncEnabled,
            c.interval_minutes AS intervalMinutes,
            c.last_synced_at AS lastSyncedAt,
            c.last_started_at AS lastStartedAt,
            c.last_error_at AS lastErrorAt,
            c.last_error_code AS lastErrorCode,
            c.last_error_message AS lastErrorMessage,
            t.status AS lastTaskStatus,
            t.finished_at AS lastTaskFinishedAt
       FROM store_apps sa
       JOIN applications a ON a.id = sa.application_id
       LEFT JOIN store_sync_configs c ON c.store_app_id = sa.id
       LEFT JOIN review_tasks t
         ON t.id = (SELECT t2.id FROM review_tasks t2 WHERE t2.store_app_id = sa.id ORDER BY t2.id DESC LIMIT 1)
      WHERE sa.workspace_id = ? AND a.status != 'archived'${filterSql}
      ORDER BY a.name ASC, sa.store_type ASC`,
  )
    .bind(...params)
    .all<{
      id: string;
      storeType: string;
      externalAppId: string;
      status: string;
      applicationId: string;
      applicationName: string;
      syncEnabled: number | null;
      intervalMinutes: number | null;
      lastSyncedAt: string | null;
      lastStartedAt: string | null;
      lastErrorAt: string | null;
      lastErrorCode: string | null;
      lastErrorMessage: string | null;
      lastTaskStatus: string | null;
      lastTaskFinishedAt: string | null;
    }>();

  const now = Date.now();
  const items = rows.results.map((row) => {
    const lastSyncedAt = row.lastSyncedAt ? new Date(row.lastSyncedAt) : null;
    const intervalMinutes = Number(row.intervalMinutes ?? 15);
    const ageMinutes = lastSyncedAt ? (now - lastSyncedAt.getTime()) / 60_000 : null;
    let state: 'healthy' | 'delayed' | 'stale' | 'failing' | 'paused' | 'never';
    if (row.status !== 'active' || Number(row.syncEnabled ?? 0) === 0) {
      state = 'paused';
    } else if (
      row.lastTaskStatus === 'failed' ||
      (row.lastErrorAt && (!lastSyncedAt || new Date(row.lastErrorAt) > lastSyncedAt))
    ) {
      state = 'failing';
    } else if (ageMinutes === null) {
      state = 'never';
    } else if (ageMinutes <= intervalMinutes * 2) {
      state = 'healthy';
    } else if (ageMinutes <= 24 * 60) {
      state = 'delayed';
    } else {
      state = 'stale';
    }

    return {
      id: row.id,
      storeType: row.storeType,
      externalAppId: row.externalAppId,
      status: row.status,
      application: { id: row.applicationId, name: row.applicationName },
      syncEnabled: Number(row.syncEnabled ?? 0) === 1,
      intervalMinutes,
      lastSyncedAt: row.lastSyncedAt,
      lastStartedAt: row.lastStartedAt,
      lastErrorAt: row.lastErrorAt,
      lastErrorCode: row.lastErrorCode,
      lastErrorMessage: row.lastErrorMessage,
      lastTaskStatus: row.lastTaskStatus,
      lastTaskFinishedAt: row.lastTaskFinishedAt,
      freshnessMinutes: ageMinutes === null ? null : Math.round(ageMinutes),
      state,
    };
  });

  return { asOf: nowIso(), items };
}

async function resolveApplication(
  c: AppContext,
  workspaceId: number,
  publicId?: string,
): Promise<number | null> {
  if (!publicId) return null;
  const row = await c.env.DB.prepare(
    'SELECT id FROM applications WHERE workspace_id = ? AND public_id = ?',
  )
    .bind(workspaceId, publicId)
    .first<{ id: number }>();
  if (!row) {
    throw DomainError.notFound('APPLICATION_NOT_FOUND', 'Application not found');
  }
  return row.id;
}

function resolveRange(query: AnalyticsRangeQuery): Range {
  const to = query.to ? new Date(query.to) : new Date();
  const from = query.from
    ? new Date(query.from)
    : new Date(to.getTime() - DEFAULT_RANGE_DAYS * 24 * 60 * 60 * 1000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw DomainError.badRequest('INVALID_DATE_RANGE', 'Invalid date range');
  }
  if (from > to) {
    throw DomainError.badRequest('INVALID_DATE_RANGE', 'from must be before to');
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 24 * 60 * 60 * 1000) {
    throw DomainError.badRequest(
      'DATE_RANGE_TOO_LARGE',
      `Range must be ${MAX_RANGE_DAYS} days or less`,
    );
  }
  return { from, to };
}

export async function sentiment(c: AppContext, query: AnalyticsRangeQuery) {
  const workspace = c.get('workspace')!;
  const range = resolveRange(query);
  const applicationId = await resolveApplication(c, workspace.id, query.applicationId);
  const scopeSql = applicationId ? ' AND application_id = ?' : '';
  const scopeParams = applicationId ? [applicationId] : [];
  const params: Array<string | number> = [
    workspace.id,
    range.from.toISOString(),
    range.to.toISOString(),
    ...scopeParams,
  ];

  const counts = await c.env.DB.prepare(
    `SELECT sentiment, COUNT(*) AS reviewCount
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ? AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}
      GROUP BY sentiment`,
  )
    .bind(...params)
    .all<{ sentiment: string | null; reviewCount: number }>();

  const bySentiment = new Map<string, number>();
  for (const row of counts.results) {
    bySentiment.set(row.sentiment ?? 'unanalyzed', Number(row.reviewCount));
  }
  const positive = bySentiment.get('positive') ?? 0;
  const neutral = bySentiment.get('neutral') ?? 0;
  const negative = bySentiment.get('negative') ?? 0;
  const analyzed = positive + neutral + negative;
  const unanalyzed = bySentiment.get('unanalyzed') ?? 0;
  const total = analyzed + unanalyzed;
  const ratio = (value: number) => (analyzed === 0 ? null : Number(((value / analyzed) * 100).toFixed(1)));

  const topicRows = await c.env.DB.prepare(
    `SELECT topics, sentiment
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ?
        AND topics IS NOT NULL AND topics <> '' AND topics <> '[]'
        AND application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')${scopeSql}`,
  )
    .bind(...params)
    .all<{ topics: string; sentiment: string | null }>();

  const topicCounts = new Map<string, { count: number; negativeCount: number }>();
  for (const row of topicRows.results) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.topics);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    for (const topic of parsed) {
      if (typeof topic !== 'string') continue;
      const entry = topicCounts.get(topic) ?? { count: 0, negativeCount: 0 };
      entry.count += 1;
      if (row.sentiment === 'negative') entry.negativeCount += 1;
      topicCounts.set(topic, entry);
    }
  }
  const topics = [...topicCounts.entries()]
    .map(([topic, value]) => ({ topic, count: value.count, negativeCount: value.negativeCount }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic))
    .slice(0, 8);

  return {
    asOf: nowIso(),
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    scope: { applicationId: query.applicationId ?? null },
    totals: {
      total,
      analyzed,
      unanalyzed,
      positive,
      neutral,
      negative,
      positiveRatio: ratio(positive),
      neutralRatio: ratio(neutral),
      negativeRatio: ratio(negative),
    },
    buckets: [
      { sentiment: 'positive', reviewCount: positive, ratio: ratio(positive) },
      { sentiment: 'neutral', reviewCount: neutral, ratio: ratio(neutral) },
      { sentiment: 'negative', reviewCount: negative, ratio: ratio(negative) },
    ],
    topics,
  };
}
