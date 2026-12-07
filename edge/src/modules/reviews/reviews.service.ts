import { CredentialCrypto } from '../../lib/crypto';
import { DomainError } from '../../lib/errors';
import type { AppContext } from '../../lib/http';
import { newPublicId } from '../../lib/ids';
import { nowIso } from '../../lib/time';
import type { AuthUser } from '../auth/auth.service';
import type {
  CreateReviewNoteInput,
  ReviewListQuery,
  ReviewSort,
  UpdateReviewStatusInput,
} from './reviews.schema';
import {
  STORE_LABELS,
  StoreReplyError,
  isKnownStore,
  publishReply,
  supportsReply,
} from './reviews.reply';

const EXCERPT_LENGTH = 280;

/** SQLite column names (not entity properties, unlike the TypeORM original). */
const SORT_SQL: Record<ReviewSort, [string, 'ASC' | 'DESC']> = {
  newest: ['r.source_created_at', 'DESC'],
  oldest: ['r.source_created_at', 'ASC'],
  rating_desc: ['r.rating', 'DESC'],
  rating_asc: ['r.rating', 'ASC'],
  updated: ['r.last_synced_at', 'DESC'],
};

const REVIEW_SELECT = `SELECT r.*,
         a.public_id AS app_public_id,
         a.name AS app_name,
         a.icon_url AS app_icon_url,
         sa.public_id AS sa_public_id,
         sa.external_app_id AS sa_external_app_id,
         sa.store_url AS sa_store_url,
         sa.display_name AS sa_display_name
    FROM reviews r
    LEFT JOIN applications a ON a.id = r.application_id
    LEFT JOIN store_apps sa ON sa.id = r.store_app_id`;

