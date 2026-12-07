import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/store/session';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';

const ROLE_LABELS: Record<string, string> = { owner: '所有者', admin: '管理员', member: '成员' };

export function WorkspaceSwitcher() {
  const workspaces = useSession((state) => state.workspaces);
  const activeWorkspaceId = useSession((state) => state.activeWorkspaceId);
  const setActiveWorkspace = useSession((state) => state.setActiveWorkspace);
  const navigate = useNavigate();
  const { isMobile } = useSidebar();
  const active = workspaces.find((item) => item.publicId === activeWorkspaceId) ?? workspaces[0];
  const initial = active?.name?.slice(0, 1).toUpperCase() ?? 'R';

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <Avatar className="h-8 w-8 rounded-lg">
                <AvatarFallback className="rounded-lg text-xs">{initial}</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{active?.name ?? '选择工作区'}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {active ? (ROLE_LABELS[active.role] ?? '成员') : '尚未加入工作区'}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            align="start"
            side={isMobile ? 'bottom' : 'right'}
            sideOffset={4}
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">工作区</DropdownMenuLabel>
            {workspaces.map((workspace) => (
              <DropdownMenuItem
                key={workspace.publicId}
                onSelect={() => setActiveWorkspace(workspace.publicId)}
                className="gap-2 p-2"
              >
                <div className="flex size-6 items-center justify-center rounded-md border bg-muted text-2xs font-semibold">
                  {workspace.name.slice(0, 1).toUpperCase()}
                </div>
                <span className="flex-1 truncate">{workspace.name}</span>
                <span className="text-2xs text-muted-foreground">{ROLE_LABELS[workspace.role] ?? '成员'}</span>
                {workspace.publicId === activeWorkspaceId ? <Check className="size-4" /> : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2 p-2" onSelect={() => navigate('/app/settings/workspace')}>
              <div className="flex size-6 items-center justify-center rounded-md border bg-background">
                <Plus className="size-4" />
              </div>
              <span className="text-muted-foreground">新建工作区</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
