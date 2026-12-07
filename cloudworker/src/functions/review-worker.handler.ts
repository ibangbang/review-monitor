import type { Context, ReviewWorkerEvent } from './types';
import { parseEvent } from './types';
import { loadConfig } from '../config/env';
import { logger } from '../utils/logger';
import { resolveInternalEvent } from './trigger-auth';

/** 评价同步工作函数：事件体只允许携带 taskId */
export async function handler(event: unknown, context: Context) {
  let payload: ReviewWorkerEvent;
  try {
    const config = loadConfig();
    payload = parseEvent<ReviewWorkerEvent>(resolveInternalEvent(event, config.worker.internalTriggerSecret));
  } catch (error) {
    logger.warn('内部触发校验失败', { message: (error as Error).message });
    return { ok: false, code: 'INTERNAL_SIGNATURE_INVALID' };
  }
  const taskId = payload.taskId;
  if (!taskId) {
    logger.warn('缺少 taskId，忽略事件');
    return { ok: false, code: 'TASK_ID_REQUIRED' };
  }
  const requestId = payload.requestId ?? context?.requestId ?? 'review-worker';
  const { reviewSyncService } = await import('../services/review-sync.service');
  const result = await reviewSyncService.runTask(String(taskId), requestId);
  return { ok: result.status !== 'failed', requestId, ...result };
}
