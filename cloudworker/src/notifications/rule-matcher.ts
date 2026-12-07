import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { newPublicId } from '../utils/id';
import type { NotificationChannelRow, NotificationRuleRow } from '../db/types';

function parseIds(value: unknown): string[] | null {
  if (value === null || value === undefined) return null;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  const ids = parsed.map((item) => String(item)).filter((item) => item.length > 0);
  return ids.length ? ids : null;
}

export function matchesRule(rule: NotificationRuleRow, review: { applicationId: string; rating: number }): boolean {
  if (!rule.enabled) return false;
  if (review.rating < 1 || review.rating > 5) return false;
  if (rule.min_rating !== null && rule.min_rating !== undefined && review.rating < rule.min_rating) return false;
  if (rule.max_rating !== null && rule.max_rating !== undefined && review.rating > rule.max_rating) return false;
  const applications = parseIds(rule.application_ids);
  if (applications && !applications.includes(review.applicationId)) return false;
  return true;
}

export function parseChannelIds(rule: NotificationRuleRow): string[] | null {
  return parseIds(rule.channel_ids);
}

export type OutboxInsert = {
  workspaceId: string;
  channelId: string;
  eventType: string;
  dedupeKey: string;
  payload: Record<string, unknown>;
};

export type GenericEventInput = {
  workspaceId: string;
  eventType: 'sync.failed' | 'auth.invalid';
  dedupeKey: string;
  applicationId?: string | null;
  payload: Record<string, unknown>;
};

/**
 * 为「非评价」事件（同步失败、凭据失效）生成投递记录。
 * 评分区间对这类事件没有意义，只按应用范围与渠道过滤。
 */
export async function buildOutboxForEvent(
  connection: PoolConnection,
  input: GenericEventInput,
): Promise<number> {
  const [rules] = await connection.query<NotificationRuleRow[]>(
    `SELECT * FROM notification_rules
     WHERE workspace_id = ? AND enabled = 1 AND event_type = ?`,
    [input.workspaceId, input.eventType],
  );
  if (!rules.length) return 0;
  const matching = rules.filter((rule) => {
    const applications = parseIds(rule.application_ids);
    if (!applications) return true;
    return input.applicationId ? applications.includes(input.applicationId) : false;
  });
  if (!matching.length) return 0;

  const [channels] = await connection.query<NotificationChannelRow[]>(
    `SELECT * FROM notification_channels WHERE workspace_id = ? AND enabled = 1`,
    [input.workspaceId],
  );
  if (!channels.length) return 0;

  let inserted = 0;
  for (const rule of matching) {
    const allowed = parseChannelIds(rule);
    for (const channel of channels) {
      if (allowed && !allowed.includes(String(channel.id))) continue;
      const [result] = await connection.query<ResultSetHeader>(
        `INSERT IGNORE INTO notification_outbox
           (public_id, workspace_id, channel_id, event_type, dedupe_key, payload, status, attempts, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 5, NOW(6), NOW(6))`,
        [
          newPublicId(),
          input.workspaceId,
          channel.id,
          input.eventType,
          `${input.dedupeKey}:${rule.id}`,
          JSON.stringify({ eventType: input.eventType, ...input.payload, ruleName: rule.name }),
        ],
      );
      if (result.affectedRows > 0) inserted += 1;
    }
  }
  return inserted;
}

export type ReviewRef = {
  id: string;
  public_id: string;
  workspace_id: string;
  application_id: string;
  rating: number;
};

export type NewReviewSummary = {
  publicId: string;
  rating: number;
  title: string | null;
  content: string | null;
  authorName: string | null;
  sourceCreatedAt: Date;
};

export type ReviewBatchInput = {
  workspaceId: string;
  applicationId: string;
  applicationName: string;
  storeType: string;
  storeLabel: string;
  storeUrl: string | null;
  /** 同一次采集批次内去重；不同批次互不影响 */
  dedupeKey: string;
  reviews: NewReviewSummary[];
};

function stars(rating: number): string {
  const safe = Math.min(Math.max(Math.trunc(rating), 0), 5);
  return '★★★★★'.slice(0, safe) + '☆☆☆☆☆'.slice(0, 5 - safe);
}

