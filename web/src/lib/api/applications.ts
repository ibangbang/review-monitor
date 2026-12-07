import { requestData, requestList } from './client';
import type { ApplicationStore, PublicApplication, PublicStoreApp, StoreType } from '@/types/api';

export type ApplicationListParams = { keyword?: string; status?: string; page?: number; pageSize?: number };

export function fetchApplications(params: ApplicationListParams, workspaceId: string) {
  return requestList<PublicApplication>('/applications', { workspaceId, ...params });
}

export function fetchApplication(id: string, workspaceId: string) {
  return requestData<PublicApplication>(`/applications/${id}`, { workspaceId });
}

export type ApplicationInput = {
  name: string;
  iconUrl?: string | null;
  bundleId?: string | null;
  packageName?: string | null;
  description?: string | null;
};

export function createApplication(input: ApplicationInput, workspaceId: string) {
  return requestData<PublicApplication>('/applications', { method: 'POST', body: input, workspaceId });
}

export function updateApplication(id: string, input: Partial<ApplicationInput> & { status?: string }, workspaceId: string) {
  return requestData<PublicApplication>(`/applications/${id}`, { method: 'PATCH', body: input, workspaceId });
}

export function archiveApplication(id: string, workspaceId: string) {
  return requestData<void>(`/applications/${id}`, { method: 'DELETE', workspaceId });
}

/** 彻底删除应用：级联删除其全部评论、同步策略与采集任务记录，不可恢复。 */
export function purgeApplication(id: string, workspaceId: string) {
  return requestData<void>(`/applications/${id}/permanent`, { method: 'DELETE', workspaceId });
}

export type ApplicationStoreInput = {
  storeType: StoreType;
  externalAppId?: string;
  displayName?: string | null;
  storeUrl?: string | null;
  status?: 'active' | 'disabled';
};

export function fetchApplicationStores(applicationId: string, workspaceId: string) {
  return requestData<ApplicationStore[]>(`/applications/${applicationId}/stores`, { workspaceId });
}

export function createApplicationStore(
  applicationId: string,
  input: ApplicationStoreInput,
  workspaceId: string,
) {
  return requestData<ApplicationStore>(`/applications/${applicationId}/stores`, {
    method: 'POST',
    body: input,
    workspaceId,
  });
}

export function updateApplicationStore(
  storeId: string,
  input: Omit<Partial<ApplicationStoreInput>, 'storeType'>,
  workspaceId: string,
) {
  return requestData<ApplicationStore>(`/application-stores/${storeId}`, {
    method: 'PATCH',
    body: input,
    workspaceId,
  });
}

export function deleteApplicationStore(storeId: string, workspaceId: string) {
  return requestData<void>(`/application-stores/${storeId}`, { method: 'DELETE', workspaceId });
}

export function fetchStoreApps(applicationId: string, workspaceId: string) {
  return requestData<PublicStoreApp[]>(`/applications/${applicationId}/store-apps`, { workspaceId });
}

export type StoreAppListParams = {
  keyword?: string;
  storeType?: StoreType;
  status?: string;
  applicationId?: string;
  page?: number;
  pageSize?: number;
};

/** 工作区级同步策略列表（跨应用）。 */
export function fetchAllStoreApps(params: StoreAppListParams, workspaceId: string) {
  return requestList<PublicStoreApp>('/store-apps', { workspaceId, ...params });
}

/** 手动执行一次采集。 */
export function triggerStoreAppSync(id: string, workspaceId: string) {
  return requestData<{ taskId: string; queuedAt: string }>(`/store-apps/${id}/sync`, {
    method: 'POST',
    workspaceId,
  });
}

export type StoreAppInput = {
  storeType: StoreType;
  /** 省略时由服务端按应用的 Bundle ID / 包名推导 */
  externalAppId?: string;
  /** 官方评分展示地区；留空由服务端按评论国家分布自动处理 */
  countryCode?: string;
  storeConnectionId?: string | null;
  storeUrl?: string | null;
  displayName?: string | null;
  iconUrl?: string | null;
  enabled?: boolean;
  intervalMinutes?: number;
  status?: 'active' | 'paused' | 'disabled';
};

export function createStoreApp(applicationId: string, input: StoreAppInput, workspaceId: string) {
  return requestData<PublicStoreApp>(`/applications/${applicationId}/store-apps`, {
    method: 'POST',
    body: input,
    workspaceId,
  });
}

export function updateStoreApp(id: string, input: Partial<StoreAppInput>, workspaceId: string) {
  return requestData<PublicStoreApp>(`/store-apps/${id}`, { method: 'PATCH', body: input, workspaceId });
}

export function deleteStoreApp(id: string, workspaceId: string) {
  return requestData<void>(`/store-apps/${id}`, { method: 'DELETE', workspaceId });
}
