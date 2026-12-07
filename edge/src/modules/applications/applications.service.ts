import type { AppContext } from '../../lib/http';
import type { Page } from '../../lib/http';
import { DomainError } from '../../lib/errors';
import { newPublicId } from '../../lib/ids';
import { nowIso } from '../../lib/time';
import { STORE_APP_ID_HINTS, STORE_LABELS } from '../stores/stores.constants';
import type {
  ApplicationQuery,
  CreateApplicationInput,
  CreateApplicationStoreInput,
  CreateStoreAppInput,
  StoreAppListQuery,
  StoreAppQuery,
  UpdateApplicationInput,
  UpdateApplicationStoreInput,
  UpdateStoreAppInput,
} from './applications.schema';

/* ------------------------------------------------------------------ rows */

export interface ApplicationRow {
  id: number;
  public_id: string;
  workspace_id: number;
  name: string;
  icon_url: string | null;
  bundle_id: string | null;
  package_name: string | null;
  description: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface ApplicationStoreRow {
  id: number;
  public_id: string;
  workspace_id: number;
  application_id: number;
  store_type: string;
  external_app_id: string;
  display_name: string | null;
  store_url: string | null;
  icon_url: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface StoreAppRow {
  id: number;
  public_id: string;
  workspace_id: number;
  application_id: number;
  store_connection_id: number | null;
  store_type: string;
  external_app_id: string;
  country_code: string;
  store_url: string | null;
  display_name: string | null;
  icon_url: string | null;
  status: string;
  official_rating: number | null;
  official_rating_count: number | null;
  official_rating_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SyncConfigRow {
  id: number;
  workspace_id: number;
  store_app_id: number;
  enabled: number;
  interval_minutes: number;
  next_sync_at: string | null;
  last_started_at: string | null;
  last_synced_at: string | null;
  last_error_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
}

interface StoreConnectionBrief {
  id: number;
  public_id: string;
  name: string;
  status: string;
  store_type: string;
}

interface ReviewTaskRow {
  id: number;
  public_id: string;
  status: string;
  scheduled_at: string;
  next_retry_at: string | null;
}

/* --------------------------------------------------------------- publics */

export interface PublicApplicationStore {
  id: string;
  storeType: string;
  externalAppId: string;
  displayName: string | null;
  storeUrl: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppStats {
  storeAppCount: number;
  enabledStoreAppCount: number;
  lastSyncedAt: string | null;
  reviewCount: number;
  newReviews7d: number;
  averageRating: number | null;
  officialRating: number | null;
  officialRatingCount: number | null;
}

export interface PublicApplication {
  id: string;
  name: string;
  iconUrl: string | null;
  bundleId: string | null;
  packageName: string | null;
  stores: PublicApplicationStore[];
  description: string | null;
  status: string;
  storeAppCount: number;
  enabledStoreAppCount: number;
  lastSyncedAt: string | null;
  reviewCount: number;
  newReviews7d: number;
  averageRating: number | null;
  officialRating: number | null;
  officialRatingCount: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStoreApp {
  id: string;
  applicationId: string | null;
  application: { id: string; name: string; iconUrl: string | null } | null;
  storeType: string;
  externalAppId: string;
  countryCode: string;
  storeUrl: string | null;
  displayName: string | null;
  iconUrl: string | null;
  status: string;
  officialRating: number | null;
  officialRatingCount: number | null;
  officialRatingUpdatedAt: string | null;
  connection: { id: string; name: string; status: string } | null;
  sync: {
    enabled: boolean;
    intervalMinutes: number;
    nextSyncAt: string | null;
    lastStartedAt: string | null;
    lastSyncedAt: string | null;
    lastErrorAt: string | null;
    lastErrorCode: string | null;
    lastErrorMessage: string | null;
  } | null;
  reviewCount: number;
  lastReviewAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const EMPTY_STATS: AppStats = {
  storeAppCount: 0,
  enabledStoreAppCount: 0,
  lastSyncedAt: null,
  reviewCount: 0,
  newReviews7d: 0,
  averageRating: null,
  officialRating: null,
  officialRatingCount: null,
};

function round2(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function toPublicApplication(
  row: ApplicationRow,
  stats?: AppStats,
  stores?: PublicApplicationStore[],
): PublicApplication {
  const s = stats ?? EMPTY_STATS;
  return {
    id: row.public_id,
    name: row.name,
    iconUrl: row.icon_url,
    bundleId: row.bundle_id,
    packageName: row.package_name,
    stores: stores ?? [],
    description: row.description,
    status: row.status,
    storeAppCount: s.storeAppCount,
    enabledStoreAppCount: s.enabledStoreAppCount,
    lastSyncedAt: s.lastSyncedAt,
    reviewCount: s.reviewCount,
    newReviews7d: s.newReviews7d,
    averageRating: s.averageRating,
    officialRating: s.officialRating,
    officialRatingCount: s.officialRatingCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPublicApplicationStore(row: ApplicationStoreRow): PublicApplicationStore {
  return {
    id: row.public_id,
    storeType: row.store_type,
    externalAppId: row.external_app_id,
    displayName: row.display_name,
    storeUrl: row.store_url,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* -------------------------------------------------------------- helpers */

function trimOrNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function placeholders(count: number): string {
  return new Array(count).fill('?').join(', ');
}

async function findApplication(
  c: AppContext,
  workspaceId: number,
  publicId: string,
): Promise<ApplicationRow> {
  const row = await c.env.DB.prepare(
    `SELECT * FROM applications WHERE workspace_id = ? AND public_id = ?`,
  )
    .bind(workspaceId, publicId)
    .first<ApplicationRow>();
  if (!row) throw DomainError.notFound('APPLICATION_NOT_FOUND', 'Application not found');
  return row;
}

async function findStoreApp(
  c: AppContext,
  workspaceId: number,
  publicId: string,
): Promise<StoreAppRow> {
  const row = await c.env.DB.prepare(
    `SELECT * FROM store_apps WHERE workspace_id = ? AND public_id = ?`,
  )
    .bind(workspaceId, publicId)
    .first<StoreAppRow>();
  if (!row) throw DomainError.notFound('STORE_APP_NOT_FOUND', 'Store app binding not found');
  return row;
}

async function findApplicationStore(
  c: AppContext,
  workspaceId: number,
  publicId: string,
): Promise<ApplicationStoreRow> {
  const row = await c.env.DB.prepare(
    `SELECT * FROM application_stores WHERE workspace_id = ? AND public_id = ?`,
  )
    .bind(workspaceId, publicId)
    .first<ApplicationStoreRow>();
  if (!row) throw DomainError.notFound('APPLICATION_STORE_NOT_FOUND', '商店配置不存在');
  return row;
}

async function storesFor(
  c: AppContext,
  workspaceId: number,
  applicationIds: number[],
): Promise<Map<number, PublicApplicationStore[]>> {
  const map = new Map<number, PublicApplicationStore[]>();
  if (applicationIds.length === 0) return map;
  const rows = await c.env.DB.prepare(
    `SELECT * FROM application_stores
      WHERE workspace_id = ? AND application_id IN (${placeholders(applicationIds.length)})
      ORDER BY created_at ASC`,
  )
    .bind(workspaceId, ...applicationIds)
    .all<ApplicationStoreRow>();
  for (const row of rows.results) {
    const list = map.get(row.application_id) ?? [];
    list.push(toPublicApplicationStore(row));
    map.set(row.application_id, list);
  }
  return map;
}

/* --------------------------------------------------------------- stats */

export async function statsFor(
  c: AppContext,
  workspaceId: number,
  applicationIds: number[],
): Promise<Map<number, AppStats>> {
  const stats = new Map<number, AppStats>();
  if (applicationIds.length === 0) return stats;
  const ids = placeholders(applicationIds.length);
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [storeRows, syncRows, reviewRows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT application_id AS applicationId,
              COUNT(*) AS storeAppCount,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS enabledStoreAppCount,
              SUM(CASE WHEN official_rating IS NULL THEN 0
                       ELSE official_rating * COALESCE(official_rating_count, 1) END) AS officialWeighted,
              SUM(CASE WHEN official_rating IS NULL THEN 0
                       ELSE COALESCE(official_rating_count, 1) END) AS officialWeight,
              SUM(COALESCE(official_rating_count, 0)) AS officialRatingCount
         FROM store_apps
        WHERE workspace_id = ? AND application_id IN (${ids}) AND status != 'disabled'
        GROUP BY application_id`,
    )
      .bind(workspaceId, ...applicationIds)
      .all<{
        applicationId: number;
        storeAppCount: number;
        enabledStoreAppCount: number;
        officialWeighted: number | null;
        officialWeight: number | null;
        officialRatingCount: number | null;
      }>(),
    c.env.DB.prepare(
      `SELECT sa.application_id AS applicationId, MAX(sc.last_synced_at) AS lastSyncedAt
         FROM store_sync_configs sc
         JOIN store_apps sa ON sa.id = sc.store_app_id
        WHERE sc.workspace_id = ? AND sa.application_id IN (${ids}) AND sa.status != 'disabled'
        GROUP BY sa.application_id`,
    )
      .bind(workspaceId, ...applicationIds)
      .all<{ applicationId: number; lastSyncedAt: string | null }>(),
    c.env.DB.prepare(
      `SELECT application_id AS applicationId,
              COUNT(*) AS reviewCount,
              SUM(CASE WHEN source_created_at >= ? THEN 1 ELSE 0 END) AS newReviews7d,
              AVG(rating) AS averageRating
         FROM reviews
        WHERE workspace_id = ? AND application_id IN (${ids})
        GROUP BY application_id`,
    )
      .bind(since, workspaceId, ...applicationIds)
      .all<{
        applicationId: number;
        reviewCount: number;
        newReviews7d: number | null;
        averageRating: number | null;
      }>(),
  ]);

  const storeMap = new Map(storeRows.results.map((row) => [row.applicationId, row]));
  const syncMap = new Map(syncRows.results.map((row) => [row.applicationId, row.lastSyncedAt]));
  const reviewMap = new Map(reviewRows.results.map((row) => [row.applicationId, row]));

  for (const applicationId of applicationIds) {
    const store = storeMap.get(applicationId);
    const review = reviewMap.get(applicationId);
    const weight = Number(store?.officialWeight ?? 0);
    stats.set(applicationId, {
      storeAppCount: Number(store?.storeAppCount ?? 0),
      enabledStoreAppCount: Number(store?.enabledStoreAppCount ?? 0),
      lastSyncedAt: syncMap.get(applicationId) ?? null,
      reviewCount: Number(review?.reviewCount ?? 0),
      newReviews7d: Number(review?.newReviews7d ?? 0),
      averageRating: round2(review?.averageRating ?? null),
      officialRating: weight > 0 ? round2(Number(store?.officialWeighted ?? 0) / weight) : null,
      officialRatingCount: Number(store?.officialRatingCount ?? 0) > 0
        ? Number(store?.officialRatingCount)
        : null,
    });
  }
  return stats;
}

export async function decorateApplications(
  c: AppContext,
  workspaceId: number,
  rows: ApplicationRow[],
): Promise<PublicApplication[]> {
  const ids = rows.map((row) => row.id);
  const [stats, stores] = await Promise.all([statsFor(c, workspaceId, ids), storesFor(c, workspaceId, ids)]);
  return rows.map((row) => toPublicApplication(row, stats.get(row.id), stores.get(row.id) ?? []));
}

/* ------------------------------------------------------ store app decoration */

export async function decorateStoreApps(
  c: AppContext,
  workspaceId: number,
  rows: StoreAppRow[],
): Promise<PublicStoreApp[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const idList = placeholders(ids.length);

  const [configRows, connectionRows, reviewRows, applicationRows] = await Promise.all([
    c.env.DB.prepare(`SELECT * FROM store_sync_configs WHERE store_app_id IN (${idList})`)
      .bind(...ids)
      .all<SyncConfigRow>(),
    c.env.DB.prepare(
      `SELECT id, public_id, name, status FROM store_connections WHERE workspace_id = ? AND id IN (${idList})`,
    )
      .bind(workspaceId, ...ids)
      .all<StoreConnectionBrief>(),
    c.env.DB.prepare(
      `SELECT store_app_id AS storeAppId, COUNT(*) AS reviewCount, MAX(source_created_at) AS lastReviewAt
         FROM reviews WHERE store_app_id IN (${idList}) GROUP BY store_app_id`,
    )
      .bind(...ids)
      .all<{ storeAppId: number; reviewCount: number; lastReviewAt: string | null }>(),
    c.env.DB.prepare(`SELECT * FROM applications WHERE id IN (${idList})`)
      .bind(...ids)
      .all<ApplicationRow>(),
  ]);

  const configMap = new Map(configRows.results.map((row) => [row.store_app_id, row]));
  const connectionMap = new Map(connectionRows.results.map((row) => [row.id, row]));
  const reviewMap = new Map(reviewRows.results.map((row) => [row.storeAppId, row]));
  const applicationMap = new Map(applicationRows.results.map((row) => [row.id, row]));

  return rows.map((row) => {
    const config = configMap.get(row.id);
    const connection = row.store_connection_id ? connectionMap.get(row.store_connection_id) : undefined;
    const review = reviewMap.get(row.id);
    const application = applicationMap.get(row.application_id);
    return {
      id: row.public_id,
      applicationId: application?.public_id ?? null,
      application: application
        ? { id: application.public_id, name: application.name, iconUrl: application.icon_url }
        : null,
      storeType: row.store_type,
      externalAppId: row.external_app_id,
      countryCode: row.country_code,
      storeUrl: row.store_url,
      displayName: row.display_name,
      iconUrl: row.icon_url,
      status: row.status,
      officialRating: row.official_rating === null ? null : Number(row.official_rating),
      officialRatingCount: row.official_rating_count === null ? null : Number(row.official_rating_count),
      officialRatingUpdatedAt: row.official_rating_updated_at,
      connection: connection
        ? { id: connection.public_id, name: connection.name, status: connection.status }
        : null,
      sync: config
        ? {
            enabled: config.enabled === 1,
            intervalMinutes: Number(config.interval_minutes),
            nextSyncAt: config.next_sync_at,
            lastStartedAt: config.last_started_at,
            lastSyncedAt: config.last_synced_at,
            lastErrorAt: config.last_error_at,
            lastErrorCode: config.last_error_code,
            lastErrorMessage: config.last_error_message,
          }
        : null,
      reviewCount: Number(review?.reviewCount ?? 0),
      lastReviewAt: review?.lastReviewAt ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

/* ----------------------------------------------------------- applications */

export async function listApplications(
  c: AppContext,
  query: ApplicationQuery,
): Promise<Page<PublicApplication>> {
  const workspace = c.get('workspace')!;
  const conditions = ['workspace_id = ?'];
  const binds: unknown[] = [workspace.id];

  if (query.status) {
    conditions.push('status = ?');
    binds.push(query.status);
  } else {
    conditions.push(`status != 'archived'`);
  }
  if (query.keyword?.trim()) {
    conditions.push('(name LIKE ? OR bundle_id LIKE ? OR package_name LIKE ?)');
    const like = `%${query.keyword.trim()}%`;
    binds.push(like, like, like);
  }
  const where = conditions.join(' AND ');

  const [rows, total] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM applications WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
      .bind(...binds, query.pageSize, (query.page - 1) * query.pageSize)
      .all<ApplicationRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM applications WHERE ${where}`)
      .bind(...binds)
      .first<{ total: number }>(),
  ]);

  return {
    items: await decorateApplications(c, workspace.id, rows.results),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(total?.total ?? 0),
  };
}

export async function createApplication(
  c: AppContext,
  dto: CreateApplicationInput,
): Promise<PublicApplication> {
  const workspace = c.get('workspace')!;
  const now = nowIso();
  const publicId = newPublicId();
  await c.env.DB.prepare(
    `INSERT INTO applications
       (public_id, workspace_id, name, icon_url, bundle_id, package_name, description, status,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
  )
    .bind(
      publicId,
      workspace.id,
      dto.name.trim(),
      trimOrNull(dto.iconUrl),
      trimOrNull(dto.bundleId),
      trimOrNull(dto.packageName),
      trimOrNull(dto.description),
      now,
      now,
    )
    .run();

  const row = await findApplication(c, workspace.id, publicId);
  return toPublicApplication(row);
}

export async function getApplication(
  c: AppContext,
  publicId: string,
): Promise<PublicApplication & { storeApps: PublicStoreApp[] }> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, publicId);

  const [storeAppRows, stats, stores] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM store_apps
        WHERE workspace_id = ? AND application_id = ? AND status != 'disabled'
        ORDER BY created_at ASC`,
    )
      .bind(workspace.id, application.id)
      .all<StoreAppRow>(),
    statsFor(c, workspace.id, [application.id]),
    storesFor(c, workspace.id, [application.id]),
  ]);

  return {
    ...toPublicApplication(application, stats.get(application.id), stores.get(application.id) ?? []),
    storeApps: await decorateStoreApps(c, workspace.id, storeAppRows.results),
  };
}

export async function updateApplication(
  c: AppContext,
  publicId: string,
  dto: UpdateApplicationInput,
): Promise<PublicApplication> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, publicId);
  const now = nowIso();

  const updates: string[] = [];
  const binds: unknown[] = [];
  if (dto.name !== undefined) {
    updates.push('name = ?');
    binds.push(dto.name.trim());
  }
  if (dto.iconUrl !== undefined) {
    updates.push('icon_url = ?');
    binds.push(trimOrNull(dto.iconUrl));
  }
  if (dto.bundleId !== undefined) {
    updates.push('bundle_id = ?');
    binds.push(trimOrNull(dto.bundleId));
  }
  if (dto.packageName !== undefined) {
    updates.push('package_name = ?');
    binds.push(trimOrNull(dto.packageName));
  }
  if (dto.description !== undefined) {
    updates.push('description = ?');
    binds.push(trimOrNull(dto.description));
  }
  if (dto.status !== undefined) {
    updates.push('status = ?');
    binds.push(dto.status);
  }
  updates.push('updated_at = ?');
  binds.push(now);
  binds.push(application.id);

  const statements = [
    c.env.DB.prepare(`UPDATE applications SET ${updates.join(', ')} WHERE id = ?`).bind(...binds),
  ];
  if (dto.status === 'archived') {
    statements.push(...pauseStatements(c, application.id, now));
  }
  await c.env.DB.batch(statements);

  const row = await findApplication(c, workspace.id, publicId);
  const stats = await statsFor(c, workspace.id, [row.id]);
  return toPublicApplication(row, stats.get(row.id));
}

function pauseStatements(c: AppContext, applicationId: number, now: string) {
  return [
    c.env.DB.prepare(
      `UPDATE store_apps SET status = 'paused', updated_at = ? WHERE application_id = ?`,
    ).bind(now, applicationId),
    c.env.DB.prepare(
      `UPDATE store_sync_configs SET enabled = 0, next_sync_at = NULL, updated_at = ?
        WHERE store_app_id IN (SELECT id FROM store_apps WHERE application_id = ?)`,
    ).bind(now, applicationId),
  ];
}

export async function archiveApplication(c: AppContext, publicId: string): Promise<void> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, publicId);
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE applications SET status = 'archived', updated_at = ? WHERE id = ?`,
    ).bind(now, application.id),
    c.env.DB.prepare(
      `UPDATE store_apps SET status = 'disabled', updated_at = ? WHERE application_id = ?`,
    ).bind(now, application.id),
    c.env.DB.prepare(
      `UPDATE store_sync_configs SET enabled = 0, next_sync_at = NULL, updated_at = ?
        WHERE store_app_id IN (SELECT id FROM store_apps WHERE application_id = ?)`,
    ).bind(now, application.id),
  ]);
}

export async function purgeApplication(c: AppContext, publicId: string): Promise<void> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, publicId);
  const appId = application.id;
  await c.env.DB.batch([
    c.env.DB.prepare(
      `DELETE FROM review_notes WHERE review_id IN (SELECT id FROM reviews WHERE application_id = ?)`,
    ).bind(appId),
    c.env.DB.prepare(
      `DELETE FROM review_events WHERE review_id IN (SELECT id FROM reviews WHERE application_id = ?)`,
    ).bind(appId),
    c.env.DB.prepare(`DELETE FROM reviews WHERE application_id = ?`).bind(appId),
    c.env.DB.prepare(
      `DELETE FROM review_task_attempts WHERE task_id IN (
         SELECT id FROM review_tasks
          WHERE store_app_id IN (SELECT id FROM store_apps WHERE application_id = ?))`,
    ).bind(appId),
    c.env.DB.prepare(
      `DELETE FROM review_tasks
        WHERE store_app_id IN (SELECT id FROM store_apps WHERE application_id = ?)`,
    ).bind(appId),
    c.env.DB.prepare(
      `DELETE FROM store_sync_configs
        WHERE store_app_id IN (SELECT id FROM store_apps WHERE application_id = ?)`,
    ).bind(appId),
    c.env.DB.prepare(`DELETE FROM store_apps WHERE application_id = ?`).bind(appId),
    c.env.DB.prepare(`DELETE FROM application_stores WHERE application_id = ?`).bind(appId),
    c.env.DB.prepare(`DELETE FROM applications WHERE id = ?`).bind(appId),
  ]);
}

/* ------------------------------------------------------ application stores */

export async function listApplicationStores(
  c: AppContext,
  applicationPublicId: string,
): Promise<PublicApplicationStore[]> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, applicationPublicId);
  const rows = await c.env.DB.prepare(
    `SELECT * FROM application_stores WHERE workspace_id = ? AND application_id = ? ORDER BY created_at ASC`,
  )
    .bind(workspace.id, application.id)
    .all<ApplicationStoreRow>();
  return rows.results.map(toPublicApplicationStore);
}

export async function addApplicationStore(
  c: AppContext,
  applicationPublicId: string,
  dto: CreateApplicationStoreInput,
): Promise<PublicApplicationStore> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, applicationPublicId);

  if (dto.storeType === 'mock') {
    throw DomainError.badRequest('STORE_TYPE_NOT_CONFIGURABLE', '演示商店不需要商店配置');
  }

  const existing = await c.env.DB.prepare(
    `SELECT id FROM application_stores WHERE application_id = ? AND store_type = ? LIMIT 1`,
  )
    .bind(application.id, dto.storeType)
    .first<{ id: number }>();
  if (existing) {
    throw DomainError.conflict('APPLICATION_STORE_EXISTS', '该应用已配置过这个商店');
  }

  const now = nowIso();
  const publicId = newPublicId();
  const externalAppId = dto.externalAppId?.trim() ?? '';
  const statements = [
    c.env.DB.prepare(
      `INSERT INTO application_stores
         (public_id, workspace_id, application_id, store_type, external_app_id, display_name,
          store_url, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      publicId,
      workspace.id,
      application.id,
      dto.storeType,
      externalAppId,
      trimOrNull(dto.displayName),
      trimOrNull(dto.storeUrl),
      dto.status ?? 'active',
      now,
      now,
    ),
  ];
  if (externalAppId) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE store_apps SET external_app_id = ?, updated_at = ?
          WHERE application_id = ? AND store_type = ?`,
      ).bind(externalAppId, now, application.id, dto.storeType),
    );
  }
  await c.env.DB.batch(statements);

  return toPublicApplicationStore(
    await findApplicationStore(c, workspace.id, publicId),
  );
}

export async function updateApplicationStore(
  c: AppContext,
  storePublicId: string,
  dto: UpdateApplicationStoreInput,
): Promise<PublicApplicationStore> {
  const workspace = c.get('workspace')!;
  const store = await findApplicationStore(c, workspace.id, storePublicId);
  const now = nowIso();

  const updates: string[] = [];
  const binds: unknown[] = [];
  if (dto.externalAppId !== undefined) {
    updates.push('external_app_id = ?');
    binds.push(dto.externalAppId.trim());
  }
  if (dto.displayName !== undefined) {
    updates.push('display_name = ?');
    binds.push(trimOrNull(dto.displayName));
  }
  if (dto.storeUrl !== undefined) {
    updates.push('store_url = ?');
    binds.push(trimOrNull(dto.storeUrl));
  }
  if (dto.status !== undefined) {
    updates.push('status = ?');
    binds.push(dto.status);
  }
  updates.push('updated_at = ?');
  binds.push(now);
  binds.push(store.id);

  const statements = [
    c.env.DB.prepare(`UPDATE application_stores SET ${updates.join(', ')} WHERE id = ?`).bind(...binds),
  ];
  if (dto.externalAppId !== undefined && dto.externalAppId.trim()) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE store_apps SET external_app_id = ?, updated_at = ?
          WHERE application_id = ? AND store_type = ?`,
      ).bind(dto.externalAppId.trim(), now, store.application_id, store.store_type),
    );
  }
  await c.env.DB.batch(statements);

  return toPublicApplicationStore(await findApplicationStore(c, workspace.id, storePublicId));
}

