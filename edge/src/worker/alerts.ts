import { TOPIC_LABELS } from '../analysis/types';
import type { ReviewTopic } from '../analysis/types';
import { nowIso } from '../lib/time';
import { all, one } from './db';
import { workerLog } from './logger';
import { insertOutbox, parseIds } from './rule-matcher';
import type { NotificationChannelRow, NotificationRuleRow } from './types';

/**
 * 差评激增（review.spike）与每日摘要（review.digest）。
 *
 * 这两类事件不是「一条评论触发一次」，而是由 Cron tick 主动扫描规则判定，
 * 因此同一个窗口内最多推送一次（dedupe_key 带窗口桶/日期）。
 */

export interface AlertConfig {
  /** 每日摘要的触发小时（UTC，0–23）。 */
  digestHourUtc: number;
}

export interface AlertSummary {
  spikes: number;
  digests: number;
  queued: number;
}

interface SpikeStatsRow {
  total: number;
  lowRating: number;
  averageRating: number | null;
}

interface SampleReviewRow {
  public_id: string;
  rating: number;
  title: string | null;
  content: string | null;
}

interface DigestTopicRow {
  topics: string;
  rating: number;
}

const DEFAULT_SPIKE_WINDOW_MINUTES = 60;
const DEFAULT_SPIKE_THRESHOLD = 3;
const DEFAULT_SPIKE_MAX_RATING = 2;
const DEFAULT_DIGEST_WINDOW_MINUTES = 24 * 60;
const MIN_DIGEST_WINDOW_MINUTES = 60;
const MAX_WINDOW_MINUTES = 7 * 24 * 60;

function clampWindow(raw: number | null, fallback: number, min: number): number {
  const value = raw ?? fallback;
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_WINDOW_MINUTES, Math.max(min, Math.trunc(value)));
}

/** `application_ids` 里的内部 id → SQL 片段（不含前导 AND）。 */
function applicationScope(rule: NotificationRuleRow): { sql: string; params: number[] } {
  const apps = parseIds(rule.application_ids);
  if (!apps) return { sql: '', params: [] };
  const ids = apps.map(Number).filter((id) => Number.isFinite(id));
  if (ids.length === 0) return { sql: ' AND 0', params: [] };
  return { sql: ` AND application_id IN (${ids.map(() => '?').join(', ')})`, params: ids };
}

async function targetChannels(db: D1Database, rule: NotificationRuleRow): Promise<number[]> {
  const channels = await all<NotificationChannelRow>(
    db,
    'SELECT * FROM notification_channels WHERE workspace_id = ? AND enabled = 1 ORDER BY id',
    [rule.workspace_id],
  );
  const enabled = new Set(channels.map((channel) => channel.id));
  const scoped = parseIds(rule.channel_ids);
  return scoped
    ? scoped.map(Number).filter((id) => enabled.has(id))
    : [...enabled];
}

async function applicationNames(
  db: D1Database,
  rule: NotificationRuleRow,
): Promise<string> {
  const appIds = parseIds(rule.application_ids);
  if (!appIds) return '全部应用';
  const placeholders = appIds.map(() => '?').join(', ');
  const rows = await all<{ name: string }>(
    db,
    `SELECT name FROM applications WHERE id IN (${placeholders}) ORDER BY name`,
    appIds.map(Number),
  );
  const first = rows[0]?.name;
  if (!first) return '全部应用';
  if (rows.length === 1) return first;
  return `${first} 等 ${rows.length} 个应用`;
}

function formatStars(rating: number): string {
  return `${'★'.repeat(Math.max(0, Math.min(5, Math.round(rating))))}${'☆'.repeat(
    Math.max(0, 5 - Math.min(5, Math.round(rating))),
  )}`;
}

function collapse(value: string | null, max = 60): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

