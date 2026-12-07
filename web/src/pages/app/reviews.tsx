import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, MessageSquare, Search, SlidersHorizontal, X } from 'lucide-react';
import { useActiveWorkspace } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import {
  bulkUpdateReviewStatus,
  exportReviews,
  fetchReviewCountries,
  fetchReviews,
  updateReviewStatus,
} from '@/lib/api/reviews';
import { fetchApplications } from '@/lib/api/applications';
import type { Review, ReviewSentiment, ReviewStatus, ReviewTopic } from '@/types/api';
import { PageHeader, LoadingBlock, ErrorBlock } from '@/components/common/page';
import { StoreBadge } from '@/components/common/status';
import { Badge } from '@/components/ui/badge';
import { ReviewStatusSelect } from '@/components/common/review-status';
import { REVIEW_STATUS_LABELS } from '@/components/common/status';
import { SentimentBadge, TopicChips } from '@/components/common/sentiment';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { StarRating } from '@/components/ui/star-rating';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDate, formatRelative } from '@/lib/utils';

const PAGE_SIZE = 20;

const SORT_OPTIONS = [
  { value: 'newest', label: '最新评论' },
  { value: 'oldest', label: '最早评论' },
  { value: 'rating_desc', label: '评分从高到低' },
  { value: 'rating_asc', label: '评分从低到高' },
  { value: 'updated', label: '最近更新' },
];


