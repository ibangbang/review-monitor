import type { Env } from '../config/env';
import { adapterRegistry } from '../adapters/registry';
import type { DecryptedCredential, StoreAppContext } from '../adapters/types';
import { all, run } from './db';
import { nowIso } from '../lib/time';
import { workerLog } from './logger';
import type { StoreAppRow } from './types';

export function toStoreAppContext(row: StoreAppRow): StoreAppContext {
  return {
    storeAppId: row.id,
    applicationId: row.application_id,
    workspaceId: row.workspace_id,
    storeType: row.store_type,
    externalAppId: row.external_app_id,
    countryCode: row.country_code,
    displayName: row.display_name,
  };
}

/**
 * Official scores need a country hint (iTunes lookup / Play page). Sync
 * policies no longer collect a country, so infer it from the reviews already
 * stored, then fall back to the store app's configured country, then `US`.
 */
export async function dominantReviewCountry(
  db: D1Database,
  storeAppId: number,
): Promise<string | null> {
  const row = await all<{ country_code: string; total: number }>(
    db,
    `SELECT country_code, COUNT(*) AS total
       FROM reviews
      WHERE store_app_id = ? AND country_code IS NOT NULL AND country_code != ''
      GROUP BY country_code
      ORDER BY total DESC, country_code ASC
      LIMIT 1`,
    [storeAppId],
  );
  return row[0]?.country_code ?? null;
}

/**
 * Writes `store_apps.official_rating*`. Never replaces it with the local
 * sample average: the official aggregate counts ratings without text too.
 * Failures are logged and swallowed — a missing official score must not fail
 * the sync task.
 */
export async function refreshAppMeta(
  env: Env,
  storeApp: StoreAppRow,
  credential: DecryptedCredential,
): Promise<void> {
  try {
    const adapter = adapterRegistry.get(storeApp.store_type);
    if (!adapter.fetchAppMeta) return;
    const countryCode =
      (await dominantReviewCountry(env.DB, storeApp.id)) ?? storeApp.country_code ?? 'US';
    const meta = await adapter.fetchAppMeta({
      storeApp: toStoreAppContext(storeApp),
      credential,
      countryCode,
    });
    if (!meta || (meta.rating === null && meta.ratingCount === null)) return;
    const now = nowIso();
    await run(
      env.DB,
      `UPDATE store_apps
          SET official_rating = ?, official_rating_count = ?, official_rating_updated_at = ?, updated_at = ?
        WHERE id = ?`,
      [
        meta.rating,
        meta.ratingCount,
        now,
        now,
        storeApp.id,
      ],
    );
    workerLog.info('official rating refreshed', {
      storeAppId: storeApp.id,
      source: meta.source,
      rating: meta.rating,
      ratingCount: meta.ratingCount,
    });
  } catch (error) {
    workerLog.warn('official rating refresh failed', {
      storeAppId: storeApp.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