export async function removeApplicationStore(c: AppContext, storePublicId: string): Promise<void> {
  const workspace = c.get('workspace')!;
  const store = await findApplicationStore(c, workspace.id, storePublicId);
  const bound = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM store_apps
      WHERE application_id = ? AND store_type = ? AND status != 'disabled'`,
  )
    .bind(store.application_id, store.store_type)
    .first<{ count: number }>();
  const boundCount = Number(bound?.count ?? 0);
  if (boundCount > 0) {
    throw DomainError.conflict(
      'APPLICATION_STORE_IN_USE',
      `该商店还有 ${boundCount} 条同步策略在使用，先删除这些策略再移除商店配置`,
    );
  }
  await c.env.DB.prepare(`DELETE FROM application_stores WHERE id = ?`).bind(store.id).run();
}

/* --------------------------------------------------------------- store apps */

async function defaultExternalAppId(
  c: AppContext,
  application: ApplicationRow,
  storeType: string,
): Promise<string> {
  const store = await c.env.DB.prepare(
    `SELECT external_app_id FROM application_stores
      WHERE application_id = ? AND store_type = ? AND status = 'active' LIMIT 1`,
  )
    .bind(application.id, storeType)
    .first<{ external_app_id: string }>();
  if (store?.external_app_id) return store.external_app_id;
  if (storeType === 'mock') {
    return application.bundle_id ?? application.package_name ?? `demo-${application.public_id.slice(-6)}`;
  }
  if (storeType === 'google') return application.package_name ?? '';
  return '';
}

export async function listStoreAppsForApplication(
  c: AppContext,
  applicationPublicId: string,
  query: StoreAppQuery,
): Promise<Page<PublicStoreApp>> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, applicationPublicId);

  const conditions = ['workspace_id = ?', 'application_id = ?'];
  const binds: unknown[] = [workspace.id, application.id];
  if (query.storeType) {
    conditions.push('store_type = ?');
    binds.push(query.storeType);
  }
  if (query.status) {
    conditions.push('status = ?');
    binds.push(query.status);
  } else {
    conditions.push(`status != 'disabled'`);
  }
  const where = conditions.join(' AND ');

  const [rows, total] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM store_apps WHERE ${where} ORDER BY created_at ASC LIMIT ? OFFSET ?`,
    )
      .bind(...binds, query.pageSize, (query.page - 1) * query.pageSize)
      .all<StoreAppRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM store_apps WHERE ${where}`)
      .bind(...binds)
      .first<{ total: number }>(),
  ]);

  return {
    items: await decorateStoreApps(c, workspace.id, rows.results),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(total?.total ?? 0),
  };
}

export async function listAllStoreApps(
  c: AppContext,
  query: StoreAppListQuery,
): Promise<Page<PublicStoreApp>> {
  const workspace = c.get('workspace')!;
  const conditions = ['sa.workspace_id = ?', `app.status != 'archived'`];
  const binds: unknown[] = [workspace.id];

  if (query.status) {
    conditions.push('sa.status = ?');
    binds.push(query.status);
  } else {
    conditions.push(`sa.status != 'disabled'`);
  }
  if (query.storeType) {
    conditions.push('sa.store_type = ?');
    binds.push(query.storeType);
  }
  if (query.applicationId) {
    conditions.push('app.public_id = ?');
    binds.push(query.applicationId);
  }
  if (query.keyword?.trim()) {
    conditions.push('(sa.external_app_id LIKE ? OR sa.display_name LIKE ? OR app.name LIKE ?)');
    const like = `%${query.keyword.trim()}%`;
    binds.push(like, like, like);
  }
  const from = `FROM store_apps sa JOIN applications app ON app.id = sa.application_id WHERE ${conditions.join(' AND ')}`;

  const [rows, total] = await Promise.all([
    c.env.DB.prepare(`SELECT sa.* ${from} ORDER BY sa.created_at DESC LIMIT ? OFFSET ?`)
      .bind(...binds, query.pageSize, (query.page - 1) * query.pageSize)
      .all<StoreAppRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS total ${from}`)
      .bind(...binds)
      .first<{ total: number }>(),
  ]);

  return {
    items: await decorateStoreApps(c, workspace.id, rows.results),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(total?.total ?? 0),
  };
}

