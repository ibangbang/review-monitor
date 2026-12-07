import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[hsl(240_6%_10%)] p-12 text-white lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
            backgroundSize: '36px 36px',
            maskImage: 'radial-gradient(70% 60% at 30% 30%, #000 20%, transparent 80%)',
          }}
        />
        <Link to="/" className="relative flex items-center gap-2 text-sm font-semibold">
          <img src="/logo-mark.png" alt="" width={28} height={28} className="size-7 rounded-md" />
          ReviewMonitor
        </Link>
        <div className="relative max-w-md space-y-5">
          <h1 className="text-[1.75rem] font-medium leading-snug tracking-tight">
            把分散在各应用商店的评论，收拢到一个安静的地方。
          </h1>
          <p className="text-sm leading-relaxed text-white/60">
            自动采集 App Store、Google Play 与华为应用市场的评论，低星差评即时通知，处理状态与内部备注一目了然。
          </p>
          <ul className="space-y-2 text-sm text-white/60">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-white/40" />
              官方接口采集，凭据加密存储
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-white/40" />
              低星评论即时推送到 Telegram 或 Webhook
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-white/40" />
              采集新鲜度透明，异常及时暴露
            </li>
          </ul>
        </div>
        <p className="relative text-xs text-white/40">
          © {new Date().getFullYear()} ReviewMonitor
        </p>
      </div>

      <div className="relative flex items-center justify-center bg-muted/30 px-4 py-12">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <img src="/logo-mark.png" alt="" width={28} height={28} className="size-7 rounded-md" />
            <span className="text-sm font-semibold">ReviewMonitor</span>
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{title}</CardTitle>
              {description ? <CardDescription>{description}</CardDescription> : null}
            </CardHeader>
            <CardContent>{children}</CardContent>
          </Card>
          {footer ? <div className="mt-4 text-center text-sm text-muted-foreground">{footer}</div> : null}
        </div>
      </div>
    </div>
  );
}
