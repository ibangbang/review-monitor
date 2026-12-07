import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BellRing,
  MessageSquare,
  Plus,
  Star,
  Store,
  TriangleAlert,
  Clock3,
} from 'lucide-react';
import { useActiveWorkspace } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import { fetchOverview, fetchSyncHealth, fetchTrend } from '@/lib/api/analytics';
import { fetchReviews } from '@/lib/api/reviews';
import { fetchNotificationHistory } from '@/lib/api/notifications';
import {
  PageHeader,
  SectionCard,
  StatCard,
  LoadingBlock,
  ErrorBlock,
  EmptyState,
  DeltaBadge,
} from '@/components/common/page';
import { ReviewStatusBadge, StoreBadge, SyncStateBadge, SYNC_STATE_LABELS } from '@/components/common/status';
import { AXIS_PROPS, CHART_PRIMARY, ChartTooltip, GRID_PROPS } from '@/components/common/chart';
import { StarRating } from '@/components/ui/star-rating';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { formatRelative, formatDate } from '@/lib/utils';
import type { SyncState } from '@/components/common/status';

const RANGE_OPTIONS = [
  { value: 7, label: '近 7 天' },
  { value: 30, label: '近 30 天' },
  { value: 90, label: '近 90 天' },
];

export function OverviewPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const [days, setDays] = useState(30);

  const range = useMemo(() => {
    const to = new Date();
    const from = new Date();
    from.setDate(to.getDate() - days);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [days]);

  const overviewQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'overview', range),
    queryFn: () => fetchOverview(range, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const trendQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'trend', range),
    queryFn: () => fetchTrend(range, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const reviewsQuery = useQuery({
    queryKey: qk.reviews(workspaceId ?? '', { pageSize: 5, sort: 'newest' }),
    queryFn: () => fetchReviews({ pageSize: 5, sort: 'newest' }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const healthQuery = useQuery({
    queryKey: qk.syncHealth(workspaceId ?? ''),
    queryFn: () => fetchSyncHealth({}, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const historyQuery = useQuery({
    queryKey: qk.history(workspaceId ?? '', { pageSize: 6 }),
    queryFn: () => fetchNotificationHistory({ pageSize: 6 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const totals = overviewQuery.data?.totals;
  const trendPoints = trendQuery.data?.points ?? [];
  const attention = useMemo(() => {
    const items = healthQuery.data?.items ?? [];
    return items.filter((item) => ['failing', 'stale', 'never'].includes(item.state));
  }, [healthQuery.data]);

  const chartData = useMemo(
    () =>
      trendPoints.map((point) => ({
        label: point.bucket.slice(5),
        reviewCount: point.reviewCount,
        lowRatingCount: point.lowRatingCount,
      })),
    [trendPoints],
  );

  const loading = overviewQuery.isLoading;
  const hasApplications = (totals?.applicationCount ?? 0) > 0;

  return (
    <div>
      <PageHeader
        title="概览"
        description={
          totals?.lastSyncedAt
            ? `${workspace?.name ?? ''} · 数据截至 ${formatDate(totals.lastSyncedAt)}`
            : `${workspace?.name ?? ''} · 尚无采集数据`
        }
        actions={
          <>
            <Select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              className="h-8 w-[7.5rem] text-[12.5px]"
              aria-label="统计周期"
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Button asChild size="sm">
              <Link to="/app/applications/new">
                <Plus /> 添加应用
              </Link>
            </Button>
          </>
        }
      />

      {overviewQuery.isError ? (
        <div className="mb-4">
          <ErrorBlock message="概览数据加载失败" onRetry={() => overviewQuery.refetch()} />
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="新增评论"
          value={loading ? '—' : (totals?.reviewCount ?? 0).toLocaleString()}
          icon={<MessageSquare />}
          badge={<DeltaBadge value={totals?.changePercent} />}
          hint="较上一个等长周期"
        />
        <StatCard
          label="低星评论（1–2 星）"
          value={loading ? '—' : (totals?.lowRatingCount ?? 0).toLocaleString()}
          icon={<TriangleAlert />}
          hint={
            totals?.lowRatingRatio != null ? `占本期评论 ${totals.lowRatingRatio.toFixed(1)}%` : '—'
          }
        />
        <StatCard
          label="平均评分"
          value={loading ? '—' : totals?.averageRating != null ? totals.averageRating.toFixed(1) : '—'}
          icon={<Star />}
          hint="基于采集样本，与商店总评分不同"
        />
        <StatCard
          label="待处理评论"
          value={loading ? '—' : (totals?.pendingCount ?? 0).toLocaleString()}
          icon={<Clock3 />}
          hint="待处理与处理中（全部时间）"
        />
      </div>

      {attention.length ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-600/20 bg-amber-500/[0.06] dark:border-amber-400/25 dark:bg-amber-400/[0.10] px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 flex-1 text-[13px] text-amber-900 dark:text-amber-100">
            <p className="font-medium">有 {attention.length} 个市场绑定需要关注</p>
            <ul className="mt-1 space-y-1 text-[12px] text-amber-800 dark:text-amber-200">
              {attention.slice(0, 3).map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{item.application.name}</span>
                  <Badge tone="warning">{SYNC_STATE_LABELS[item.state as SyncState]}</Badge>
                  <span className="truncate text-amber-700 dark:text-amber-300/90">
                    {item.lastErrorMessage ?? '尚未完成首次同步'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <Link
            to="/app/stores"
            className="shrink-0 text-[12px] font-medium text-amber-900 dark:text-amber-100 underline underline-offset-2"
          >
            去处理
          </Link>
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <SectionCard
          className="flex flex-col lg:col-span-2"
          title="评论趋势"
          description="按天聚合 · 采集样本口径"
          action={
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-[2px]" style={{ backgroundColor: CHART_PRIMARY }} />
                每日新增评论
              </span>
            </div>
          }
          bodyClassName="flex-1 pb-3 pt-5"
        >
          {trendQuery.isLoading ? (
            <div className="h-[272px] animate-pulse rounded-lg bg-muted/40" />
          ) : chartData.length ? (
            <ResponsiveContainer width="100%" height={272}>
              <BarChart data={chartData} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} barCategoryGap="26%">
                <CartesianGrid {...GRID_PROPS} strokeOpacity={0.7} />
                <XAxis dataKey="label" {...AXIS_PROPS} interval="preserveStartEnd" minTickGap={28} />
                <YAxis {...AXIS_PROPS} width={28} allowDecimals={false} tickCount={4} />
                <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.7 }} content={<ChartTooltip />} />
                <Bar
                  dataKey="reviewCount"
                  name="新增评论"
                  fill={CHART_PRIMARY}
                  radius={[2, 2, 0, 0]}
                  maxBarSize={14}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState
              icon={<MessageSquare />}
              title="暂无趋势数据"
              description="绑定应用并完成首次同步后，这里会显示评论变化。"
            />
          )}
        </SectionCard>

        <div className="flex flex-col gap-4">
          <SectionCard
            title="采集状态"
            description="按同步新鲜度判断"
            bodyClassName="px-0 py-1.5"
            action={
              <Link
                to="/app/stores"
                className="text-[12px] text-muted-foreground transition-colors hover:text-foreground"
              >
                全部
              </Link>
            }
          >
            {healthQuery.isLoading ? (
              <div className="px-5 py-3">
                <LoadingBlock rows={3} />
              </div>
            ) : healthQuery.data?.items.length ? (
              <ul>
                {healthQuery.data.items.slice(0, 4).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-2.5 last:border-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">{item.application.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.externalAppId} ·{' '}
                        {item.state === 'never'
                          ? '尚未同步'
                          : item.freshnessMinutes !== null
                            ? `${Math.round(item.freshnessMinutes)} 分钟前`
                            : '—'}
                      </p>
                    </div>
                    <SyncStateBadge state={item.state} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Store />}
                title="还没有市场绑定"
                description="先连接市场凭据，再绑定需要监控的应用。"
                action={
                  <Button asChild size="sm" variant="outline">
                    <Link to="/app/stores">
                      连接市场 <ArrowRight />
                    </Link>
                  </Button>
                }
              />
            )}
          </SectionCard>

          <SectionCard title="监控概览" bodyClassName="px-5 py-4">
            <dl className="space-y-2.5 text-[13px]">
              {[
                { label: '应用数', value: totals?.applicationCount ?? '—' },
                { label: '已绑定市场', value: totals?.storeAppCount ?? '—' },
                { label: '评论总数', value: totals?.reviewCount != null ? totals.reviewCount.toLocaleString() : '—' },
                {
                  label: '最近同步',
                  value: totals?.lastSyncedAt ? formatRelative(totals.lastSyncedAt) : '尚未同步',
                },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="font-medium tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
          </SectionCard>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="最近评论"
          description="按发布时间倒序"
          bodyClassName="px-0 py-0"
          action={
            <Link
              to="/app/reviews"
              className="text-[12px] text-muted-foreground transition-colors hover:text-foreground"
            >
              查看全部
            </Link>
          }
        >
          {reviewsQuery.isLoading ? (
            <div className="p-5">
              <LoadingBlock rows={4} />
            </div>
          ) : reviewsQuery.data?.items.length ? (
            <ul>
              {reviewsQuery.data.items.map((review) => (
                <li key={review.id} className="border-b border-border/60 last:border-0">
                  <Link
                    to={`/app/reviews/${review.id}`}
                    className="group flex gap-3.5 px-5 py-3.5 transition-colors hover:bg-muted/40"
                  >
                    <div className="flex w-20 shrink-0 flex-col items-start gap-1 pt-0.5">
                      <StarRating rating={review.rating} size={12} />
                      <span className="text-[11px] text-muted-foreground">
                        {formatRelative(review.sourceCreatedAt)}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[13px] font-medium">{review.title || '（无标题）'}</p>
                        <ReviewStatusBadge status={review.internalStatus} />
                      </div>
                      <p className="mt-1 line-clamp-2 text-[12px] leading-5 text-muted-foreground">
                        {review.contentExcerpt}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="font-medium text-foreground/70">{review.application.name}</span>
                        <StoreBadge storeType={review.storeType} />
                        {review.appVersion ? <span>v{review.appVersion}</span> : null}
                        {review.countryCode ? <span>{review.countryCode}</span> : null}
                      </div>
                    </div>
                    <ArrowRight className="mt-1 size-3.5 shrink-0 text-muted-foreground/0 transition-colors group-hover:text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<MessageSquare />}
              title="还没有采集到评论"
              description="接入应用商店后，这里会显示最新评论。"
              action={
                <Button asChild size="sm" variant="outline">
                  <Link to={hasApplications ? '/app/stores' : '/app/applications/new'}>
                    {hasApplications ? '绑定市场' : '添加应用'}
                  </Link>
                </Button>
              }
            />
          )}
        </SectionCard>

        <SectionCard
          title="最近通知"
          bodyClassName="flex-1 px-0 py-1.5"
          className="flex flex-col"
          action={
            <Link
              to="/app/notifications"
              className="text-[12px] text-muted-foreground transition-colors hover:text-foreground"
            >
              设置
            </Link>
          }
          footer={
            <Link
              to="/app/notifications"
              className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
            >
              查看全部发送记录
              <ArrowRight className="size-3.5" />
            </Link>
          }
        >
          {historyQuery.isLoading ? (
            <div className="px-5 py-3">
              <LoadingBlock rows={3} />
            </div>
          ) : historyQuery.data?.items.length ? (
            <ul>
              {historyQuery.data.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start gap-2.5 border-b border-border/60 px-5 py-2.5 last:border-0"
                >
                  <BellRing className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">
                      {String(item.payload.title ?? item.eventType)}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {item.channel?.name ?? '未知渠道'} · {formatRelative(item.createdAt)}
                    </p>
                  </div>
                  <Badge
                    tone={item.status === 'sent' ? 'success' : item.status === 'failed' ? 'danger' : 'warning'}
                  >
                    {item.status === 'sent' ? '已发送' : item.status === 'failed' ? '失败' : '排队中'}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<BellRing />} title="还没有通知记录" description="配置低星即时提醒后会出现在这里。" />
          )}
        </SectionCard>
      </div>
    </div>
  );
}
