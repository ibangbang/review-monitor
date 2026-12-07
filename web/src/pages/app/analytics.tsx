import { useMemo, useState } from 'react';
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
import { Activity, BarChart3, Heart, MessageSquare, PieChart, Star, TriangleAlert, Clock3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AXIS_PROPS, CHART_PRIMARY, GRID_PROPS, ChartTooltip } from '@/components/common/chart';
import { useActiveWorkspace } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import { fetchApplications } from '@/lib/api/applications';
import { fetchComparison, fetchDistribution, fetchOverview, fetchSyncHealth, fetchTrend } from '@/lib/api/analytics';
import { fetchSentimentAnalytics } from '@/lib/api/reviews';
import { SENTIMENT_LABELS, TOPIC_LABELS } from '@/components/common/sentiment';
import {
  PageHeader,
  SectionCard,
  StatCard,
  LoadingBlock,
  ErrorBlock,
  EmptyState,
  DeltaBadge,
} from '@/components/common/page';
import { StoreBadge, SyncStateBadge } from '@/components/common/status';
import { Select } from '@/components/ui/input';
import { StarRating } from '@/components/ui/star-rating';
import { cn, formatDate, formatRelative } from '@/lib/utils';
import { SegmentedGroup, SegmentedItem } from '@/components/ui/segmented';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table';

const RANGE_OPTIONS = [
  { value: '7', label: '最近 7 天' },
  { value: '30', label: '最近 30 天' },
  { value: '90', label: '最近 90 天' },
];

const GRANULARITY_OPTIONS = [
  { value: 'day', label: '按天' },
  { value: 'week', label: '按周' },
] as const;

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <SegmentedGroup>
      {options.map((option) => (
        <SegmentedItem key={option.value} active={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </SegmentedItem>
      ))}
    </SegmentedGroup>
  );
}

