import type { AppContext } from '../../lib/http';
import { DomainError } from '../../lib/errors';
import type { Page } from '../../lib/http';
import { CredentialCrypto } from '../../lib/crypto';
import { newPublicId } from '../../lib/ids';
import { nowIso } from '../../lib/time';
import { getStoreAdapter } from './store-adapters';
import { CONNECTION_STORE_LABELS } from './stores.constants';
import type {
  CreateStoreConnectionInput,
  StoreConnectionQuery,
  UpdateStoreConnectionInput,
} from './stores.schema';

export interface StoreConnectionRow {
  id: number;
  public_id: string;
  workspace_id: number;
  store_type: string;
  name: string;
  credential_ciphertext: string | null;
  credential_key_version: number;
  credential_fingerprint: string | null;
  status: string;
  last_validated_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicStoreConnection {
  id: string;
  storeType: string;
  name: string;
  status: string;
  credentialFingerprint: string | null;
  credentialConfigured: boolean;
  lastValidatedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  boundAppCount: number;
  storeAppCount: number;
  createdAt: string;
  updatedAt: string;
}

function toPublic(connection: StoreConnectionRow, boundAppCount: number): PublicStoreConnection {
  return {
    id: connection.public_id,
    storeType: connection.store_type,
    name: connection.name,
    status: connection.status,
    credentialFingerprint: connection.credential_fingerprint
      ? connection.credential_fingerprint.slice(0, 12)
      : null,
    credentialConfigured: Boolean(connection.credential_ciphertext),
    lastValidatedAt: connection.last_validated_at,
    lastErrorCode: connection.last_error_code,
    lastErrorMessage: connection.last_error_message,
    boundAppCount,
    storeAppCount: boundAppCount,
    createdAt: connection.created_at,
    updatedAt: connection.updated_at,
  };
}

function requireAdapter(storeType: string) {
  const adapter = getStoreAdapter(storeType);
  if (!adapter) {
    throw DomainError.badRequest(
      'STORE_NOT_SUPPORTED',
      `${storeType} does not have an official adapter yet. Supported: apple, google, huawei, mock.`,
    );
  }
  return adapter;
}

function cryptoFor(c: AppContext): Promise<CredentialCrypto> {
  const version = Number(c.env.CREDENTIAL_KEY_VERSION ?? 1);
  return CredentialCrypto.create(c.env.CREDENTIAL_ENCRYPTION_KEY, Number.isFinite(version) ? version : 1);
}

async function findConnection(
  c: AppContext,
  workspaceId: number,
  publicId: string,
): Promise<StoreConnectionRow> {
  const row = await c.env.DB.prepare(
    `SELECT * FROM store_connections WHERE workspace_id = ? AND public_id = ?`,
  )
    .bind(workspaceId, publicId)
    .first<StoreConnectionRow>();
  if (!row) throw DomainError.notFound('STORE_CONNECTION_NOT_FOUND', 'Store connection not found');
  return row;
}

async function boundAppCounts(c: AppContext, workspaceId: number): Promise<Map<number, number>> {
  const result = await c.env.DB.prepare(
    `SELECT store_connection_id AS connectionId, COUNT(*) AS count
       FROM store_apps
      WHERE workspace_id = ? AND store_connection_id IS NOT NULL AND status != 'disabled'
      GROUP BY store_connection_id`,
  )
    .bind(workspaceId)
    .all<{ connectionId: number; count: number }>();
  return new Map(result.results.map((row) => [row.connectionId, Number(row.count)]));
}

async function countFor(c: AppContext, workspaceId: number, connectionId: number): Promise<number> {
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM store_apps
      WHERE workspace_id = ? AND store_connection_id = ? AND status != 'disabled'`,
  )
    .bind(workspaceId, connectionId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function listStoreConnections(
  c: AppContext,
  query: StoreConnectionQuery,
): Promise<Page<PublicStoreConnection>> {
  const workspace = c.get('workspace')!;
  const conditions = ['workspace_id = ?'];
  const binds: unknown[] = [workspace.id];
  if (query.storeType) {
    conditions.push('store_type = ?');
    binds.push(query.storeType);
  }
  if (query.status) {
    conditions.push('status = ?');
    binds.push(query.status);
  }
  const where = conditions.join(' AND ');

  const [rows, total, counts] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM store_connections WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
      .bind(...binds, query.pageSize, (query.page - 1) * query.pageSize)
      .all<StoreConnectionRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM store_connections WHERE ${where}`)
      .bind(...binds)
      .first<{ total: number }>(),
    boundAppCounts(c, workspace.id),
  ]);

  return {
    items: rows.results.map((row) => toPublic(row, counts.get(row.id) ?? 0)),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(total?.total ?? 0),
  };
}

export async function getStoreConnection(
  c: AppContext,
  publicId: string,
): Promise<PublicStoreConnection> {
  const workspace = c.get('workspace')!;
  const row = await findConnection(c, workspace.id, publicId);
  return toPublic(row, await countFor(c, workspace.id, row.id));
}

