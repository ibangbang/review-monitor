import { newPublicId } from '../lib/ids';
import { nowIso } from '../lib/time';
import { all, run } from './db';
import type {
  NotificationChannelRow,
  NotificationRuleRow,
} from './types';
import type { NotificationField } from './sender';

export interface RuleMatchInput {
  applicationId: number | string;
  rating: number;
}

export interface NewReviewSummary {
  publicId: string;
  rating: number;
  title: string | null;
  content: string | null;
}

export interface BatchNotificationInput {
  workspaceId: number;
  applicationId: number;
  applicationName: string;
  storeType: string;
  storeLabel: string;
  storeUrl: string | null;
  /** `${task.public_id}:review.created`; rule id is appended per row. */
  dedupeKey: string;
  reviews: NewReviewSummary[];
}

export interface SingleReviewNotificationInput {
  workspaceId: number;
  applicationId: number;
  applicationName: string;
  storeType: string;
  storeLabel: string;
  reviewPublicId: string;
  rating: number;
  title: string | null;
  content: string | null;
  authorName: string | null;
  countryCode: string | null;
  url: string | null;
  eventType: 'review.created' | 'review.updated';
}

export interface EventNotificationInput {
  workspaceId: number;
  eventType: 'sync.failed' | 'auth.invalid';
  dedupeKey: string;
  applicationId?: number | null;
  payload: {
    title: string;
    message: string;
    url?: string | null;
    fields?: NotificationField[];
    applicationName?: string | null;
    storeType?: string | null;
  };
}

/** `application_ids` / `channel_ids` are JSON arrays of internal numeric IDs. */
export function parseIds(value: unknown): string[] | null {
  if (value === null || value === undefined || value === '') return null;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  const ids = parsed
    .filter((item) => typeof item === 'string' || typeof item === 'number')
    .map((item) => String(item))
    .filter(Boolean);
  return ids.length > 0 ? ids : null;
}

export function matchesRule(rule: NotificationRuleRow, input: RuleMatchInput): boolean {
  if (!rule.enabled) return false;
  if (input.rating < 1 || input.rating > 5) return false;
  if (rule.min_rating !== null && input.rating < rule.min_rating) return false;
  if (rule.max_rating !== null && input.rating > rule.max_rating) return false;
  const apps = parseIds(rule.application_ids);
  if (apps && !apps.includes(String(input.applicationId))) return false;
  return true;
}

function collapseSnippet(value: string | null, max = 80): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function stars(rating: number): string {
  return '★★★★★'.slice(0, Math.max(0, Math.min(5, Math.round(rating))));
}

async function matchingRules(
  db: D1Database,
  workspaceId: number,
  eventType: string,
  applicationId: number,
  rating?: number,
): Promise<Array<{ rule: NotificationRuleRow; channelIds: number[] }>> {
  const rules = await all<NotificationRuleRow>(
    db,
    `SELECT * FROM notification_rules
     WHERE workspace_id = ? AND enabled = 1 AND event_type = ?
     ORDER BY id`,
    [workspaceId, eventType],
  );
  if (rules.length === 0) return [];
  const channels = await all<NotificationChannelRow>(
    db,
    'SELECT * FROM notification_channels WHERE workspace_id = ? AND enabled = 1 ORDER BY id',
    [workspaceId],
  );
  const enabledChannelIds = new Set(channels.map((channel) => channel.id));
  const result: Array<{ rule: NotificationRuleRow; channelIds: number[] }> = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rating !== undefined) {
      if (!matchesRule(rule, { applicationId, rating })) continue;
    } else {
      const apps = parseIds(rule.application_ids);
      if (apps && !apps.includes(String(applicationId))) continue;
    }
    const ruleChannels = parseIds(rule.channel_ids);
    const channelIds = ruleChannels
      ? ruleChannels.map(Number).filter((id) => enabledChannelIds.has(id))
      : [...enabledChannelIds];
    if (channelIds.length > 0) result.push({ rule, channelIds });
  }
  return result;
}

export async function insertOutbox(
  db: D1Database,
  input: {
    workspaceId: number;
    channelId: number;
    eventType: string;
    dedupeKey: string;
    payload: Record<string, unknown>;
  },
): Promise<number> {
  const now = nowIso();
  return run(
    db,
    `INSERT OR IGNORE INTO notification_outbox
       (public_id, workspace_id, channel_id, event_type, dedupe_key, payload,
        status, attempts, max_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 5, ?, ?)`,
    [
      newPublicId(),
      input.workspaceId,
      input.channelId,
      input.eventType,
      input.dedupeKey,
      JSON.stringify(input.payload),
      now,
      now,
    ],
  );
}