function snippet(review: NewReviewSummary, max = 80): string {
  const text = (review.content ?? review.title ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return `（${review.rating} 星，无正文）`;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * 一次采集批次聚合为一条通知：同一条同步任务里新增的多条命中规则的评论合并发送，
 * 避免首轮采集或批量拉取时每条评价单独推一条消息。
 */
export async function buildOutboxForReviewBatch(
  connection: PoolConnection,
  input: ReviewBatchInput,
): Promise<number> {
  if (!input.reviews.length) return 0;
  const [rules] = await connection.query<NotificationRuleRow[]>(
    `SELECT * FROM notification_rules
     WHERE workspace_id = ? AND enabled = 1 AND event_type = 'review.created'`,
    [input.workspaceId],
  );
  if (!rules.length) return 0;

  const [channels] = await connection.query<NotificationChannelRow[]>(
    `SELECT * FROM notification_channels WHERE workspace_id = ? AND enabled = 1`,
    [input.workspaceId],
  );
  if (!channels.length) return 0;

  let inserted = 0;
  for (const rule of rules) {
    const matched = input.reviews.filter((review) =>
      matchesRule(rule, { applicationId: input.applicationId, rating: review.rating }),
    );
    if (!matched.length) continue;

    const lowRating = matched.filter((review) => review.rating <= 2);
    const average = matched.reduce((sum, review) => sum + review.rating, 0) / matched.length;
    const head = matched
      .slice()
      .sort((a, b) => b.sourceCreatedAt.getTime() - a.sourceCreatedAt.getTime())
      .slice(0, 3)
      .map((review) => `${stars(review.rating)} ${snippet(review)}`)
      .join('\n');
    const more = matched.length > 3 ? `\n… 另有 ${matched.length - 3} 条` : '';
    const message = lowRating.length
      ? `其中 ${lowRating.length} 条为 1–2 星，请及时查看。\n${head}${more}`
      : `新增评论平均 ${average.toFixed(1)} 星。\n${head}${more}`;

    const payload = {
      eventType: 'review.created',
      title: `${input.applicationName} 在${input.storeLabel}收到 ${matched.length} 条新评论`,
      message,
      url: input.storeUrl,
      ruleName: rule.name,
      applicationId: input.applicationId,
      storeType: input.storeType,
      storeLabel: input.storeLabel,
      reviewCount: matched.length,
      lowRatingCount: lowRating.length,
      averageRating: Number(average.toFixed(2)),
      reviewIds: matched.slice(0, 20).map((review) => review.publicId),
      fields: [
        { label: '应用', value: input.applicationName },
        { label: '市场', value: input.storeLabel },
        { label: '新增评论', value: `${matched.length} 条` },
        { label: '低星(1–2)', value: `${lowRating.length} 条` },
      ],
    };

    const allowed = parseChannelIds(rule);
    for (const channel of channels) {
      if (allowed && !allowed.includes(String(channel.id))) continue;
      const [result] = await connection.query<ResultSetHeader>(
        `INSERT IGNORE INTO notification_outbox
           (public_id, workspace_id, channel_id, event_type, dedupe_key, payload, status, attempts, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, 'review.created', ?, ?, 'pending', 0, 5, NOW(6), NOW(6))`,
        [
          newPublicId(),
          input.workspaceId,
          channel.id,
          `${input.dedupeKey}:${rule.id}`,
          JSON.stringify(payload),
        ],
      );
      if (result.affectedRows > 0) inserted += 1;
    }
  }
  return inserted;
}

export async function buildOutboxForReview(
  connection: PoolConnection,
  input: {
    review: ReviewRef;
    reviewPublicId: string;
    eventType: 'review.created' | 'review.updated';
    storeLabel: string;
    storeType: string;
    applicationName: string;
    storeUrl: string | null;
    title: string | null;
    content: string | null;
    authorName: string | null;
    countryCode: string | null;
  },
): Promise<number> {
  const [rules] = await connection.query<NotificationRuleRow[]>(
    `SELECT * FROM notification_rules
     WHERE workspace_id = ? AND enabled = 1 AND event_type = ?`,
    [input.review.workspace_id, input.eventType],
  );
  const matching = rules.filter((rule) =>
    matchesRule(rule, { applicationId: input.review.application_id, rating: input.review.rating }),
  );
  if (!matching.length) return 0;

  const [channels] = await connection.query<NotificationChannelRow[]>(
    `SELECT * FROM notification_channels WHERE workspace_id = ? AND enabled = 1`,
    [input.review.workspace_id],
  );
  if (!channels.length) return 0;

  const ratingStars = '★★★★★'.slice(0, input.review.rating) + '☆☆☆☆☆'.slice(0, 5 - input.review.rating);
  let inserted = 0;

  for (const rule of matching) {
    const allowed = parseChannelIds(rule);
    for (const channel of channels) {
      if (allowed && !allowed.includes(String(channel.id))) continue;
      const dedupeKey = `${input.reviewPublicId}:${input.eventType}:${rule.id}`;
      const payload = {
        eventType: input.eventType,
        title: `${input.applicationName} 收到 ${input.review.rating} 星评价`,
        message: input.content ? input.content.slice(0, 300) : '（无评价内容）',
        reviewId: input.reviewPublicId,
        applicationId: input.review.application_id,
        applicationName: input.applicationName,
        storeType: input.storeType,
        storeLabel: input.storeLabel,
        rating: input.review.rating,
        ratingStars,
        authorName: input.authorName,
        countryCode: input.countryCode,
        reviewTitle: input.title,
        url: input.storeUrl,
        ruleName: rule.name,
      };
      const [result] = await connection.query<ResultSetHeader>(
        `INSERT IGNORE INTO notification_outbox
           (public_id, workspace_id, channel_id, event_type, dedupe_key, payload, status, attempts, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 5, NOW(6), NOW(6))`,
        [
          newPublicId(),
          input.review.workspace_id,
          channel.id,
          input.eventType,
          dedupeKey,
          JSON.stringify(payload),
        ],
      );
      if (result.affectedRows > 0) inserted += 1;
    }
  }
  return inserted;
}