export async function createStoreConnection(
  c: AppContext,
  dto: CreateStoreConnectionInput,
): Promise<PublicStoreConnection> {
  const workspace = c.get('workspace')!;
  const adapter = requireAdapter(dto.storeType);
  const missing = adapter.requiredFields(dto.credentials);
  if (missing.length > 0) {
    throw DomainError.badRequest(
      'CREDENTIAL_FIELDS_MISSING',
      `Missing required credential fields: ${missing.join(', ')}`,
    );
  }

  const crypto = await cryptoFor(c);
  const now = nowIso();
  const publicId = newPublicId();
  await c.env.DB.prepare(
    `INSERT INTO store_connections
       (public_id, workspace_id, store_type, name, credential_ciphertext, credential_key_version,
        credential_fingerprint, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
  )
    .bind(
      publicId,
      workspace.id,
      dto.storeType,
      dto.name?.trim() || CONNECTION_STORE_LABELS[dto.storeType],
      await crypto.encrypt(JSON.stringify(dto.credentials)),
      crypto.keyVersion,
      await crypto.fingerprint(dto.credentials),
      now,
      now,
    )
    .run();

  const row = await findConnection(c, workspace.id, publicId);
  return toPublic(row, 0);
}

export async function updateStoreConnection(
  c: AppContext,
  publicId: string,
  dto: UpdateStoreConnectionInput,
): Promise<PublicStoreConnection> {
  const workspace = c.get('workspace')!;
  const connection = await findConnection(c, workspace.id, publicId);
  requireAdapter(connection.store_type);

  const updates: string[] = [];
  const binds: unknown[] = [];
  const now = nowIso();

  if (dto.name !== undefined) {
    updates.push('name = ?');
    binds.push(dto.name.trim());
  }
  if (dto.enabled !== undefined) {
    updates.push('status = ?');
    binds.push(dto.enabled ? 'active' : 'disabled');
    if (dto.enabled) {
      updates.push('last_error_code = NULL', 'last_error_message = NULL');
    }
  }
  if (dto.credentials !== undefined) {
    const adapter = requireAdapter(connection.store_type);
    let current: Record<string, unknown> = {};
    if (connection.credential_ciphertext) {
      const crypto = await cryptoFor(c);
      current = JSON.parse(await crypto.decrypt(connection.credential_ciphertext)) as Record<string, unknown>;
    }
    const merged: Record<string, unknown> = { ...current, ...dto.credentials };
    const missing = adapter.requiredFields(merged);
    if (missing.length > 0) {
      throw DomainError.badRequest(
        'CREDENTIAL_FIELDS_MISSING',
        `Missing required credential fields: ${missing.join(', ')}`,
      );
    }
    const crypto = await cryptoFor(c);
    updates.push(
      'credential_ciphertext = ?',
      'credential_key_version = ?',
      'credential_fingerprint = ?',
      'status = ?',
      'last_error_code = NULL',
      'last_error_message = NULL',
    );
    binds.push(
      await crypto.encrypt(JSON.stringify(merged)),
      crypto.keyVersion,
      await crypto.fingerprint(merged),
      dto.enabled === false ? 'disabled' : 'active',
    );
  }

  updates.push('updated_at = ?');
  binds.push(now);
  binds.push(connection.id);
  await c.env.DB.prepare(`UPDATE store_connections SET ${updates.join(', ')} WHERE id = ?`)
    .bind(...binds)
    .run();

  const row = await findConnection(c, workspace.id, publicId);
  return toPublic(row, await countFor(c, workspace.id, row.id));
}

export async function removeStoreConnection(c: AppContext, publicId: string): Promise<void> {
  const workspace = c.get('workspace')!;
  const connection = await findConnection(c, workspace.id, publicId);
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE store_sync_configs
          SET enabled = 0, next_sync_at = NULL, updated_at = ?
        WHERE store_app_id IN (SELECT id FROM store_apps WHERE store_connection_id = ?)`,
    ).bind(now, connection.id),
    c.env.DB.prepare(
      `UPDATE store_apps SET store_connection_id = NULL, status = 'paused', updated_at = ?
        WHERE store_connection_id = ?`,
    ).bind(now, connection.id),
    c.env.DB.prepare(`DELETE FROM store_connections WHERE id = ?`).bind(connection.id),
  ]);
}

export async function validateStoreConnection(
  c: AppContext,
  publicId: string,
): Promise<Record<string, unknown>> {
  const workspace = c.get('workspace')!;
  const connection = await findConnection(c, workspace.id, publicId);
  const adapter = requireAdapter(connection.store_type);

  let credentials: Record<string, unknown> = {};
  if (connection.credential_ciphertext) {
    const crypto = await cryptoFor(c);
    credentials = JSON.parse(await crypto.decrypt(connection.credential_ciphertext)) as Record<
      string,
      unknown
    >;
  }

  let result;
  try {
    result = await adapter.validateConnection(credentials);
  } catch (error) {
    result = {
      valid: false,
      code: 'STORE_VALIDATION_FAILED',
      message: error instanceof Error ? error.message.slice(0, 300) : 'Store validation failed',
    };
  }

  const now = nowIso();
  if (result.valid) {
    await c.env.DB.prepare(
      `UPDATE store_connections
          SET status = 'active', last_validated_at = ?, last_error_code = NULL,
              last_error_message = NULL, updated_at = ?
        WHERE id = ?`,
    )
      .bind(now, now, connection.id)
      .run();
  } else if (connection.status !== 'disabled') {
    await c.env.DB.prepare(
      `UPDATE store_connections
          SET status = 'invalid', last_validated_at = ?, last_error_code = ?,
              last_error_message = ?, updated_at = ?
        WHERE id = ?`,
    )
      .bind(
        now,
        result.code ?? 'STORE_VALIDATION_FAILED',
        (result.message ?? 'Store authorization is not valid').slice(0, 500),
        now,
        connection.id,
      )
      .run();
  } else {
    await c.env.DB.prepare(`UPDATE store_connections SET last_validated_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, connection.id)
      .run();
  }

  const row = await findConnection(c, workspace.id, publicId);
  return {
    valid: result.valid,
    ...(result.code ? { code: result.code } : {}),
    ...(result.message ? { message: result.message } : {}),
    ...(result.metadata ? { metadata: result.metadata } : {}),
    connection: toPublic(row, await countFor(c, workspace.id, row.id)),
  };
}
