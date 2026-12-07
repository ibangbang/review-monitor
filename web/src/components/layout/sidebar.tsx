import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  MessageSquare,
  Boxes,
  Store,
  BellRing,
  BarChart3,
  Settings,
  KeyRound,
  HelpCircle,
  RefreshCw,
  History,
  type LucideIcon,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar';
import { WorkspaceSwitcher } from './workspace-switcher';

export type NavItem = { to: string; label: string; icon: LucideIcon };

const SETTINGS: NavItem[] = [
  { to: '/app/settings/profile', label: '个人资料', icon: Settings },
  { to: '/app/settings/workspace', label: '工作区', icon: Users },
  { to: '/app/settings/security', label: '安全设置', icon: KeyRound },
  { to: '/app/help', label: '使用帮助', icon: HelpCircle },
];

export const NAV: NavItem[] = [
  { to: '/app/overview', label: '概览', icon: LayoutDashboard },
  { to: '/app/analytics', label: '分析', icon: BarChart3 },
  { to: '/app/reviews', label: '评论', icon: MessageSquare },
  { to: '/app/applications', label: '应用', icon: Boxes },
  { to: '/app/stores', label: '商店', icon: Store },
  { to: '/app/sync', label: '同步策略', icon: RefreshCw },
  { to: '/app/sync-history', label: '同步记录', icon: History },
  { to: '/app/notifications', label: '通知', icon: BellRing },
];

export function AppSidebar() {
  const { pathname } = useLocation();

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="gap-1 px-2 pb-1 pt-2.5">
        <Link
          to="/app/overview"
          className="flex items-center gap-2 rounded-md px-1.5 py-1.5 transition-colors hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
        >
          <img
            src="/logo-mark.png"
            alt="ReviewMonitor"
            width={28}
            height={28}
            className="size-7 shrink-0 rounded-[7px]"
          />
          <span className="truncate text-[13px] font-semibold tracking-[-0.01em] group-data-[collapsible=icon]:hidden">
            ReviewMonitor
          </span>
        </Link>
        <WorkspaceSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>工作台</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((item) => {
                const isActive = pathname === item.to || pathname.startsWith(`${item.to}/`);
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={item.label}>
                      <Link to={item.to}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup className="mt-auto">
          <SidebarGroupLabel>设置</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {SETTINGS.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === item.to}
                    tooltip={item.label}
                  >
                    <Link to={item.to}>
                      <item.icon />
                      <span>{item.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarRail />
    </Sidebar>
  );
}
