import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  meta,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  breadcrumb?: Array<{ label: string; to?: string }>;
  meta?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-4">
      {breadcrumb?.length ? (
        <Breadcrumb>
          <BreadcrumbList className="gap-1.5 text-[12px] text-muted-foreground">
            {breadcrumb.map((item, index) => {
              const isLast = index === breadcrumb.length - 1;
              return (
                <span key={`${item.label}-${index}`} className="contents">
                  {index > 0 ? <BreadcrumbSeparator className="text-muted-foreground/50" /> : null}
                  <BreadcrumbItem>
                    {isLast ? (
                      <BreadcrumbPage className="font-normal text-foreground/80">{item.label}</BreadcrumbPage>
                    ) : item.to ? (
                      <BreadcrumbLink asChild>
                        <Link to={item.to} className="transition-colors hover:text-foreground">
                          {item.label}
                        </Link>
                      </BreadcrumbLink>
                    ) : (
                      <span>{item.label}</span>
                    )}
                  </BreadcrumbItem>
                </span>
              );
            })}
          </BreadcrumbList>
        </Breadcrumb>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="space-y-1.5">
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{title}</h1>
          {description ? (
            <p className="max-w-[68ch] text-[13px] leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {meta ? <div className="text-xs text-muted-foreground">{meta}</div> : null}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
  footer,
}: {
  title?: ReactNode;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  footer?: ReactNode;
}) {
  return (
    <Card className={cn('gap-0 overflow-hidden py-0', className)}>
      {title || action ? (
        <CardHeader className="flex flex-col gap-2.5 border-b border-border/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0 space-y-0.5">
            {title ? <CardTitle className="text-[14px] font-medium">{title}</CardTitle> : null}
            {description ? <CardDescription className="text-xs">{description}</CardDescription> : null}
          </div>
          {action ? (
            <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:justify-end">{action}</div>
          ) : null}
        </CardHeader>
      ) : null}
      <CardContent className={cn('px-5 py-4', bodyClassName)}>{children}</CardContent>
      {footer ? (
        <div className="border-t border-border/80 px-5 py-3 text-xs text-muted-foreground">{footer}</div>
      ) : null}
    </Card>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  badge,
  footer,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('relative overflow-hidden', className)}>
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
        {icon ? <span className="text-muted-foreground/60 [&_svg]:size-4">{icon}</span> : null}
      </div>
      <div className="flex flex-wrap items-baseline gap-2 px-5 pb-4 pt-2">
        <span className="metric-value text-[1.6rem]">{value}</span>
        {badge}
      </div>
      {hint ? <p className="px-5 pb-4 text-[12px] leading-4 text-muted-foreground">{hint}</p> : null}
      {footer ? <div className="border-t border-border/70 px-5 py-2.5">{footer}</div> : null}
    </Card>
  );
}

export function LoadingBlock({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3.5', className)}>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-2.5 w-2/5 rounded-full" />
            <Skeleton className="h-2.5 w-3/5 rounded-full" />
          </div>
          <Skeleton className="h-5 w-14 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      {icon ? (
        <div className="mb-3 flex size-10 items-center justify-center rounded-full border border-border bg-muted/60 text-muted-foreground [&_svg]:size-[18px]">
          {icon}
        </div>
      ) : null}
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg border border-destructive/20 bg-destructive/[0.04] px-4 py-3 text-[13px] text-destructive">
      <div className="flex items-center justify-between gap-3">
        <span>{message}</span>
        {onRetry ? (
          <button onClick={onRetry} className="text-xs font-medium underline underline-offset-2">
            重试
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-[13px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}
export function DeltaBadge({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return null;
  const positive = value >= 0;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
        positive ? 'bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300' : 'bg-red-500/[0.08] text-red-700 dark:text-red-300',
      )}
    >
      {positive ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}