export async function triggerStoreAppSync(
  c: AppContext,
  publicId: string,
): Promise<{ taskId: string; queuedAt: string }> {
  const workspace = c.get('workspace')!;
  const storeApp = await findStoreApp(c, workspace.id, publicId);

  if (storeApp.status !== 'active') {
    throw DomainError.unprocessable('STORE_APP_NOT_ACTIVE', '该同步策略已停用，请先启用后再执行');
  }

  const activeTasks = await c.env.DB.prepare(
    `SELECT id, public_id, status, scheduled_at, next_retry_at FROM review_tasks
      WHERE store_app_id = ? AND status IN ('pending', 'running')
      ORDER BY scheduled_at ASC`,
  )
    .bind(storeApp.id)
    .all<ReviewTaskRow>();

  const nowMs = Date.now();
  const staleMs = 15 * 60 * 1000;
  const fresh = activeTasks.results.filter(
    (task) =>
      task.status === 'running' ||
      Boolean(task.next_retry_at) ||
      nowMs - Date.parse(task.scheduled_at) < staleMs,
  );

  if (fresh.length > 0) {
    const running = fresh.find((task) => task.status === 'running');
    if (running) {
      throw DomainError.conflict(
        'SYNC_ALREADY_RUNNING',
        '该策略已有采集任务正在执行中，请稍后再试',
      );
    }
    const oldest = fresh[0]!;
    const waitedMinutes = Math.max(0, Math.round((nowMs - Date.parse(oldest.scheduled_at)) / 60000));
    throw DomainError.conflict(
      'SYNC_ALREADY_RUNNING',
      `该策略已有采集任务在排队中（已等待 ${waitedMinutes} 分钟），请稍后再试`,
    );
  }

  const queuedAt = new Date();
  const queuedAtIso = queuedAt.toISOString();
  const taskPublicId = newPublicId();
  const statements = [];

  if (activeTasks.results.length > 0) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE review_tasks
            SET status = 'cancelled', error_code = 'STALE_QUEUED',
                error_message = '排队超时未被执行，已被手动执行替代',
                finished_at = ?, updated_at = ?
          WHERE id IN (${placeholders(activeTasks.results.length)})`,
      ).bind(queuedAtIso, queuedAtIso, ...activeTasks.results.map((task) => task.id)),
    );
  }

  statements.push(
    c.env.DB.prepare(
      `INSERT INTO review_tasks
         (public_id, workspace_id, store_app_id, task_type, status, priority, attempts,
          max_attempts, scheduled_at, created_at, updated_at)
       VALUES (?, ?, ?, 'sync_reviews', 'pending', 1, 0, 5, ?, ?, ?)`,
    ).bind(taskPublicId, workspace.id, storeApp.id, queuedAtIso, queuedAtIso, queuedAtIso),
  );

  const config = await c.env.DB.prepare(
    `SELECT * FROM store_sync_configs WHERE store_app_id = ? LIMIT 1`,
  )
    .bind(storeApp.id)
    .first<SyncConfigRow>();
  if (config) {
    const nextSyncAt = new Date(
      queuedAt.getTime() + Number(config.interval_minutes) * 60 * 1000,
    ).toISOString();
    statements.push(
      c.env.DB.prepare(
        `UPDATE store_sync_configs SET last_started_at = ?, next_sync_at = ?, updated_at = ?
          WHERE id = ?`,
      ).bind(queuedAtIso, nextSyncAt, queuedAtIso, config.id),
    );
  }

  await c.env.DB.batch(statements);
  return { taskId: taskPublicId, queuedAt: queuedAtIso };
}

export async function addStoreApp(
  c: AppContext,
  applicationPublicId: string,
  dto: CreateStoreAppInput,
): Promise<PublicStoreApp> {
  const workspace = c.get('workspace')!;
  const application = await findApplication(c, workspace.id, applicationPublicId);

  let connection: StoreConnectionBrief | null = null;
  if (dto.storeConnectionId) {
    connection = await c.env.DB.prepare(
      `SELECT id, public_id, name, status, store_type FROM store_connections
        WHERE workspace_id = ? AND public_id = ?`,
    )
      .bind(workspace.id, dto.storeConnectionId)
      .first<StoreConnectionBrief>();
    if (!connection) {
      throw DomainError.notFound('STORE_CONNECTION_NOT_FOUND', 'Store connection not found');
    }
    if (connection.store_type !== dto.storeType) {
      throw DomainError.badRequest(
        'STORE_TYPE_MISMATCH',
        `Connection is for ${connection.store_type}, not ${dto.storeType}`,
      );
    }
    if (connection.status !== 'active') {
      throw DomainError.unprocessable(
        'STORE_CONNECTION_NOT_ACTIVE',
        'Store connection must be active before binding an app',
      );
    }
  } else if (dto.storeType !== 'mock') {
    throw DomainError.badRequest(
      'STORE_CONNECTION_REQUIRED',
      'A store connection is required for this store type',
    );
  }

  const countryCode = (dto.countryCode ?? 'US').toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw DomainError.badRequest('INVALID_COUNTRY_CODE', 'countryCode must be a 2-letter code');
  }

  const externalAppId = (
    dto.externalAppId ?? (await defaultExternalAppId(c, application, dto.storeType))
  ).trim();
  if (!externalAppId) {
    throw DomainError.unprocessable(
      'STORE_APP_ID_REQUIRED',
      `${STORE_APP_ID_HINTS[dto.storeType as keyof typeof STORE_APP_ID_HINTS] ?? '商店应用 ID'} 需要先在应用详情的「商店配置」里填写`,
    );
  }

  const siblings = await c.env.DB.prepare(
    `SELECT * FROM store_apps WHERE application_id = ? AND store_type = ? ORDER BY id ASC`,
  )
    .bind(application.id, dto.storeType)
    .all<StoreAppRow>();
  const existing = siblings.results[0];
  if (siblings.results.some((row) => row.status !== 'disabled')) {
    throw DomainError.conflict(
      'STORE_APP_ALREADY_BOUND',
      `该应用在 ${STORE_LABELS[dto.storeType]} 已经有一条同步策略，请直接编辑已有的策略`,
    );
  }

  const enabled = dto.enabled !== false;
  const intervalMinutes = dto.intervalMinutes ?? 15;
  const now = nowIso();
  const publicId = existing?.public_id ?? newPublicId();
  const statements = [];

  if (existing) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE store_apps
            SET store_connection_id = ?, external_app_id = ?, country_code = ?, store_url = ?,
                display_name = ?, icon_url = ?, status = 'active', updated_at = ?
          WHERE id = ?`,
      ).bind(
        connection?.id ?? null,
        externalAppId,
        countryCode,
        trimOrNull(dto.storeUrl),
        trimOrNull(dto.displayName),
        trimOrNull(dto.iconUrl),
        now,
        existing.id,
      ),
    );
  } else {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO store_apps
           (public_id, workspace_id, application_id, store_connection_id, store_type,
            external_app_id, country_code, store_url, display_name, icon_url, status,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      ).bind(
        publicId,
        workspace.id,
        application.id,
        connection?.id ?? null,
        dto.storeType,
        externalAppId,
        countryCode,
        trimOrNull(dto.storeUrl),
        trimOrNull(dto.displayName),
        trimOrNull(dto.iconUrl),
        now,
        now,
      ),
    );
  }

  statements.push(
    c.env.DB.prepare(
      `INSERT INTO store_sync_configs
         (workspace_id, store_app_id, enabled, interval_minutes, next_sync_at, created_at, updated_at)
       VALUES (?, (SELECT id FROM store_apps WHERE public_id = ?), ?, ?, ?, ?, ?)
       ON CONFLICT(store_app_id) DO UPDATE SET
         enabled = excluded.enabled,
         interval_minutes = excluded.interval_minutes,
         next_sync_at = excluded.next_sync_at,
         updated_at = excluded.updated_at`,
    ).bind(
      workspace.id,
      publicId,
      enabled ? 1 : 0,
      intervalMinutes,
      enabled ? now : null,
      now,
      now,
    ),
  );
  await c.env.DB.batch(statements);

  const row = await c.env.DB.prepare(
    `SELECT * FROM store_apps WHERE public_id = ? AND workspace_id = ?`,
  )
    .bind(publicId, workspace.id)
    .first<StoreAppRow>();
  return (await decorateStoreApps(c, workspace.id, [row!]))[0]!;
}

