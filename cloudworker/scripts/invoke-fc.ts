/**
 * 本地手动模拟云函数（火山引擎 FC）调用。
 *
 * 直接 import 三个云函数入口的 handler，用假的 event / context 触发一次执行，
 * 行为和线上触发器、异步调用完全一致（唯一的区别是执行完就退出，不常驻）。
 *
 * 用法：
 *   ts-node scripts/invoke-fc.ts scheduler
 *   ts-node scripts/invoke-fc.ts review-worker <taskPublicId>
 *   ts-node scripts/invoke-fc.ts notification-worker <outboxPublicId>
 *   ts-node scripts/invoke-fc.ts review-worker '{"taskId":"01M..."}'   # 直接传事件 JSON
 */
import { closePool, query, type RowDataPacket } from '../src/db/mysql';
import type { Context } from '../src/functions/types';
import { handler as schedulerHandler } from '../src/functions/scheduler.handler';
import { handler as reviewWorkerHandler } from '../src/functions/review-worker.handler';
import { handler as notificationWorkerHandler } from '../src/functions/notification-worker.handler';

type FunctionName = 'scheduler' | 'review-worker' | 'notification-worker';

const USAGE = `用法: ts-node scripts/invoke-fc.ts <function> [参数]
  scheduler                       模拟定时触发器执行一次调度
  review-worker <taskId|JSON>     模拟异步调用执行一个同步任务
  notification-worker <outboxId|JSON> 模拟异步调用执行一条通知投递`;

function buildEvent(name: FunctionName, arg: string | undefined): unknown {
  if (name === 'scheduler') return {};
  const value = arg?.trim();
  if (!value) throw new Error(`${name} 需要 taskId / outboxId 或事件 JSON`);
  if (value.startsWith('{')) return JSON.parse(value) as unknown;
  return name === 'review-worker' ? { taskId: value } : { outboxId: value };
}

/** 云函数事件里传的是内部自增 id；本地手动执行时允许直接给界面上的 public_id。 */
async function resolveInternalId(
  table: 'review_tasks' | 'notification_outbox',
  rawId: unknown,
): Promise<string> {
  const value = String(rawId ?? '').trim();
  if (!value) throw new Error('缺少 id');
  if (/^\d+$/.test(value)) return value;
  const rows = await query<RowDataPacket & { id: string }>(`SELECT id FROM ${table} WHERE public_id = ? LIMIT 1`, [value]);
  const found = rows[0]?.id;
  if (!found) throw new Error(`${table} 中找不到 public_id = ${value} 的记录`);
  return String(found);
}

async function normalizeEvent(name: FunctionName, event: unknown): Promise<unknown> {
  if (name === 'scheduler') return event;
  const payload = event as Record<string, unknown>;
  if (name === 'review-worker') {
    return { ...payload, taskId: await resolveInternalId('review_tasks', payload.taskId) };
  }
  return { ...payload, outboxId: await resolveInternalId('notification_outbox', payload.outboxId) };
}

async function main(): Promise<void> {
  const [name, arg] = process.argv.slice(2) as [FunctionName | undefined, string | undefined];
  if (!name || !['scheduler', 'review-worker', 'notification-worker'].includes(name)) {
    console.log(USAGE);
    process.exit(1);
  }

  const event = await normalizeEvent(name, buildEvent(name, arg));
  const context: Context = {
    requestId: `local-${name}-${Date.now()}`,
    function: { name: `reviewmonitor-${name}`, version: 'local' },
  };
  const handler =
    name === 'scheduler'
      ? schedulerHandler
      : name === 'review-worker'
        ? reviewWorkerHandler
        : notificationWorkerHandler;

  const startedAt = Date.now();
  const result = await handler(event, context);
  console.log(JSON.stringify({ function: name, durationMs: Date.now() - startedAt, result }, null, 2));
  if ((result as { ok?: boolean } | null)?.ok === false) process.exitCode = 1;
}

void main()
  .catch((error: unknown) => {
    console.error(JSON.stringify({ ok: false, message: (error as Error).message }, null, 2));
    process.exitCode = 1;
  })
  .finally(() => {
    void closePool();
  });
