import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchAuthCapabilities, fetchMe, login } from '@/lib/api/auth';
import { qk } from '@/lib/queryKeys';
import { ApiError } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { AuthLayout } from './auth-layout';
import { SHOW_TEST_ACCOUNTS, TEST_ACCOUNT } from '@/lib/test-accounts';
import { useSession } from '@/store/session';

const schema = z.object({
  email: z.string().email('请输入有效的邮箱地址'),
  password: z.string().min(1, '请输入密码'),
});

type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const clearSession = useSession((state) => state.clear);
  const expired = useSession((state) => state.expired);
  const from = (location.state as { from?: string } | null)?.from;
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: SHOW_TEST_ACCOUNTS
      ? { email: TEST_ACCOUNT.email, password: TEST_ACCOUNT.password }
      : { email: '', password: '' },
  });

  const mutation = useMutation({
    mutationFn: login,
    onSuccess: () => {
      // 换账号登录时清掉上一个会话的缓存；会话本身由 RequireAuth 重新拉取 /auth/me 建立
      clearSession();
      queryClient.clear();
      navigate(from && from.startsWith('/app') ? from : '/app/overview', { replace: true });
    },
  });

  const error = mutation.error instanceof ApiError ? mutation.error.message : null;

  // 已登录（/auth/me 可用）就不该停在登录页
  const meQuery = useQuery({ queryKey: qk.me, queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const capabilitiesQuery = useQuery({
    queryKey: ['auth', 'capabilities'],
    queryFn: fetchAuthCapabilities,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const registrationOpen = capabilitiesQuery.data?.registrationEnabled !== false;

  if (!mutation.isPending && !expired && (meQuery.isSuccess || useSession.getState().user)) {
    return <Navigate to={from && from.startsWith('/app') ? from : '/app/overview'} replace />;
  }

  return (
    <AuthLayout
      title="登录 ReviewMonitor"
      description="继续管理你的应用评论。"
      footer={
        registrationOpen ? (
          <>
            还没有账号？{''}
            <Link to="/register" className="font-medium text-primary hover:underline">
              免费注册
            </Link>
          </>
        ) : (
          <span>账号由管理员统一开通</span>
        )
      }
    >
      <form className="space-y-4" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
        {SHOW_TEST_ACCOUNTS ? (
          <div className="space-y-1 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground">测试账号（已预填，可直接登录）</p>
            <p className="font-mono">{TEST_ACCOUNT.email} / {TEST_ACCOUNT.password}</p>
            <p>{TEST_ACCOUNT.hint}</p>
          </div>
        ) : null}
        <div>
          <Label htmlFor="email">邮箱</Label>
          <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" {...form.register('email')} />
          <FieldError message={form.formState.errors.email?.message} />
        </div>
        <div>
          <Label htmlFor="password">密码</Label>
          <Input id="password" type="password" autoComplete="current-password" placeholder="••••••••" {...form.register('password')} />
          <FieldError message={form.formState.errors.password?.message} />
        </div>
        {error ? (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
        ) : null}
        <Button type="submit" size="sm" className="w-full" loading={mutation.isPending}>
          登录
        </Button>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <Link to="/forgot-password" className="hover:text-foreground">
            忘记密码？
          </Link>
          <span>使用 Cookie 会话，安全退出请点击右上角</span>
        </div>
      </form>
    </AuthLayout>
  );
}