export function ReviewsPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<ReviewStatus>('resolved');

  const filters = useMemo(
    () => ({
      keyword: params.get('keyword') ?? undefined,
      status: (params.get('status') as ReviewStatus | null) ?? undefined,
      rating: params.get('rating') ? Number(params.get('rating')) : undefined,
      storeType: params.get('storeType') ?? undefined,
      country: params.get('country') ?? undefined,
      sentiment: (params.get('sentiment') as ReviewSentiment | null) ?? undefined,
      topic: (params.get('topic') as ReviewTopic | null) ?? undefined,
      applicationId: params.get('applicationId') ?? undefined,
      sort: (params.get('sort') as 'newest' | 'oldest' | 'rating_desc' | 'rating_asc' | 'updated' | null) ?? 'newest',
      page: Number(params.get('page') ?? 1) || 1,
      pageSize: PAGE_SIZE,
    }),
    [params],
  );

  const listQuery = useQuery({
    queryKey: qk.reviews(workspaceId ?? '', filters),
    queryFn: () => fetchReviews(filters, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const appsQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchApplications({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const countriesQuery = useQuery({
    queryKey: ['review-countries', workspaceId],
    queryFn: () => fetchReviewCountries(workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReviewStatus }) =>
      updateReviewStatus(id, status, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '状态已更新');
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (error: unknown) => {
      toast.push('error', error instanceof Error ? error.message : '更新失败');
    },
  });

  const bulkMutation = useMutation({
    mutationFn: () => bulkUpdateReviewStatus(selected, bulkStatus, workspaceId as string),
    onSuccess: (result) => {
      const label = REVIEW_STATUS_LABELS[bulkStatus] ?? bulkStatus;
      toast.push(
        'success',
        result.missing.length
          ? `${result.updated} 条已标记为${label}，${result.missing.length} 条未找到`
          : `${result.updated} 条已标记为${label}`,
      );
      setSelected([]);
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (error: unknown) => {
      toast.push('error', error instanceof Error ? error.message : '批量更新失败');
    },
  });

  const exportMutation = useMutation({
    mutationFn: () => exportReviews(filters, workspaceId as string),
    onSuccess: ({ blob, filename }) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: (error: unknown) => {
      toast.push('error', error instanceof Error ? error.message : '导出失败');
    },
  });

  function patchFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    // 切页时保留 page，只有改筛选条件才回到第一页
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  }

  // 翻页或换筛选后清空勾选，避免误操作看不见的行。
  const itemIds = listQuery.data?.items.map((review) => review.id).join(',') ?? '';
  useEffect(() => {
    setSelected([]);
  }, [itemIds]);

  const total = listQuery.data?.total ?? 0;
  const page = filters.page;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <PageHeader
        title="评论"
        description="跨市场统一评论流，按应用、市场、国家、评分、状态与关键词筛选。"
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1 sm:max-w-[18rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 w-full pl-8 text-[12.5px]"
            placeholder="搜索标题 / 内容 / 作者"
            defaultValue={filters.keyword ?? ''}
            onKeyDown={(event) => {
              if (event.key === 'Enter') patchFilter('keyword', (event.target as HTMLInputElement).value.trim());
            }}
          />
        </div>

        <Select
          className="h-8 w-[8.5rem] text-[12.5px]"
          value={filters.applicationId ?? ''}
          onChange={(event) => patchFilter('applicationId', event.target.value)}
        >
          <option value="">全部应用</option>
          {appsQuery.data?.items.map((app) => (
            <option key={app.id} value={app.id}>
              {app.name}
            </option>
          ))}
        </Select>

        <Select className="h-8 w-[7.5rem] text-[12.5px]" value={filters.storeType ?? ''} onChange={(event) => patchFilter('storeType', event.target.value)}>
          <option value="">全部市场</option>
          <option value="apple">App Store</option>
          <option value="google">Google Play</option>
          <option value="huawei">华为应用市场</option>
          <option value="mock">演示商店</option>
        </Select>

        <Select
          className="h-8 w-[8rem] text-[12.5px]"
          value={filters.country ?? ''}
          onChange={(event) => patchFilter('country', event.target.value)}
        >
          <option value="">全部国家</option>
          {countriesQuery.data?.countries.map((item) => (
            <option key={item.countryCode} value={item.countryCode}>
              {item.countryCode}（{item.count}）
            </option>
          ))}
        </Select>

        <Select className="h-8 w-[7.5rem] text-[12.5px]" value={filters.rating ? String(filters.rating) : ''} onChange={(event) => patchFilter('rating', event.target.value)}>
          <option value="">全部评分</option>
          {[5, 4, 3, 2, 1].map((rating) => (
            <option key={rating} value={rating}>
              {rating} 星
            </option>
          ))}
        </Select>

        <Select
          className="h-8 w-[7.5rem] text-[12.5px]"
          value={filters.sentiment ?? ''}
          onChange={(event) => patchFilter('sentiment', event.target.value)}
        >
          <option value="">全部情感</option>
          <option value="negative">差评</option>
          <option value="neutral">中性</option>
          <option value="positive">好评</option>
        </Select>

        <Select className="h-8 w-[7.5rem] text-[12.5px]" value={filters.status ?? ''} onChange={(event) => patchFilter('status', event.target.value)}>
          <option value="">全部状态</option>
          <option value="unprocessed">待处理</option>
          <option value="processing">处理中</option>
          <option value="resolved">已解决</option>
          <option value="ignored">已忽略</option>
        </Select>

        <Select className="h-8 w-[8.5rem] text-[12.5px]" value={filters.sort} onChange={(event) => patchFilter('sort', event.target.value)}>
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>

        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-[12.5px]"
          loading={exportMutation.isPending}
          onClick={() => exportMutation.mutate()}
        >
          {exportMutation.isPending ? null : <Download className="h-3.5 w-3.5" />} 导出 CSV
        </Button>

        {params.toString() ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-[12.5px]"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> 重置
          </Button>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-card">
      {listQuery.isError ? (
        <ErrorBlock message="评论加载失败" onRetry={() => listQuery.refetch()} />
      ) : listQuery.isLoading ? (
        <div className="px-5 py-4">
          <LoadingBlock rows={8} />
        </div>
      ) : !listQuery.data?.items.length ? (
        <EmptyState
          icon={MessageSquare}
          title="没有符合条件的评论"
          description="试试放宽筛选条件，或确认市场绑定是否已开始采集。"
        />
      ) : (
        <>
          {selected.length ? (
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-5 py-2.5">
              <span className="text-[12.5px]">已选 {selected.length} 条</span>
              <Select
                className="h-7 w-[8.5rem] text-[12.5px]"
                value={bulkStatus}
                onChange={(event) => setBulkStatus(event.target.value as ReviewStatus)}
              >
                {(Object.keys(REVIEW_STATUS_LABELS) as ReviewStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {REVIEW_STATUS_LABELS[status]}
                  </option>
                ))}
              </Select>
              <Button size="xs" loading={bulkMutation.isPending} onClick={() => bulkMutation.mutate()}>
                批量标记
              </Button>
              <Button variant="ghost" size="xs" onClick={() => setSelected([])}>
                <X /> 清除选择
              </Button>
            </div>
          ) : null}

          <div className="overflow-x-auto">
              <Table>
                <THead>
                  <TR>
                    <TH className="w-8">
                      <input
                        type="checkbox"
                        aria-label="全选本页"
                        className="h-3.5 w-3.5 accent-foreground align-middle"
                        checked={Boolean(itemIds) && selected.length === listQuery.data.items.length}
                        onChange={(event) =>
                          setSelected(event.target.checked ? listQuery.data.items.map((review) => review.id) : [])
                        }
                      />
                    </TH>
                    <TH className="w-28">评分</TH>
                    <TH>评论</TH>
                    <TH className="hidden w-40 lg:table-cell">应用 / 市场</TH>
                    <TH className="hidden w-24 lg:table-cell">国家 / 版本</TH>
                    <TH className="w-24 sm:w-28">时间</TH>
                    <TH className="w-32">状态</TH>
                  </TR>
                </THead>
                <TBody>
                  {listQuery.data.items.map((review: Review) => (
                    <TR key={review.id} className="align-top">
                      <TD>
                        <input
                          type="checkbox"
                          aria-label="选择该评论"
                          className="h-3.5 w-3.5 accent-foreground align-middle"
                          checked={selected.includes(review.id)}
                          onChange={(event) =>
                            setSelected((current) =>
                              event.target.checked
                                ? [...current, review.id]
                                : current.filter((id) => id !== review.id),
                            )
                          }
                        />
                      </TD>
                      <TD>
                        <StarRating rating={review.rating} size={12} />
                      </TD>
                      <TD className="max-w-[420px]">
                        <Link to={`/app/reviews/${review.id}`} className="group block">
                          <p className="truncate text-[13px] font-medium group-hover:text-primary">
                            {review.title || '（无标题）'}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[12px] text-muted-foreground">{review.contentExcerpt}</p>
                          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span>{review.authorName ?? '匿名用户'}</span>
                            <SentimentBadge sentiment={review.sentiment} pendingLabel="待分析" />
                            <TopicChips topics={review.topics} max={2} />
                            {review.developerReply ? (
                              <Badge tone="success" dot>
                                已回复
                              </Badge>
                            ) : null}
                          </p>
                        </Link>
                      </TD>
                      <TD className="hidden lg:table-cell">
                        <p className="truncate text-[12px] font-medium">{review.application.name}</p>
                        <div className="mt-1">
                          <StoreBadge storeType={review.storeType} />
                        </div>
                      </TD>
                      <TD className="hidden text-[12px] text-muted-foreground lg:table-cell">
                        <p>{review.countryCode ?? '—'}</p>
                        <p className="mt-0.5">{review.appVersion ? `v${review.appVersion}` : '—'}</p>
                        {review.device ? <p className="mt-0.5 truncate">{review.device}</p> : null}
                      </TD>
                      <TD className="text-[12px] text-muted-foreground">
                        <p title={formatDate(review.sourceCreatedAt)}>{formatRelative(review.sourceCreatedAt)}</p>
                      </TD>
                      <TD>
                        <ReviewStatusSelect
                          value={review.internalStatus}
                          disabled={statusMutation.isPending}
                          onChange={(status) => statusMutation.mutate({ id: review.id, status })}
                        />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
          </div>

          <div className="flex items-center justify-between border-t border-border/80 px-5 py-2.5 text-[11.5px] text-muted-foreground">
            <span>
              第 {page} / {pageCount} 页 · 共 {total} 条
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => patchFilter('page', String(page - 1))}
              >
                上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => patchFilter('page', String(page + 1))}
              >
                下一页
              </Button>
            </div>
          </div>
        </>
      )}
      </div>

      <p className="mt-3 text-[11px] text-muted-foreground">
        评论内容来自商店官方接口，状态与备注仅在本系统内可见。
      </p>
    </div>
  );
}
