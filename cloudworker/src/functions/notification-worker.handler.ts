import type { Context, NotificationWorkerEvent } from './types';
import { parseEvent } from './types';
import { loadConfig } from '../config/env';
import { logger } from '../utils/logger';
import { resolveInternalEvent } from './trigger-auth';

/** 通知发送工作函数：事件体只允许携带 outboxId */
export async function handler(event: unknown, context: Context) {
  let payload: NotificationWorkerEvent;
  try {
    const config = loadConfig();
    payload = parseEvent<NotificationWorkerEvent>(resolveInternalEvent(event, config.worker.internalTriggerSecret));
  } catch (error) {
    logger.warn('内部触发校验失败', { message: (error as Error).message });
    return { ok: false, code: 'INTERNAL_SIGNATURE_INVALID' };
  }
  const outboxId = payload.outboxId;
  if (!outboxId) {
    logger.warn('缺少 outboxId，忽略事件');
    return { ok: false, code: 'OUTBOX_ID_REQUIRED' };
  }
  const requestId = payload.requestId ?? context?.requestId ?? 'notification-worker';
  const { notificationService } = await import('../services/notification.service');
  const result = await notificationService.run(String(outboxId), requestId);
  return { ok: result.status !== 'failed', requestId, ...result };
}
