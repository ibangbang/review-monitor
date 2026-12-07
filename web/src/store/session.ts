import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PublicUser, WorkspaceSummary } from '@/types/api';

type SessionState = {
  user: PublicUser | null;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** 会话因 401 失效被清理；登录页据此不要自动跳回工作区 */
  expired: boolean;
  markExpired: () => void;
  setSession: (user: PublicUser, workspaces: WorkspaceSummary[]) => void;
  setUser: (user: PublicUser) => void;
  setWorkspaces: (workspaces: WorkspaceSummary[]) => void;
  setActiveWorkspace: (workspaceId: string) => void;
  clear: () => void;
};

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      user: null,
      workspaces: [],
      activeWorkspaceId: null,
      expired: false,
      markExpired: () => set({ expired: true }),
      setSession: (user, workspaces) => {
        const current = get().activeWorkspaceId;
        const stillValid = workspaces.some((item) => item.publicId === current);
        set({
          user,
          workspaces,
          activeWorkspaceId: stillValid && current ? current : (workspaces[0]?.publicId ?? null),
          expired: false,
        });
      },
      setUser: (user) => set({ user }),
      setWorkspaces: (workspaces) => {
        const current = get().activeWorkspaceId;
        const stillValid = workspaces.some((item) => item.publicId === current);
        set({
          workspaces,
          activeWorkspaceId: stillValid && current ? current : (workspaces[0]?.publicId ?? null),
        });
      },
      setActiveWorkspace: (workspaceId) => set({ activeWorkspaceId: workspaceId }),
      clear: () => set({ user: null, workspaces: [], activeWorkspaceId: null, expired: false }),
    }),
    { name: 'reviewmonitor-session', partialize: (state) => ({ activeWorkspaceId: state.activeWorkspaceId }) },
  ),
);

export function useActiveWorkspace() {
  const workspaces = useSession((state) => state.workspaces);
  const activeWorkspaceId = useSession((state) => state.activeWorkspaceId);
  return workspaces.find((item) => item.publicId === activeWorkspaceId) ?? null;
}

export function useCanManage() {
  const workspace = useActiveWorkspace();
  return workspace?.role === 'owner' || workspace?.role === 'admin';
}
