import { drizzle } from 'drizzle-orm/d1';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import * as schema from './schema';

/**
 * D1 is SQLite, so the generic base type is enough — naming it this way also
 * avoids the self-referential alias TypeScript 7 reports for DrizzleD1Database.
 */
export type Db = BaseSQLiteDatabase<'async', unknown, typeof schema>;

export function createDb(d1: D1Database): Db {
  return drizzle(d1, { schema }) as unknown as Db;
}

export { schema };