export function AnalyticsPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const [days, setDays] = useState('30');
  const [applicationId, setApplicationId] = useState('');
  const [granularity, setGranularity] = useState<'day' | 'week'>('day');

  const range = useMemo(() => {
    const to = new Date();
    const from = new Date();
    from.setDate(to.getDate() - Number(days));
    return { from: from.toISOString(), to: to.toISOString(), applicationId: applicationId || undefined };
  }, [days, applicationId]);

  const appsQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchApplications({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const overviewQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'overview', range),
    queryFn: () => fetchOverview(range, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const trendQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'trend', { ...range, granularity }),
    queryFn: () => fetchTrend({ ...range, granularity }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const distributionQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'distribution', range),
    queryFn: () => fetchDistribution(range, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const comparisonQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'comparison', range),
    queryFn: () => fetchComparison(range, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const sentimentQuery = useQuery({
    queryKey: qk.analytics(workspaceId ?? '', 'sentiment', range),
    queryFn: () => fetchSentimentAnalytics(range, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const healthQuery = useQuery({
    queryKey: qk.syncHealth(workspaceId ?? ''),
    queryFn: () => fetchSyncHealth({}, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const trend = trendQuery.data?.points ?? [];
  const distribution = distributionQuery.data?.buckets ?? [];
  const totals = overviewQuery.data?.totals;

  const trendData = useMemo(
    () =>
      trend.map((point) => ({
        label: point.bucket.length > 7 ? point.bucket.slice(5) : point.bucket,
        reviewCount: point.reviewCount,
        lowRatingCount: point.lowRatingCount,
      })),
    [trend],
  );

  const comparison = comparisonQuery.data?.applications ?? [];
  const maxComparison = Math.max(1, ...comparison.map((item) => item.reviewCount));
  const maxBucket = Math.max(1, ...distribution.map((bucket) => bucket.reviewCount));

  return (
    <div>
      <PageHeader
        title="分析"
        description="基于已采集评论样本的趋势、分布与市场对比。"
        meta="样本口径：仅统计本系统已采集的评论，与商店展示的总体评分可能存在差异"
        actions={
          <>
            <Select
              className="h-8 w-[9rem] text-[12.5px]"
              value={applicationId}
              onChange={(event) => setApplicationId(event.target.value)}
              aria-label="应用筛选"
            >
              <option value="">全部应用</option>
              {appsQuery.data?.items.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.name}
                </option>
              ))}
            </Select>
            <Select
              className="h-8 w-[7.5rem] text-[12.5px]"
              value={days}
              onChange={(event) => setDays(event.target.value)}
              aria-label="时间范围"
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </>
        }
      />

      {overviewQuery.isError ? (
        <div className="mb-4">
          <ErrorBlock message="分析数据加载失败" onRetry={() => overviewQuery.refetch()} />
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="评论总量"
          value={totals ? totals.reviewCount.toLocaleString() : '—'}
          icon={<MessageSquare />}
          badge={<DeltaBadge value={totals?.changePercent ?? null} />}
          hint="较上一个等长周期"
        />
        <StatCard
          label="平均评分"
          value={totals?.averageRating != null ? totals.averageRating.toFixed(2) : '—'}
          icon={<Star />}
          hint="按评论数加权"
        />
        <StatCard
          label="低星占比"
          value={totals?.lowRatingRatio != null ? `${totals.lowRatingRatio.toFixed(1)}%` : '—'}
          icon={<TriangleAlert />}
          hint={totals ? `${totals.lowRatingCount} 条 1–2 星` : '—'}
        />
        <StatCard
          label="待处理"
          value={totals ? totals.pendingCount.toLocaleString() : '—'}
          icon={<Clock3 />}
          hint="待处理 + 处理中"
        />
      </div>

      <SectionCard
        className="mt-4"
        title="评论趋势"
        description={`采样 ${trendData.length} 个${granularity === 'day' ? '日期' : '周次'} · 仅统计评论数`}
        action={<Segmented value={granularity} options={GRANULARITY_OPTIONS} onChange={setGranularity} />}
        bodyClassName="pb-3 pt-5"
      >
        {trendQuery.isLoading ? (
          <div className="h-[280px] animate-pulse rounded-lg bg-muted/40" />
        ) : trendData.length ? (
          <ResponsiveContainer width="100%" height={280}>
            <BarChart
              data={trendData}
              margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
              barCategoryGap="22%"
            >
              <CartesianGrid {...GRID_PROPS} strokeOpacity={0.7} />
              <XAxis dataKey="label" {...AXIS_PROPS} interval="preserveStartEnd" minTickGap={28} />
              <YAxis {...AXIS_PROPS} width={28} allowDecimals={false} tickCount={4} />
              <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.7 }} content={<ChartTooltip />} />
              <Bar
                dataKey="reviewCount"
                name="评论数"
                fill={CHART_PRIMARY}
                radius={[2, 2, 0, 0]}
                maxBarSize={16}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <EmptyState icon={<BarChart3 />} title="该时间范围内没有评论" description="调整时间范围或应用筛选试试。" />
        )}
      </SectionCard>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="评分分布" description={`样本 ${distributionQuery.data?.total ?? 0} 条`}>
          {distributionQuery.isLoading ? (
            <LoadingBlock rows={5} />
          ) : distribution.some((bucket) => bucket.reviewCount > 0) ? (
            <div className="space-y-3">
              {distribution.map((bucket) => (
                <div key={bucket.rating} className="flex items-center gap-3">
                  <span className="w-7 shrink-0 text-[12px] font-medium tabular-nums text-muted-foreground">
                    {bucket.rating} 星
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        bucket.rating <= 2 ? 'bg-amber-400' : 'bg-primary/85',
                      )}
                      style={{ width: `${(bucket.reviewCount / maxBucket) * 100}%` }}
                    />
                  </div>
                  <span className="w-24 shrink-0 text-right text-[11.5px] tabular-nums text-muted-foreground">
                    {bucket.reviewCount} 条
                    {bucket.ratio != null ? ` · ${bucket.ratio.toFixed(1)}%` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<PieChart />} title="暂无分布数据" />
          )}
        </SectionCard>

        <SectionCard title="采集健康" description="按同步新鲜度判定" bodyClassName="px-0 py-1.5">
          {healthQuery.isLoading ? (
            <div className="px-5 py-3">
              <LoadingBlock rows={3} />
            </div>
          ) : healthQuery.data?.items.length ? (
            <ul>
              {healthQuery.data.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-2.5 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">{item.application.name}</p>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <StoreBadge storeType={item.storeType} />
                      <span className="truncate">{item.externalAppId}</span>
                      <span>·</span>
                      <span>{item.lastSyncedAt ? formatRelative(item.lastSyncedAt) : '未同步'}</span>
                    </div>
                  </div>
                  <SyncStateBadge state={item.state} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Activity />} title="还没有市场绑定" />
          )}
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="评论情感"
          description={`已分析 ${sentimentQuery.data?.totals.analyzed ?? 0} 条${
            sentimentQuery.data?.totals.unanalyzed
              ? ` · 待分析 ${sentimentQuery.data.totals.unanalyzed} 条`
              : ''
          }`}
        >
          {sentimentQuery.isLoading ? (
            <LoadingBlock rows={4} />
          ) : sentimentQuery.data && sentimentQuery.data.totals.analyzed > 0 ? (
            <div className="space-y-3">
              {sentimentQuery.data.buckets.map((bucket) => (
                <div key={bucket.sentiment} className="flex items-center gap-3">
                  <span className="w-8 shrink-0 text-[12px] font-medium text-muted-foreground">
                    {SENTIMENT_LABELS[bucket.sentiment]}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        bucket.sentiment === 'negative'
                          ? 'bg-amber-400'
                          : bucket.sentiment === 'positive'
                            ? 'bg-emerald-500'
                            : 'bg-muted-foreground/40',
                      )}
                      style={{ width: `${bucket.ratio ?? 0}%` }}
                    />
                  </div>
                  <span className="w-24 shrink-0 text-right text-[11.5px] tabular-nums text-muted-foreground">
                    {bucket.reviewCount} 条
                    {bucket.ratio != null ? ` · ${bucket.ratio.toFixed(1)}%` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<Heart />} title="还没有分析结果" description="采集到新评论后会自动打标。" />
          )}
        </SectionCard>

        <SectionCard title="常见主题" description="按命中评论数排序，点击查看对应评论">
          {sentimentQuery.isLoading ? (
            <LoadingBlock rows={4} />
          ) : sentimentQuery.data?.topics.length ? (
            <ul className="divide-y divide-border/60">
              {sentimentQuery.data.topics.map((item) => (
                <li key={item.topic}>
                  <Link
                    to={`/app/reviews?topic=${item.topic}`}
                    className="flex items-center justify-between gap-3 py-2 text-[12.5px] hover:text-primary"
                  >
                    <span className="truncate">{TOPIC_LABELS[item.topic] ?? item.topic}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {item.count} 条
                      {item.negativeCount ? ` · 差评 ${item.negativeCount}` : ''}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<MessageSquare />} title="还没有主题数据" />
          )}
        </SectionCard>
      </div>

      <SectionCard
        className="mt-4"
        title="应用对比"
        description="同周期内各应用的评论表现"
        bodyClassName="p-0"
      >
        {comparisonQuery.isLoading ? (
          <LoadingBlock rows={4} />
        ) : comparison.length ? (
          <div>
            <Table>
              <THead>
                <TR>
                  <TH>应用</TH>
                  <TH className="w-[5.5rem] text-right">评论数</TH>
                  <TH className="w-[8rem] text-right">平均评分</TH>
                  <TH className="w-[4.5rem] text-right">低星</TH>
                </TR>
              </THead>
              <TBody>
                {comparison.map((item) => (
                  <TR key={item.id}>
                    <TD className="whitespace-normal">
                      <p className="truncate text-[13px] font-medium">{item.name}</p>
                      <div className="mt-1.5 h-1.5 max-w-[22rem] overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary/85"
                          style={{ width: `${(item.reviewCount / maxComparison) * 100}%` }}
                        />
                      </div>
                    </TD>
                    <TD className="text-right text-[13px] tabular-nums">{item.reviewCount.toLocaleString()}</TD>
                    <TD>
                      <span className="flex items-center justify-end gap-1.5 text-[12px] tabular-nums">
                        <StarRating rating={item.averageRating ?? 0} size={11} />
                        <span className="w-8 text-right font-medium">
                          {item.averageRating != null ? item.averageRating.toFixed(2) : '—'}
                        </span>
                      </span>
                    </TD>
                    <TD
                      className={cn(
                        'text-right text-[12.5px] tabular-nums',
                        item.lowRatingCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground',
                      )}
                    >
                      {item.lowRatingCount}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState icon={<BarChart3 />} title="暂无可对比的应用数据" />
        )}
      </SectionCard>

      <p className="mt-4 text-[11px] text-muted-foreground">
        统计时间 {overviewQuery.data ? formatDate(overviewQuery.data.asOf) : '—'} · 时间范围{' '}
        {overviewQuery.data
          ? `${formatDate(overviewQuery.data.range.from)} ~ ${formatDate(overviewQuery.data.range.to)}`
          : '—'}
      </p>
    </div>
  );
}
