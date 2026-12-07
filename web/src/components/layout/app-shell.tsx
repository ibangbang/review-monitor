import { useEffect } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, ChevronRight, HelpCircle } from 'lucide-react';
import { fetchMe } from '@/lib/api/auth';
import { qk } from '@/lib/queryKeys';
import { useSession } from '@/store/session';
import { AppSidebar } from './sidebar';
import { CommandMenu } from './command-menu';
import { HeaderUserMenu } from './header-user-menu';
import { ThemeToggle } from './theme-toggle';
import { Separator } from '@/components/ui/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';

const PAGE_LABELS: Record<string, string> = {
  overview: '概览',
  reviews: '评论',
  applications: '应用',
  stores: '商店',
  sync: '同步策略',
  'sync-history': '同步记录',
  notifications: '通知',
  analytics: '分析',
  settings: '设置',
  help: '帮助',
};

const SETTINGS_LABELS: Record<string, string> = {
  profile: '个人资料',
  workspace: '工作区',
  security: '安全设置',
};

function useCurrentTrail() {
  const { pathname } = useLocation();
  const [, , segment = 'overview', extra] = pathname.split('/');
  if (segment === 'settings') {
    return { group: PAGE_LABELS.settings, label: SETTINGS_LABELS[extra ?? 'profile'] ?? PAGE_LABELS.settings };
  }
  if (extra === 'new') return { group: PAGE_LABELS[segment] ?? '工作台', label: '新建' };
  return { group: '工作台', label: PAGE_LABELS[segment] ?? '概览' };
}

function SiteHeader() {
  const trail = useCurrentTrail();
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/70 bg-background/80 px-3 backdrop-blur-xl lg:px-5">
      <SidebarTrigger className="-ml-1 text-muted-foreground hover:text-foreground" />
      <Separator orientation="vertical" className="mx-1.5 data-[orientation=vertical]:h-4" />
      <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <span className="hidden text-muted-foreground sm:inline">{trail.group}</span>
        <ChevronRight className="hidden size-3.5 text-muted-foreground/40 sm:inline" />
        <span className="truncate font-medium text-foreground">{trail.label}</span>
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <CommandMenu />
        <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
        <Link
          to="/app/help"
          aria-label="帮助"
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <HelpCircle className="size-4" />
        </Link>
        <Link
          to="/app/notifications"
          aria-label="通知"
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bell className="size-4" />
        </Link>
        <ThemeToggle />
        <HeaderUserMenu />
      </div>
    </header>
  );
}

export function RequireAuth() {
  const location = useLocation();
  const navigate = useNavigate();
  const setSession = useSession((state) => state.setSession);
  const clear = useSession((state) => state.clear);
  const markExpired = useSession((state) => state.markExpired);
  const user = useSession((state) => state.user);

  const { data, isLoading, isError } = useQuery({
    queryKey: qk.me,
    queryFn: fetchMe,
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (data) setSession(data.user, data.workspaces);
  }, [data, setSession]);

  useEffect(() => {
    // 只清会话、直接跳登录页；不清 React Query 缓存，否则挂载中的 /auth/me 会立刻重取并再次 401，形成循环
    const handler = () => {
      clear();
      markExpired();
      navigate('/login', { replace: true, state: { from: location.pathname } });
    };
    window.addEventListener('reviewmonitor:unauthorized', handler);
    return () => window.removeEventListener('reviewmonitor:unauthorized', handler);
  }, [clear, markExpired, navigate, location.pathname]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
          正在加载…
        </div>
      </div>
    );
  }

  // 没有会话（首次加载失败、Cookie 过期被 401 清理）一律回到登录页，不允许停留在工作区页面。
  // 注意 `data` 判定：fetch 成功后的首帧 user 尚未写入 store（在 effect 里），不能用 !user 直接跳。
  if (isError || (!user && !data)) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}

export function AppShell() {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <SiteHeader />
        <main className="flex flex-1 flex-col px-4 pb-12 pt-6 lg:px-8 lg:pt-8">
          <div className="mx-auto w-full max-w-[1180px]">
            <Outlet />
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
