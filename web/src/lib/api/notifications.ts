import { requestData, requestList } from './client';
import type { ChannelType, NotificationChannel, NotificationHistoryItem, NotificationRule } from '@/types/api';

export function fetchChannels(workspaceId: string) {
  return requestData<NotificationChannel[]>('/notification-channels', { workspaceId });
}

export function createChannel(
  input: { channelType: ChannelType; name: string; config: Record<string, unknown> },
  workspaceId: string,
) {
  return requestData<NotificationChannel>('/notification-channels', { method: 'POST', body: input, workspaceId });
}

export function updateChannel(id: string, input: { name?: string; config?: Record<string, unknown>; enabled?: boolean }, workspaceId: string) {
  return requestData<NotificationChannel>(`/notification-channels/${id}`, { method: 'PATCH', body: input, workspaceId });
}

export function deleteChannel(id: string, workspaceId: string) {
  return requestData<void>(`/notification-channels/${id}`, { method: 'DELETE', workspaceId });
}

export type ChannelTestResult = {
  success: boolean;
  statusCode: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  testedAt: string | null;
};

export function testChannel(id: string, workspaceId: string) {
  return requestData<ChannelTestResult>(`/notification-channels/${id}/test`, {
    method: 'POST',
    workspaceId,
  });
}

export function fetchRules(workspaceId: string) {
  return requestData<NotificationRule[]>('/notification-rules', { workspaceId });
}

export type RuleInput = {
  name: string;
  eventType: string;
  minRating?: number | null;
  maxRating?: number | null;
  applicationIds?: string[] | null;
  channelIds?: string[] | null;
  /** review.spike 的检测窗口 / review.digest 的统计窗口（分钟）。 */
  windowMinutes?: number | null;
  /** review.spike 触发所需的低星评论条数。 */
  thresholdCount?: number | null;
  enabled?: boolean;
};

export function createRule(input: RuleInput, workspaceId: string) {
  return requestData<NotificationRule>('/notification-rules', { method: 'POST', body: input, workspaceId });
}

export function updateRule(id: string, input: Partial<RuleInput>, workspaceId: string) {
  return requestData<NotificationRule>(`/notification-rules/${id}`, { method: 'PATCH', body: input, workspaceId });
}

export function deleteRule(id: string, workspaceId: string) {
  return requestData<void>(`/notification-rules/${id}`, { method: 'DELETE', workspaceId });
}

/** 清空发送记录（只删除已结束的 sent/failed/cancelled，保留排队中与执行中的）。 */
export function clearNotificationHistory(workspaceId: string) {
  return requestData<{ deleted: number }>('/notification-history', { method: 'DELETE', workspaceId });
}

export function fetchNotificationHistory(params: { status?: string; eventType?: string; page?: number; pageSize?: number }, workspaceId: string) {
  return requestList<NotificationHistoryItem>('/notification-history', { workspaceId, ...params });
}
