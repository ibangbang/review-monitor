import { useNavigate } from 'react-router-dom';
import { LogOut, Settings, UserRound, Users } from 'lucide-react';
import { logout } from '@/lib/api/auth';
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

/** 顶栏右上角账号入口（原侧栏底部 NavUser 已移除）。 */
export function HeaderUserMenu() {
  const user = useSession((state) => state.user);
  const clear = useSession((state) => state.clear);
  const navigate = useNavigate();

  const name = user?.displayName || user?.email || '未登录';
  const initial = name.slice(0, 1).toUpperCase();

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      clear();
      navigate('/login', { replace: true });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-8 items-center gap-2 rounded-md pl-0.5 pr-1.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:bg-muted"
        >
          <Avatar className="size-7">
            <AvatarFallback className="text-[11px] font-medium">{initial}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-[9rem] truncate text-[12.5px] font-medium text-foreground/85 lg:block">
            {name}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-1 py-1.5">
            <Avatar className="size-8">
              <AvatarFallback className="text-xs font-medium">{initial}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 leading-tight">
              <span className="truncate text-[12.5px] font-medium">{name}</span>
              <span className="truncate text-[11px] text-muted-foreground">{user?.email}</span>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/app/settings/profile')}>
          <UserRound /> 个人资料
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/app/settings/workspace')}>
          <Users /> 工作区设置
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/app/settings/security')}>
          <Settings /> 安全设置
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => void handleLogout()}>
          <LogOut /> 退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
