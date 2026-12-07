import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Boxes, Plus, Search } from 'lucide-react';
import { useActiveWorkspace, useCanManage } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import { fetchApplications } from '@/lib/api/applications';
import { PageHeader, LoadingBlock, ErrorBlock, EmptyState } from '@/components/common/page';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { StarRating } from '@/components/ui/star-rating';
import { formatCount, formatRelative } from '@/lib/utils';

export function ApplicationsPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const canManage = useCanManage();
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('active');

  const listQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { keyword, status }),
    queryFn: () => fetchApplications({ keyword: keyword || undefined, status, pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const apps = listQuery.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="应用"
        description="每个应用可绑定多个市场的商店条目，统一采集与处理评论。"
        actions={
          canManage ? (
            <Button size="sm" onClick={() => navigate('/app/applications/new')}>
              <Plus /> 新增应用
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1 sm:max-w-[20rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 w-full pl-8 text-[12.5px]"
            placeholder="搜索应用名称"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
        <Select
          className="h-8 w-[7.5rem] text-[12.5px]"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="应用状态"
        >
          <option value="active">使用中</option>
          <option value="archived">已归档</option>
        </Select>
      </div>

      {listQuery.isError ? (
        <ErrorBlock message="应用列表加载失败" onRetry={() => listQuery.refetch()} />
      ) : listQuery.isLoading ? (
        <LoadingBlock rows={4} />
      ) : !apps.length ? (
        <EmptyState
          icon={<Boxes />}
          title="还没有应用"
          description="先创建应用，再为它绑定 App Store、Google Play 或华为市场条目。"
          action={
            canManage ? (
              <Button size="sm" onClick={() => navigate('/app/applications/new')}>
                <Plus /> 新增应用
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {apps.map((app) => (
            <Link
              key={app.id}
              to={`/app/applications/${app.id}`}
              className="group flex flex-col rounded-xl border bg-card p-5 shadow-card transition-colors hover:border-foreground/15 hover:shadow-popover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            >
              <div className="flex items-start gap-3">
                {app.iconUrl ? (
                  <img
                    src={app.iconUrl}
                    alt=""
                    className="size-11 shrink-0 rounded-lg border border-border/70 object-cover"
                  />
                ) : (
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-[15px] font-semibold text-muted-foreground">
                    {app.name.slice(0, 1)}
                  </div>
                )}
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="truncate text-[13.5px] font-semibold tracking-[-0.01em]">{app.name}</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                    {app.bundleId || app.packageName || '未填写包标识'}
                  </p>
                </div>
                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-muted-foreground" />
              </div>

              <div className="mt-4 grid grid-cols-3 divide-x divide-border/70 border-y border-border/70 py-2.5 text-center">
                <Metric label="评论" value={String(app.reviewCount)} />
                <Metric label="近 7 天" value={String(app.newReviews7d)} />
                <Metric label="绑定市场" value={`${app.enabledStoreAppCount}/${app.storeAppCount}`} />
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 text-[11.5px] text-muted-foreground">
                <span className="flex items-center gap-1.5" title="官方评分为商店公开页评分，样本评分为已采集评论的平均分">
                  {app.officialRating != null ? (
                    <>
                      <StarRating rating={app.officialRating} size={11} />
                      <span className="tabular-nums text-foreground/90">{app.officialRating.toFixed(1)}</span>
                      <span>官方{app.officialRatingCount ? ` · ${formatCount(app.officialRatingCount)}评分` : ''}</span>
                    </>
                  ) : app.averageRating != null ? (
                    <>
                      <StarRating rating={app.averageRating} size={11} />
                      <span className="tabular-nums text-foreground/90">{app.averageRating.toFixed(1)}</span>
                      <span>样本</span>
                    </>
                  ) : (
                    '暂无评分'
                  )}
                </span>
                <span className="flex items-center gap-1.5">
                  {app.status === 'archived' ? <Badge tone="muted">已归档</Badge> : null}
                  <span>{app.lastSyncedAt ? `同步于 ${formatRelative(app.lastSyncedAt)}` : '尚未同步'}</span>
                </span>
              </div>
            </Link>
          ))}

          {canManage ? (
            <button
              type="button"
              onClick={() => navigate('/app/applications/new')}
              className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-transparent p-5 py-8 text-center text-muted-foreground transition-colors hover:border-foreground/25 hover:bg-muted/40 hover:text-foreground"
            >
              <span className="flex size-9 items-center justify-center rounded-full border border-border/70 bg-card">
                <Plus className="size-4" />
              </span>
              <span className="text-[13px] font-medium">新建应用</span>
              <span className="text-[11px] text-muted-foreground">绑定商店条目后开始采集评论</span>
            </button>
          ) : null}
        </div>
      )}

      {!listQuery.isLoading && apps.length ? (
        <p className="mt-4 text-[11.5px] text-muted-foreground">共 {listQuery.data?.total ?? apps.length} 个应用</p>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[17px] font-semibold leading-tight tracking-[-0.01em] tabular-nums">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}
