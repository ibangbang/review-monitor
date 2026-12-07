/** Thin raw-D1 helpers. The worker uses explicit SQL so `"cursor"` and the
 * conditional-UPDATE claim paths stay visible and auditable. */
export type SqlParam = string | number | null;

export async function all<T>(db: D1Database, sql: string, params: SqlParam[] = []): Promise<T[]> {
  const result = await db.prepare(sql).bind(...params).all<T>();
  return (result.results ?? []) as T[];
}

export async function one<T>(db: D1Database, sql: string, params: SqlParam[] = []): Promise<T | null> {
  const rows = await all<T>(db, sql, params);
  return rows[0] ?? null;
}

export async function run(db: D1Database, sql: string, params: SqlParam[] = []): Promise<number> {
  const result = await db.prepare(sql).bind(...params).run();
  return result.meta.changes ?? 0;
}

export function jsonOrNull(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
