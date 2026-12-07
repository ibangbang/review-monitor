import { request, requestData } from './client';
import type { MeResponse, PublicUser, WorkspaceSummary } from '@/types/api';

export type RegisterInput = {
  email: string;
  password: string;
  displayName: string;
  workspaceName?: string;
};

export type LoginInput = { email: string; password: string };

export type AuthCapabilities = {
  registrationEnabled: boolean;
  passwordResetEnabled: boolean;
};

export async function fetchAuthCapabilities() {
  return requestData<AuthCapabilities>('/auth/capabilities');
}

export async function register(input: RegisterInput) {
  return requestData<{ user: PublicUser; workspacePublicId: string; accessExpiresAt: string }>('/auth/register', {
    method: 'POST',
    body: input,
  });
}

export async function login(input: LoginInput) {
  return requestData<{ user: PublicUser; accessExpiresAt: string }>('/auth/login', {
    method: 'POST',
    body: input,
  });
}

export async function logout() {
  await request('/auth/logout', { method: 'POST' });
}

export async function fetchMe() {
  return requestData<MeResponse>('/auth/me');
}

export async function updateProfile(input: { displayName: string }) {
  return requestData<PublicUser>('/users/me', { method: 'PATCH', body: input });
}

export async function fetchWorkspaces() {
  return requestData<WorkspaceSummary[]>('/workspaces');
}

export async function fetchWorkspace(workspaceId: string) {
  return requestData<WorkspaceSummary>(`/workspaces/${workspaceId}`, { workspaceId });
}

export async function updateWorkspace(workspaceId: string, input: { name: string }) {
  return requestData<WorkspaceSummary>(`/workspaces/${workspaceId}`, {
    method: 'PATCH',
    body: input,
    workspaceId,
  });
}

export async function fetchWorkspaceMembers(workspaceId: string) {
  return requestData<WorkspaceMember[]>(`/workspaces/${workspaceId}/members`, { workspaceId });
}

export type WorkspaceMemberRole = 'owner' | 'admin' | 'member';

export type WorkspaceMember = {
  userPublicId: string;
  displayName: string | null;
  email: string;
  role: WorkspaceMemberRole;
  joinedAt: string;
};

export async function inviteWorkspaceMember(
  workspaceId: string,
  input: { email: string; role: Exclude<WorkspaceMemberRole, 'owner'> },
) {
  return requestData<WorkspaceMember>(`/workspaces/${workspaceId}/members`, {
    method: 'POST',
    body: input,
    workspaceId,
  });
}

export async function updateWorkspaceMemberRole(
  workspaceId: string,
  userPublicId: string,
  role: WorkspaceMemberRole,
) {
  return requestData<WorkspaceMember>(`/workspaces/${workspaceId}/members/${userPublicId}`, {
    method: 'PATCH',
    body: { role },
    workspaceId,
  });
}

export async function removeWorkspaceMember(workspaceId: string, userPublicId: string) {
  return requestData<{ userPublicId: string; removed: boolean }>(
    `/workspaces/${workspaceId}/members/${userPublicId}`,
    { method: 'DELETE', workspaceId },
  );
}

export type AiMode = 'disabled' | 'platform' | 'byok';

export type WorkspaceAiSettings = {
  mode: AiMode;
  provider: string | null;
  model: string | null;
  hasApiKey: boolean;
  updatedAt: string | null;
};

export function fetchAiSettings(workspaceId: string) {
  return requestData<WorkspaceAiSettings>(`/workspaces/${workspaceId}/ai-settings`, { workspaceId });
}

export function updateAiSettings(
  workspaceId: string,
  input: { mode?: AiMode; provider?: string | null; model?: string | null; apiKey?: string | null },
) {
  return requestData<WorkspaceAiSettings>(`/workspaces/${workspaceId}/ai-settings`, {
    method: 'PATCH',
    body: input,
    workspaceId,
  });
}