export async function buildOutboxForEvent(
  db: D1Database,
  input: EventNotificationInput,
): Promise<number> {
  const rules = await all<NotificationRuleRow>(
    db,
    `SELECT * FROM notification_rules
     WHERE workspace_id = ? AND enabled = 1 AND event_type = ?
     ORDER BY id`,
    [input.workspaceId, input.eventType],
  );
  if (rules.length === 0) return 0;
  const channels = await all<NotificationChannelRow>(
    db,
    'SELECT * FROM notification_channels WHERE workspace_id = ? AND enabled = 1 ORDER BY id',
    [input.workspaceId],
  );
  const enabledChannelIds = new Set(channels.map((channel) => channel.id));
  let inserted = 0;
  for (const rule of rules) {
    if (input.applicationId != null) {
      const apps = parseIds(rule.application_ids);
      if (apps && !apps.includes(String(input.applicationId))) continue;
    }
    const ruleChannels = parseIds(rule.channel_ids);
    const channelIds = ruleChannels
      ? ruleChannels.map(Number).filter((id) => enabledChannelIds.has(id))
      : [...enabledChannelIds];
    for (const channelId of channelIds) {
      inserted += await insertOutbox(db, {
        workspaceId: input.workspaceId,
        channelId,
        eventType: input.eventType,
        dedupeKey: `${input.dedupeKey}:${rule.id}`,
        payload: {
          eventType: input.eventType,
          ...input.payload,
          ruleName: rule.name,
        },
      });
    }
  }
  return inserted;
}

export async function buildOutboxForReviewBatch(
  db: D1Database,
  input: BatchNotificationInput,
): Promise<number> {
  if (input.reviews.length === 0) return 0;
  const matched = await matchingRules(
    db,
    input.workspaceId,
    'review.created',
    input.applicationId,
  );
  if (matched.length === 0) return 0;

  let inserted = 0;
  for (const { rule, channelIds } of matched) {
    const eligible = input.reviews.filter((review) =>
      matchesRule(rule, { applicationId: input.applicationId, rating: review.rating }),
    );
    if (eligible.length === 0) continue;
    const lowRatingCount = eligible.filter((review) => review.rating <= 2).length;
    const average =
      eligible.reduce((sum, review) => sum + review.rating, 0) / Math.max(1, eligible.length);
    const head = eligible
      .slice(0, 3)
      .map((review) => {
        const snippet = collapseSnippet(review.content ?? review.title);
        return `${stars(review.rating)} ${snippet || `（${review.rating} 星，无正文）`}`;
      })
      .join('\n');
    const more = eligible.length > 3 ? `\n… 另有 ${eligible.length - 3} 条` : '';
    const message =
      lowRatingCount > 0
        ? `其中 ${lowRatingCount} 条为 1–2 星，请及时查看。\n${head}${more}`
        : `新增评论平均 ${average.toFixed(1)} 星。\n${head}${more}`;

    const payload = {
      eventType: 'review.created',
      title: `${input.applicationName} 在${input.storeLabel}收到 ${eligible.length} 条新评论`,
      message,
      url: input.storeUrl,
      ruleName: rule.name,
      applicationId: input.applicationId,
      storeType: input.storeType,
      storeLabel: input.storeLabel,
      reviewCount: eligible.length,
      lowRatingCount,
      averageRating: Number(average.toFixed(2)),
      reviewIds: eligible.slice(0, 20).map((review) => review.publicId),
      fields: [
        { label: '应用', value: input.applicationName },
        { label: '市场', value: input.storeLabel },
        { label: '新增评论', value: `${eligible.length} 条` },
        { label: '低星(1–2)', value: `${lowRatingCount} 条` },
      ] satisfies NotificationField[],
    };

    for (const channelId of channelIds) {
      inserted += await insertOutbox(db, {
        workspaceId: input.workspaceId,
        channelId,
        eventType: 'review.created',
        dedupeKey: `${input.dedupeKey}:${rule.id}`,
        payload,
      });
    }
  }
  return inserted;
}

export async function buildOutboxForReview(
  db: D1Database,
  input: SingleReviewNotificationInput,
): Promise<number> {
  const matched = await matchingRules(
    db,
    input.workspaceId,
    input.eventType,
    input.applicationId,
    input.rating,
  );
  let inserted = 0;
  for (const { rule, channelIds } of matched) {
    const payload = {
      eventType: input.eventType,
      title: `${input.applicationName} 收到 ${input.rating} 星评价`,
      message: (input.content ?? '').slice(0, 300) || '（无评价内容）',
      reviewId: input.reviewPublicId,
      applicationId: input.applicationId,
      applicationName: input.applicationName,
      storeType: input.storeType,
      storeLabel: input.storeLabel,
      rating: input.rating,
      ratingStars: stars(input.rating),
      authorName: input.authorName,
      countryCode: input.countryCode,
      reviewTitle: input.title,
      url: input.url,
      ruleName: rule.name,
    };
    for (const channelId of channelIds) {
      inserted += await insertOutbox(db, {
        workspaceId: input.workspaceId,
        channelId,
        eventType: input.eventType,
        dedupeKey: `${input.reviewPublicId}:${input.eventType}:${rule.id}`,
        payload,
      });
    }
  }
  return inserted;
}

export { collapseSnippet, stars };
