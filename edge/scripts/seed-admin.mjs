#!/usr/bin/env node
/**
 * 创建/重置管理端账号（dash 用）。
 *
 *   node scripts/seed-admin.mjs <email> <password> [displayName] [--remote]
 *
 * 密码用与 `src/lib/crypto.ts` 相同的 PBKDF2-SHA256（210k 迭代）格式写入，
 * 因此不需要经过 API；默认写本地 D1（.wrangler/state），加 --remote 写远端。
 */
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ulid } from 'ulid';

const SCHEME = 'pbkdf2-sha256';
// 与 src/lib/crypto.ts 的 PASSWORD_ITERATIONS 保持一致（Workers 上限 100000）。
const ITERATIONS = 100_000;
const KEY_BYTES = 32;

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, ITERATIONS, KEY_BYTES, 'sha256');
  const b64 = (buf) => buf.toString('base64url');
  return [SCHEME, String(ITERATIONS), b64(salt), b64(hash)].join('$');
}

const args = process.argv.slice(2).filter((a) => a !== '--remote');
const remote = process.argv.includes('--remote');
const [email, password, displayName = 'Admin'] = args;

if (!email || !password) {
  console.error('用法: node scripts/seed-admin.mjs <email> <password> [displayName] [--remote]');
  process.exit(1);
}
if (password.length < 12) {
  console.error('密码至少 12 位（与 DTO 校验一致）');
  process.exit(1);
}

const now = new Date().toISOString();
const publicId = ulid();
const hash = hashPassword(password);
const sql = `INSERT INTO admin_users (public_id, email, password_hash, display_name, status, created_at, updated_at)
VALUES ('${publicId}', '${email.toLowerCase()}', '${hash}', '${displayName.replace(/'/g, "''")}', 'active', '${now}', '${now}')
ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, status = 'active', updated_at = excluded.updated_at;`;

const dir = path.dirname(fileURLToPath(import.meta.url));
const cwd = path.resolve(dir, '..');
const sqlFile = path.join(dir, `.seed-admin-${Date.now()}.sql`);

const { writeFileSync, unlinkSync } = await import('node:fs');
writeFileSync(sqlFile, sql);
try {
  const cmd = ['wrangler', 'd1', 'execute', 'reviewmonitor', '--file', sqlFile, '--yes'];
  // wrangler 默认就是 --local，想写远端必须显式加 --remote。
  cmd.push(remote ? '--remote' : '--local');
  execFileSync('npx', cmd, { cwd, stdio: 'inherit' });
  console.log(`✓ 管理员 ${email} 已写入${remote ? '远端' : '本地'} D1（public_id=${publicId}）`);
} finally {
  unlinkSync(sqlFile);
}
