import { requestData, requestList } from './client';
import type { StoreConnection, StoreType } from '@/types/api';

export type StoreConnectionListParams = { storeType?: StoreType; status?: string; page?: number; pageSize?: number };

export function fetchStoreConnections(params: StoreConnectionListParams, workspaceId: string) {
  return requestList<StoreConnection>('/store-connections', { workspaceId, ...params });
}

export function fetchStoreConnection(id: string, workspaceId: string) {
  return requestData<StoreConnection>(`/store-connections/${id}`, { workspaceId });
}

export function createStoreConnection(
  input: { storeType: StoreType; name?: string; credentials: Record<string, unknown> },
  workspaceId: string,
) {
  return requestData<StoreConnection>('/store-connections', { method: 'POST', body: input, workspaceId });
}

export function updateStoreConnection(
  id: string,
  input: { name?: string; credentials?: Record<string, unknown>; enabled?: boolean },
  workspaceId: string,
) {
  return requestData<StoreConnection>(`/store-connections/${id}`, { method: 'PATCH', body: input, workspaceId });
}

export function deleteStoreConnection(id: string, workspaceId: string) {
  return requestData<void>(`/store-connections/${id}`, { method: 'DELETE', workspaceId });
}

export function validateStoreConnection(id: string, workspaceId: string) {
  return requestData<{ valid: boolean; code?: string; message?: string; metadata?: Record<string, unknown> }>(
    `/store-connections/${id}/validate`,
    { method: 'POST', workspaceId },
  );
}

export const STORE_LABELS: Record<string, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: '华为应用市场',
  xiaomi: '小米应用商店',
  oppo: 'OPPO 软件商店',
  vivo: 'vivo 应用商店',
  mock: '演示商店',
};

export const SUPPORTED_STORES: StoreType[] = ['apple', 'google', 'huawei', 'mock'];

/**
 * 各市场需要的「商店应用 ID」字段。新增市场时在这里加一行，应用的「商店配置」表单会自动出现对应选项，
 * 数据存进 `application_stores`（一个应用 × 一个市场一行），不需要改数据库。
 */
/** 各市场的商店页链接示例，仅用于输入框占位文案（示例 ID 均为占位值，不要填真实应用） */
export const STORE_URL_PLACEHOLDERS: Record<string, string> = {
  apple: 'https://apps.apple.com/cn/app/id0000000000',
  google: 'https://play.google.com/store/apps/details?id=com.example.app',
  huawei: 'https://appgallery.huawei.com/app/C0000000000',
};

export type StoreIdField = {
  storeType: StoreType;
  /** 市场名，用作输入框标签 */
  label: string;
  hint: string;
  placeholder: string;
  /** 窄容器（弹窗）里的短标签与短说明，避免换行 */
  shortLabel?: string;
  shortHint?: string;
};

export const STORE_ID_FIELDS: StoreIdField[] = [
  {
    storeType: 'apple',
    label: 'App Store',
    hint: 'App Store 应用页链接里 /id 后面的数字',
    placeholder: '0000000000',
    shortLabel: 'App Store',
    shortHint: '链接 /id 后的数字',
  },
  {
    storeType: 'google',
    label: 'Google Play',
    hint: 'Play 链接 details?id= 后面的包名，与 Play Console 里一致',
    placeholder: 'com.example.app',
    shortLabel: 'Google Play',
    shortHint: '包名',
  },
  {
    storeType: 'huawei',
    label: '华为应用市场',
    hint: 'AppGallery Connect › 应用信息里的 APP ID',
    placeholder: '123456789',
    shortLabel: '华为',
    shortHint: 'AGC APP ID',
  },
];

export const STORE_ID_LABELS: Record<string, string> = STORE_ID_FIELDS.reduce<Record<string, string>>(
  (acc, field) => ({ ...acc, [field.storeType]: field.label }),
  {},
);

export function storeIdLabel(storeType: string): string {
  return STORE_ID_LABELS[storeType] ?? `${STORE_LABELS[storeType] ?? storeType} ID`;
}
