import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Mail, ShieldCheck } from 'lucide-react';
import { useSession } from '@/store/session';
import { updateProfile } from '@/lib/api/auth';
import { qk } from '@/lib/queryKeys';
import { PageHeader, SectionCard } from '@/components/common/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';

const ROLE_LABELS: Record<string, string> = { owner: '拥有者', admin: '管理员', member: '成员' };

export function SettingsProfilePage() {
  const user = useSession((state) => state.user);
  const workspaces = useSession((state) => state.workspaces);
  const setUser = useSession((state) => state.setUser);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(user?.displayName ?? '');
  }, [user?.displayName]);

  const mutation = useMutation({
    mutationFn: () => updateProfile({ displayName: displayName.trim() }),
    onSuccess: (nextUser) => {
      setUser(nextUser);
      queryClient.invalidateQueries({ queryKey: qk.me });
      toast.push('success', '个人资料已更新');
    },
    onError: (cause: unknown) => setError(cause instanceof Error ? cause.message : '保存失败'),
  });

  const initial = (user?.displayName ?? user?.email ?? '?').slice(0, 1).toUpperCase();
  const dirty = displayName.trim() !== (user?.displayName ?? '');

  return (
    <div>
      <PageHeader
        title="个人资料"
        description="管理你的显示名称与工作区成员身份。"
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <SectionCard title="基本信息" description="显示名称会展示在评论备注与团队成员列表中。">
          <div className="mb-4 flex items-center gap-3.5 border-b border-border/60 pb-4">
            <span className="flex size-11 items-center justify-center rounded-full border border-border/70 bg-muted text-[15px] font-semibold text-foreground/70">
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold">{user?.displayName ?? '未命名'}</p>
              <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground">
                <Mail className="size-3" />
                {user?.email ?? '—'}
              </p>
            </div>
          </div>

          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              if (displayName.trim().length < 1) {
                setError('显示名称不能为空');
                return;
              }
              mutation.mutate();
            }}
          >
            <div>
              <Label htmlFor="displayName">显示名称</Label>
              <Input
                id="displayName"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={60}
                placeholder="例如：张明"
              />
            </div>
            <div>
              <Label htmlFor="email" hint="邮箱用于登录，当前版本不支持修改">
                登录邮箱
              </Label>
              <Input id="email" value={user?.email ?? ''} readOnly disabled />
            </div>
            {error ? <p className="text-[12px] text-destructive">{error}</p> : null}
            <div className="flex items-center gap-2 pt-1">
              <Button type="submit" size="sm" loading={mutation.isPending} disabled={!dirty}>
                保存修改
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDisplayName(user?.displayName ?? '')}
                disabled={mutation.isPending || !dirty}
              >
                重置
              </Button>
            </div>
          </form>
        </SectionCard>

        <div className="flex flex-col gap-4">
          <SectionCard title="工作区成员身份" bodyClassName="px-0 py-1.5">
            <ul>
              {workspaces.map((workspace) => (
                <li
                  key={workspace.publicId}
                  className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-2.5 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">{workspace.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">加入于 {formatDate(workspace.joinedAt)}</p>
                  </div>
                  <Badge tone="muted">{ROLE_LABELS[workspace.role] ?? workspace.role}</Badge>
                </li>
              ))}
              {!workspaces.length ? (
                <li className="px-5 py-3 text-[12px] text-muted-foreground">尚未加入任何工作区</li>
              ) : null}
            </ul>
          </SectionCard>

          <SectionCard title="账号信息" bodyClassName="py-4">
            <dl className="space-y-2.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">账号 ID</dt>
                <dd className="truncate font-mono text-[11px]">{user?.id ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">注册时间</dt>
                <dd className="tabular-nums">{user ? formatDate(user.createdAt) : '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">登录方式</dt>
                <dd className="flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" /> 邮箱 + 密码
                </dd>
              </div>
            </dl>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
