#!/usr/bin/env node
/**
 * 创建工作区用户（注册关闭后由管理员开通账号用）。
 *
 *   node scripts/seed-user.mjs <email> <password> [displayName] [workspaceName] [--remote]
 *
 * 与 API 的 `POST /auth/register` 写同样三行：users → workspaces → workspace_members(owner)，
 * 但 SELECT/INSERT 走 JSON 输出后二次执行较麻烦，这里改成一条多语句 SQL 直接下发。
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
const [email, password, displayName, workspaceName] = args;

if (!email || !password) {
  console.error('用法：node scripts/seed-user.mjs <email> <password> [displayName] [workspaceName] [--remote]');
  process.exit(1);
}

const normalizedEmail = email.toLowerCase();
const name = displayName || normalizedEmail.split('@')[0];
const workspace = workspaceName || `${name} 的空间`;
const now = new Date().toISOString();
const userPublicId = ulid();
const workspacePublicId = ulid();
const hash = hashPassword(password);
const esc = (value) => value.replace(/'/g, "''");

const sql = `
INSERT INTO users (public_id, email, password_hash, display_name, status, created_at, updated_at)
VALUES ('${userPublicId}', '${esc(normalizedEmail)}', '${hash}', '${esc(name)}', 'active', '${now}', '${now}')
ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, display_name = excluded.display_name, status = 'active', updated_at = excluded.updated_at;

INSERT INTO workspaces (public_id, name, owner_user_id, status, created_at, updated_at)
SELECT '${workspacePublicId}', '${esc(workspace)}', id, 'active', '${now}', '${now}'
  FROM users WHERE email = '${esc(normalizedEmail)}'
  AND NOT EXISTS (SELECT 1 FROM workspaces w JOIN users u ON u.id = w.owner_user_id WHERE u.email = '${esc(normalizedEmail)}');

INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at, created_at)
SELECT w.id, u.id, 'owner', 'active', '${now}', '${now}'
  FROM workspaces w JOIN users u ON u.id = w.owner_user_id
 WHERE u.email = '${esc(normalizedEmail)}'
   AND NOT EXISTS (
     SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id = u.id
   );
`;

const dir = path.dirname(fileURLToPath(import.meta.url));
const cwd = path.resolve(dir, '..');
const sqlFile = path.join(dir, `.seed-user-${Date.now()}.sql`);

const { writeFileSync, unlinkSync } = await import('node:fs');
writeFileSync(sqlFile, sql);
try {
  const cmd = ['wrangler', 'd1', 'execute', 'reviewmonitor', '--file', sqlFile, '--yes'];
  // wrangler 默认就是 --local，想写远端必须显式加 --remote。
  cmd.push(remote ? '--remote' : '--local');
  execFileSync('npx', cmd, { cwd, stdio: 'inherit' });
  console.log(`✓ 用户 ${normalizedEmail} 已写入${remote ? '远端' : '本地'} D1（public_id=${userPublicId}）`);
} finally {
  unlinkSync(sqlFile);
}