export async function updateStoreApp(
  c: AppContext,
  publicId: string,
  dto: UpdateStoreAppInput,
): Promise<PublicStoreApp> {
  const workspace = c.get('workspace')!;
  const storeApp = await findStoreApp(c, workspace.id, publicId);
  const now = nowIso();

  const countryCode = dto.countryCode !== undefined ? dto.countryCode.toUpperCase() : storeApp.country_code;
  const nextStatus = dto.status ?? storeApp.status;
  const externalAppId =
    dto.externalAppId !== undefined ? dto.externalAppId.trim() : storeApp.external_app_id;

  if (dto.externalAppId !== undefined && externalAppId !== storeApp.external_app_id) {
    if (storeApp.store_connection_id) {
      const duplicate = await c.env.DB.prepare(
        `SELECT id FROM store_apps
          WHERE store_type = ? AND store_connection_id = ? AND external_app_id = ?
            AND country_code = ? AND id != ? LIMIT 1`,
      )
        .bind(
          storeApp.store_type,
          storeApp.store_connection_id,
          externalAppId,
          countryCode,
          storeApp.id,
        )
        .first<{ id: number }>();
      if (duplicate) {
        throw DomainError.conflict(
          'STORE_APP_DUPLICATED',
          '该商店应用已存在相同市场与国家/地区的绑定',
        );
      }
    }
  }

  const updates = [
    'external_app_id = ?',
    'country_code = ?',
    'store_url = ?',
    'display_name = ?',
    'icon_url = ?',
    'status = ?',
    'updated_at = ?',
  ];
  const binds: unknown[] = [
    externalAppId,
    countryCode,
    dto.storeUrl !== undefined ? trimOrNull(dto.storeUrl) : storeApp.store_url,
    dto.displayName !== undefined ? trimOrNull(dto.displayName) : storeApp.display_name,
    dto.iconUrl !== undefined ? trimOrNull(dto.iconUrl) : storeApp.icon_url,
    nextStatus,
    now,
  ];

  const config = await c.env.DB.prepare(
    `SELECT * FROM store_sync_configs WHERE store_app_id = ? LIMIT 1`,
  )
    .bind(storeApp.id)
    .first<SyncConfigRow>();

  let enabled = config ? config.enabled === 1 : nextStatus === 'active';
  if (dto.enabled !== undefined) enabled = dto.enabled;
  if (nextStatus !== 'active') enabled = false;
  const intervalMinutes = dto.intervalMinutes ?? (config ? Number(config.interval_minutes) : 15);
  let nextSyncAt = config?.next_sync_at ?? null;
  if (!enabled) nextSyncAt = null;
  else if (!nextSyncAt) nextSyncAt = now;

  binds.push(storeApp.id);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE store_apps SET ${updates.join(', ')} WHERE id = ?`).bind(...binds),
    c.env.DB.prepare(
      `INSERT INTO store_sync_configs
         (workspace_id, store_app_id, enabled, interval_minutes, next_sync_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(store_app_id) DO UPDATE SET
         enabled = excluded.enabled,
         interval_minutes = excluded.interval_minutes,
         next_sync_at = excluded.next_sync_at,
         updated_at = excluded.updated_at`,
    ).bind(workspace.id, storeApp.id, enabled ? 1 : 0, intervalMinutes, nextSyncAt, now, now),
  ]);

  const row = await c.env.DB.prepare(`SELECT * FROM store_apps WHERE id = ?`)
    .bind(storeApp.id)
    .first<StoreAppRow>();
  return (await decorateStoreApps(c, workspace.id, [row!]))[0]!;
}

export async function removeStoreApp(c: AppContext, publicId: string): Promise<void> {
  const workspace = c.get('workspace')!;
  const storeApp = await findStoreApp(c, workspace.id, publicId);
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE store_apps SET status = 'disabled', updated_at = ? WHERE id = ?`,
    ).bind(now, storeApp.id),
    c.env.DB.prepare(
      `UPDATE store_sync_configs SET enabled = 0, next_sync_at = NULL, updated_at = ?
        WHERE store_app_id = ?`,
    ).bind(now, storeApp.id),
  ]);
}