async function enqueueSpike(
  db: D1Database,
  rule: NotificationRuleRow,
  now: Date,
): Promise<number> {
  const windowMinutes = clampWindow(rule.window_minutes, DEFAULT_SPIKE_WINDOW_MINUTES, 5);
  const threshold = Math.max(1, rule.threshold_count ?? DEFAULT_SPIKE_THRESHOLD);
  const maxRating = rule.max_rating ?? DEFAULT_SPIKE_MAX_RATING;
  const scope = applicationScope(rule);
  const fromIso = new Date(now.getTime() - windowMinutes * 60_000).toISOString();
  const toIso = now.toISOString();

  const stats = await one<SpikeStatsRow>(
    db,
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN rating <= 2 THEN 1 ELSE 0 END), 0) AS lowRating,
            AVG(rating) AS averageRating
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ?
        AND rating <= ?${scope.sql}`,
    [rule.workspace_id, fromIso, toIso, maxRating, ...scope.params],
  );
  const count = Number(stats?.total ?? 0);
  if (count < threshold) return 0;

  // 同一窗口内只发一次：窗口对齐到整点/整窗口的桶。
  const bucket = Math.floor(now.getTime() / (windowMinutes * 60_000));
  const dedupeKey = `spike:${rule.id}:${bucket}`;
  const samples = await all<SampleReviewRow>(
    db,
    `SELECT public_id, rating, title, content
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ?
        AND rating <= ?${scope.sql}
      ORDER BY source_created_at DESC
      LIMIT 3`,
    [rule.workspace_id, fromIso, toIso, maxRating, ...scope.params],
  );
  const lowRating = Number(stats?.lowRating ?? 0);
  const average = stats?.averageRating == null ? null : Number(stats.averageRating);
  const target = await applicationNames(db, rule);

  const lines = [
    `最近 ${windowMinutes} 分钟出现 ${count} 条 ${maxRating} 星及以下评论，请及时查看并回复。`,
    lowRating > 0 ? `其中 ${lowRating} 条为 1–2 星。` : '',
    average != null ? `平均 ${average.toFixed(1)} 分。` : '',
  ].filter(Boolean);
  if (samples.length > 0) lines.push('', '最新几条：');
  for (const sample of samples) {
    lines.push(
      `${formatStars(sample.rating)} ${collapse(sample.title ?? sample.content ?? '（无内容）')}`,
    );
  }

  const inserted = [];
  for (const channelId of await targetChannels(db, rule)) {
    inserted.push(
      await insertOutbox(db, {
        workspaceId: rule.workspace_id,
        channelId,
        eventType: 'review.spike',
        dedupeKey,
        payload: {
          eventType: 'review.spike',
          title: `「${target}」差评激增`,
          message: lines.join('\n'),
          fields: [
            { label: '统计窗口', value: `${windowMinutes} 分钟` },
            { label: '触发阈值', value: `${threshold} 条` },
            { label: '评论数', value: `${count} 条` },
            { label: '规则', value: rule.name },
          ],
          ruleName: rule.name,
        },
      }),
    );
  }
  return inserted.reduce((sum, value) => sum + value, 0);
}

async function enqueueDigest(
  db: D1Database,
  rule: NotificationRuleRow,
  now: Date,
): Promise<number> {
  const windowMinutes = clampWindow(
    rule.window_minutes,
    DEFAULT_DIGEST_WINDOW_MINUTES,
    MIN_DIGEST_WINDOW_MINUTES,
  );
  const scope = applicationScope(rule);
  const fromIso = new Date(now.getTime() - windowMinutes * 60_000).toISOString();
  const toIso = now.toISOString();
  const dateKey = toIso.slice(0, 10);
  const dedupeKey = `digest:${rule.id}:${dateKey}`;

  const stats = await one<SpikeStatsRow>(
    db,
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN rating <= 2 THEN 1 ELSE 0 END), 0) AS lowRating,
            AVG(rating) AS averageRating
       FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ?${scope.sql}`,
    [rule.workspace_id, fromIso, toIso, ...scope.params],
  );
  const total = Number(stats?.total ?? 0);
  if (total === 0) return 0;

  const lowRating = Number(stats?.lowRating ?? 0);
  const average = stats?.averageRating == null ? null : Number(stats.averageRating);
  const topicRows = await all<DigestTopicRow>(
    db,
    `SELECT topics, rating FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ?
        AND rating <= 2 AND topics IS NOT NULL AND topics <> '[]'${scope.sql}`,
    [rule.workspace_id, fromIso, toIso, ...scope.params],
  );
  const topicCounts = new Map<string, number>();
  for (const row of topicRows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.topics);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    for (const topic of parsed) {
      if (typeof topic !== 'string') continue;
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  }
  const topTopics = [...topicCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([topic, count]) => `${TOPIC_LABELS[topic as ReviewTopic] ?? topic}（${count}）`);

  const samples = await all<SampleReviewRow>(
    db,
    `SELECT public_id, rating, title, content FROM reviews
      WHERE workspace_id = ? AND source_created_at >= ? AND source_created_at <= ?
        AND rating <= 2${scope.sql}
      ORDER BY rating ASC, source_created_at DESC
      LIMIT 3`,
    [rule.workspace_id, fromIso, toIso, ...scope.params],
  );

  const hours = Math.round(windowMinutes / 60);
  const target = await applicationNames(db, rule);
  const windowLabel = hours >= 24 ? `${Math.round(hours / 24)} 天` : `${hours} 小时`;
  const lines = [
    `最近 ${windowLabel}新增 ${total} 条评论，平均 ${average != null ? average.toFixed(1) : '—'} 分。`,
    lowRating > 0
      ? `其中 ${lowRating} 条为 1–2 星（占 ${((lowRating / total) * 100).toFixed(1)}%）。`
      : '没有 1–2 星评论。',
  ];
  if (topTopics.length > 0) lines.push(`差评主题：${topTopics.join('、')}`);
  if (samples.length > 0) {
    lines.push('', '需要优先处理：');
    for (const sample of samples) {
      lines.push(
        `${formatStars(sample.rating)} ${collapse(sample.title ?? sample.content ?? '（无内容）')}`,
      );
    }
  }

  const inserted = [];
  for (const channelId of await targetChannels(db, rule)) {
    inserted.push(
      await insertOutbox(db, {
        workspaceId: rule.workspace_id,
        channelId,
        eventType: 'review.digest',
        dedupeKey,
        payload: {
          eventType: 'review.digest',
          title: `「${target}」评论摘要 · ${dateKey.slice(5)}`,
          message: lines.join('\n'),
          fields: [
            { label: '窗口', value: windowLabel },
            { label: '新增评论', value: `${total} 条` },
            { label: '低星评论', value: `${lowRating} 条` },
            { label: '规则', value: rule.name },
          ],
          ruleName: rule.name,
        },
      }),
    );
  }
  return inserted.reduce((sum, value) => sum + value, 0);
}

export async function detectAndQueueAlerts(
  db: D1Database,
  config: AlertConfig,
  now: Date = new Date(),
): Promise<AlertSummary> {
  const rules = await all<NotificationRuleRow>(
    db,
    `SELECT * FROM notification_rules
      WHERE enabled = 1 AND event_type IN ('review.spike', 'review.digest')
      ORDER BY id`,
  );
  const summary: AlertSummary = { spikes: 0, digests: 0, queued: 0 };
  const digestDue = now.getUTCHours() === config.digestHourUtc;

  for (const rule of rules) {
    try {
      if (rule.event_type === 'review.spike') {
        const inserted = await enqueueSpike(db, rule, now);
        if (inserted > 0) {
          summary.spikes += 1;
          summary.queued += inserted;
        }
      } else if (rule.event_type === 'review.digest' && digestDue) {
        const inserted = await enqueueDigest(db, rule, now);
        if (inserted > 0) {
          summary.digests += 1;
          summary.queued += inserted;
        }
      }
    } catch (error) {
      workerLog.warn('alert rule skipped', { ruleId: rule.id, error: String(error) });
    }
  }
  if (summary.queued > 0) {
    workerLog.info('alerts queued', { ...summary, generatedAt: nowIso() });
  }
  return summary;
}