interface ReviewRow {
  id: number;
  public_id: string;
  workspace_id: number;
  application_id: number;
  store_app_id: number;
  store_type: string;
  external_review_id: string;
  rating: number;
  title: string | null;
  content: string | null;
  author_name: string | null;
  country_code: string | null;
  language_code: string | null;
  app_version: string | null;
  device: string | null;
  os_version: string | null;
  source_created_at: string;
  source_updated_at: string | null;
  developer_reply: string | null;
  developer_reply_at: string | null;
  internal_status: string;
  sentiment: string | null;
  sentiment_score: number | null;
  topics: string | null;
  analysis_version: string | null;
  analyzed_at: string | null;
  raw_data: string | null;
  first_seen_at: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

interface JoinedReviewRow extends ReviewRow {
  app_public_id: string | null;
  app_name: string | null;
  app_icon_url: string | null;
  sa_public_id: string | null;
  sa_external_app_id: string | null;
  sa_store_url: string | null;
  sa_display_name: string | null;
}

interface ReviewEventRow {
  public_id: string;
  event_type: string;
  old_values: string | null;
  new_values: string | null;
  source: string;
  created_at: string;
}

interface ReviewNoteRow {
  public_id: string;
  content: string;
  user_id: number | null;
  created_at: string;
  updated_at: string;
  author_public_id: string | null;
  author_display_name: string | null;
}

interface StoreAppRow {
  id: number;
  public_id: string;
  store_connection_id: number | null;
  store_type: string;
  external_app_id: string;
  store_url: string | null;
  display_name: string | null;
}

interface StoreConnectionRow {
  credential_ciphertext: string;
  credential_key_version: number;
}

export interface PublicReview {
  id: string;
  rating: number;
  title: string | null;
  contentExcerpt: string;
  authorName: string | null;
  countryCode: string | null;
  languageCode: string | null;
  appVersion: string | null;
  device: string | null;
  osVersion: string | null;
  sourceCreatedAt: string;
  sourceUpdatedAt: string | null;
  firstSeenAt: string | null;
  lastSyncedAt: string | null;
  developerReply: string | null;
  developerReplyAt: string | null;
  internalStatus: string;
  storeType: string;
  externalReviewId: string;
  sentiment: string | null;
  sentimentScore: number | null;
  topics: string[];
  application: { id: string; name: string; iconUrl: string | null } | null;
  storeApp: {
    id: string;
    externalAppId: string;
    storeUrl: string | null;
    displayName: string | null;
  } | null;
}

export interface PublicReviewEvent {
  id: string;
  eventType: string;
  oldValues: unknown;
  newValues: unknown;
  source: string;
  createdAt: string;
}

export interface PublicReviewNote {
  id: string;
  content: string;
  author: { id: string; displayName: string | null } | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedReviews {
  items: PublicReview[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listReviews(
  c: AppContext,
  query: ReviewListQuery,
): Promise<PaginatedReviews> {
  const workspace = c.get('workspace')!;
  const conditions = [
    'r.workspace_id = ?',
    "r.application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')",
  ];
  const params: Array<string | number> = [workspace.id];

  if (query.applicationId) {
    conditions.push(
      'r.application_id = (SELECT id FROM applications WHERE public_id = ?)',
    );
    params.push(query.applicationId);
  }
  if (query.storeType) {
    conditions.push('r.store_type = ?');
    params.push(query.storeType);
  }
  if (query.rating !== undefined) {
    conditions.push('r.rating = ?');
    params.push(query.rating);
  }
  if (query.status) {
    conditions.push('r.internal_status = ?');
    params.push(query.status);
  }
  if (query.country) {
    conditions.push('r.country_code = ?');
    params.push(query.country.toUpperCase());
  }
  if (query.sentiment) {
    conditions.push('r.sentiment = ?');
    params.push(query.sentiment);
  }
  if (query.topic) {
    conditions.push('r.topics LIKE ?');
    params.push(`%"${query.topic}"%`);
  }
  if (query.appVersion) {
    conditions.push('r.app_version = ?');
    params.push(query.appVersion);
  }
  if (query.keyword) {
    conditions.push('(r.title LIKE ? OR r.content LIKE ? OR r.author_name LIKE ?)');
    const keyword = `%${query.keyword.trim()}%`;
    params.push(keyword, keyword, keyword);
  }
  if (query.from) {
    conditions.push('r.source_created_at >= ?');
    params.push(new Date(query.from).toISOString());
  }
  if (query.to) {
    conditions.push('r.source_created_at <= ?');
    params.push(new Date(query.to).toISOString());
  }

  const where = conditions.join(' AND ');
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM reviews r WHERE ${where}`,
  )
    .bind(...params)
    .first<{ total: number }>();

  const [sortColumn, sortDirection] = SORT_SQL[query.sort ?? 'newest'];
  const offset = (query.page - 1) * query.pageSize;
  const rows = await c.env.DB.prepare(
    `${REVIEW_SELECT} WHERE ${where} ORDER BY ${sortColumn} ${sortDirection}, r.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, query.pageSize, offset)
    .all<JoinedReviewRow>();

  return {
    items: rows.results.map(toPublicReview),
    total: Number(totalRow?.total ?? 0),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function listCountries(
  c: AppContext,
): Promise<{ countries: Array<{ countryCode: string; count: number }> }> {
  const workspace = c.get('workspace')!;
  const rows = await c.env.DB.prepare(
    `SELECT r.country_code AS countryCode, COUNT(*) AS count
       FROM reviews r
      WHERE r.workspace_id = ?
        AND r.country_code IS NOT NULL AND r.country_code <> ''
        AND r.application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')
      GROUP BY r.country_code
      ORDER BY COUNT(*) DESC, r.country_code ASC`,
  )
    .bind(workspace.id)
    .all<{ countryCode: string; count: number | string }>();

  return {
    countries: rows.results.map((row) => ({
      countryCode: row.countryCode,
      count: Number(row.count),
    })),
  };
}

export async function getReviewDetail(c: AppContext, publicId: string) {
  const workspace = c.get('workspace')!;
  const review = await findReview(c, workspace.id, publicId);
  const decorated = toPublicReview(
    await findJoinedReview(c, workspace.id, publicId),
  );
  const [events, notes] = await Promise.all([
    listReviewEventsFor(c, workspace.id, review.id),
    listReviewNotesFor(c, workspace.id, review.id),
  ]);
  return { ...decorated, content: review.content, events, notes: notes.items };
}

export async function replyToReview(
  c: AppContext,
  publicId: string,
  body: string,
  actorUserId: string,
) {
  const workspace = c.get('workspace')!;
  const review = await findReview(c, workspace.id, publicId);
  if (review.developer_reply) {
    throw DomainError.conflict(
      'REVIEW_ALREADY_REPLIED',
      '该评价已有开发者回复，商店侧不支持覆盖',
    );
  }

  const storeApp = await c.env.DB.prepare(
    `SELECT id, public_id, store_connection_id, store_type, external_app_id, store_url, display_name
       FROM store_apps WHERE id = ?`,
  )
    .bind(review.store_app_id)
    .first<StoreAppRow>();
  if (!storeApp) {
    throw DomainError.notFound('STORE_APP_NOT_FOUND', 'Store app binding not found');
  }

  const storeType = review.store_type;
  if (!isKnownStore(storeType)) {
    throw DomainError.unprocessable(
      'STORE_NOT_SUPPORTED',
      `不支持的商店类型：${storeType}`,
    );
  }
  if (!supportsReply(storeType)) {
    throw DomainError.unprocessable(
      'REPLY_NOT_SUPPORTED',
      `${STORE_LABELS[storeType] ?? storeType} 暂不支持在线回复`,
    );
  }

  let connection: StoreConnectionRow | null = null;
  if (storeApp.store_connection_id) {
    connection = await c.env.DB.prepare(
      `SELECT credential_ciphertext, credential_key_version
         FROM store_connections WHERE id = ? AND workspace_id = ?`,
    )
      .bind(storeApp.store_connection_id, workspace.id)
      .first<StoreConnectionRow>();
    if (!connection) {
      throw DomainError.unprocessable(
        'CREDENTIAL_UNAVAILABLE',
        '该同步策略使用的凭据已被删除，无法回复',
      );
    }
  }

  let credentials: Record<string, unknown> = {};
  if (connection) {
    const crypto = await CredentialCrypto.create(
      c.env.CREDENTIAL_ENCRYPTION_KEY,
      connection.credential_key_version ?? 1,
    );
    const plaintext = await crypto.decrypt(connection.credential_ciphertext);
    credentials = JSON.parse(plaintext) as Record<string, unknown>;
  }

  try {
    await publishReply(storeType, credentials, {
      externalAppId: storeApp.external_app_id,
      reviewExternalId: review.external_review_id,
      body,
    });
  } catch (error) {
    if (error instanceof StoreReplyError) {
      if (error.code === 'REVIEW_ALREADY_REPLIED') {
        throw DomainError.conflict(
          error.code,
          '商店侧已有回复，请先同步获取最新回复内容',
        );
      }
      throw new DomainError(
        error.code,
        error.message.slice(0, 500),
        error.code === 'STORE_AUTH_FAILED' ? 422 : 502,
      );
    }
    throw new DomainError(
      'REPLY_FAILED',
      error instanceof Error ? error.message.slice(0, 500) : 'Reply failed',
      502,
    );
  }

  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE reviews SET developer_reply = ?, developer_reply_at = ?, updated_at = ? WHERE id = ?',
    ).bind(body, now, now, review.id),
    c.env.DB.prepare(
      `INSERT INTO review_events
         (public_id, workspace_id, review_id, event_type, old_values, new_values, source, created_at)
       VALUES (?, ?, ?, 'replied', NULL, ?, 'user', ?)`,
    ).bind(
      newPublicId(),
      workspace.id,
      review.id,
      JSON.stringify({ body, actorUserId }),
      now,
    ),
  ]);

  return getReviewDetail(c, publicId);
}

export async function updateReviewStatus(
  c: AppContext,
  publicId: string,
  input: UpdateReviewStatusInput,
  actorUserId: string,
) {
  const workspace = c.get('workspace')!;
  const review = await findReview(c, workspace.id, publicId);
  const previous = review.internal_status;

  if (previous !== input.status) {
    const now = nowIso();
    await c.env.DB.batch([
      c.env.DB.prepare(
        'UPDATE reviews SET internal_status = ?, updated_at = ? WHERE id = ?',
      ).bind(input.status, now, review.id),
      c.env.DB.prepare(
        `INSERT INTO review_events
           (public_id, workspace_id, review_id, event_type, old_values, new_values, source, created_at)
         VALUES (?, ?, ?, 'status_changed', ?, ?, 'user', ?)`,
      ).bind(
        newPublicId(),
        workspace.id,
        review.id,
        JSON.stringify({ internalStatus: previous }),
        JSON.stringify({ internalStatus: input.status, actorUserId }),
        now,
      ),
    ]);
  }

  const joined = await findJoinedReview(c, workspace.id, publicId);
  return { ...toPublicReview(joined), content: joined.content };
}

export async function listReviewEvents(c: AppContext, publicId: string) {
  const workspace = c.get('workspace')!;
  const review = await findReview(c, workspace.id, publicId);
  return listReviewEventsFor(c, workspace.id, review.id);
}

export async function listReviewNotes(c: AppContext, publicId: string) {
  const workspace = c.get('workspace')!;
  const review = await findReview(c, workspace.id, publicId);
  return listReviewNotesFor(c, workspace.id, review.id);
}

export async function addReviewNote(
  c: AppContext,
  publicId: string,
  input: CreateReviewNoteInput,
  user: AuthUser,
): Promise<PublicReviewNote> {
  const workspace = c.get('workspace')!;
  const review = await findReview(c, workspace.id, publicId);
  const now = nowIso();
  const notePublicId = newPublicId();
  const content = input.content.trim();

  await c.env.DB.prepare(
    `INSERT INTO review_notes
       (public_id, workspace_id, review_id, user_id, content, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(notePublicId, workspace.id, review.id, user.id, content, now, now)
    .run();

  return {
    id: notePublicId,
    content,
    author: { id: user.publicId, displayName: user.displayName },
    createdAt: now,
    updatedAt: now,
  };
}

async function findReview(
  c: AppContext,
  workspaceId: number,
  publicId: string,
): Promise<ReviewRow> {
  const row = await c.env.DB.prepare(
    'SELECT * FROM reviews WHERE workspace_id = ? AND public_id = ?',
  )
    .bind(workspaceId, publicId)
    .first<ReviewRow>();
  if (!row) throw DomainError.notFound('REVIEW_NOT_FOUND', 'Review not found');
  return row;
}

async function findJoinedReview(
  c: AppContext,
  workspaceId: number,
  publicId: string,
): Promise<JoinedReviewRow> {
  const row = await c.env.DB.prepare(
    `${REVIEW_SELECT} WHERE r.workspace_id = ? AND r.public_id = ?`,
  )
    .bind(workspaceId, publicId)
    .first<JoinedReviewRow>();
  if (!row) throw DomainError.notFound('REVIEW_NOT_FOUND', 'Review not found');
  return row;
}

async function listReviewEventsFor(
  c: AppContext,
  workspaceId: number,
  reviewId: number,
): Promise<PublicReviewEvent[]> {
  const rows = await c.env.DB.prepare(
    `SELECT public_id, event_type, old_values, new_values, source, created_at
       FROM review_events
      WHERE workspace_id = ? AND review_id = ?
      ORDER BY created_at DESC
      LIMIT 100`,
  )
    .bind(workspaceId, reviewId)
    .all<ReviewEventRow>();

  return rows.results.map((event) => ({
    id: event.public_id,
    eventType: event.event_type,
    oldValues: parseJsonText(event.old_values),
    newValues: parseJsonText(event.new_values),
    source: event.source,
    createdAt: event.created_at,
  }));
}

async function listReviewNotesFor(
  c: AppContext,
  workspaceId: number,
  reviewId: number,
): Promise<{ items: PublicReviewNote[]; total: number }> {
  const rows = await c.env.DB.prepare(
    `SELECT n.public_id, n.content, n.user_id, n.created_at, n.updated_at,
            u.public_id AS author_public_id, u.display_name AS author_display_name
       FROM review_notes n
       LEFT JOIN users u ON u.id = n.user_id
      WHERE n.workspace_id = ? AND n.review_id = ?
      ORDER BY n.created_at DESC`,
  )
    .bind(workspaceId, reviewId)
    .all<ReviewNoteRow>();

  const items = rows.results.map((note) => ({
    id: note.public_id,
    content: note.content,
    author: note.author_public_id
      ? { id: note.author_public_id, displayName: note.author_display_name }
      : null,
    createdAt: note.created_at,
    updatedAt: note.updated_at,
  }));
  return { items, total: items.length };
}

function toPublicReview(row: JoinedReviewRow): PublicReview {
  const content = row.content ?? '';
  return {
    id: row.public_id,
    rating: row.rating,
    title: row.title,
    contentExcerpt:
      content.length > EXCERPT_LENGTH ? `${content.slice(0, EXCERPT_LENGTH)}…` : content,
    authorName: row.author_name,
    countryCode: row.country_code,
    languageCode: row.language_code,
    appVersion: row.app_version,
    device: row.device,
    osVersion: row.os_version,
    sourceCreatedAt: row.source_created_at,
    sourceUpdatedAt: row.source_updated_at,
    firstSeenAt: row.first_seen_at,
    lastSyncedAt: row.last_synced_at,
    developerReply: row.developer_reply,
    developerReplyAt: row.developer_reply_at,
    internalStatus: row.internal_status,
    storeType: row.store_type,
    externalReviewId: row.external_review_id,
    sentiment: row.sentiment ?? null,
    sentimentScore: row.sentiment_score ?? null,
    topics: parseTopics(row.topics),
    application: row.app_public_id
      ? { id: row.app_public_id, name: row.app_name ?? '', iconUrl: row.app_icon_url }
      : null,
    storeApp: row.sa_public_id
      ? {
          id: row.sa_public_id,
          externalAppId: row.sa_external_app_id ?? '',
          storeUrl: row.sa_store_url,
          displayName: row.sa_display_name,
        }
      : null,
  };
}

function parseTopics(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function parseJsonText(value: string | null): unknown {
  if (value === null || value === '') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
