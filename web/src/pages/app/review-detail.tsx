import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, MessageSquare, Send, Star } from 'lucide-react';
import { useActiveWorkspace } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import { createReviewNote, fetchReview, replyToReview, updateReviewStatus } from '@/lib/api/reviews';
import type { ReviewStatus } from '@/types/api';
import { PageHeader, SectionCard, LoadingBlock, ErrorBlock } from '@/components/common/page';
import { SentimentBadge, TopicChips } from '@/components/common/sentiment';
import { StoreBadge } from '@/components/common/status';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { ReviewStatusSelect } from '@/components/common/review-status';
import { StarRating } from '@/components/ui/star-rating';
import { useToast } from '@/components/ui/toast';
import { cn, formatDate, formatRelative } from '@/lib/utils';

const EVENT_LABELS: Record<string, string> = {
  created: '采集入库',
  updated: '商店内容更新',
  status_changed: '状态变更',
  replied: '开发者回复',
  reply_updated: '商店回复更新',
  note_added: '添加备注',
};

/** 商店侧支持在线回复的市场；其它市场只能看，不能发。 */
const REPLY_CAPABLE: Record<string, string> = { apple: 'App Store', google: 'Google Play', mock: '演示商店' };

export function ReviewDetailPage() {
  const { reviewId = '' } = useParams();
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const toast = useToast();
  const queryClient = useQueryClient();
  const [noteDraft, setNoteDraft] = useState('');
  const [replyDraft, setReplyDraft] = useState('');

  const detailQuery = useQuery({
    queryKey: qk.review(workspaceId ?? '', reviewId),
    queryFn: () => fetchReview(reviewId, workspaceId as string),
    enabled: Boolean(workspaceId && reviewId),
  });

  const statusMutation = useMutation({
    mutationFn: (status: ReviewStatus) => updateReviewStatus(reviewId, status, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '状态已更新');
      queryClient.invalidateQueries({ queryKey: qk.review(workspaceId ?? '', reviewId) });
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const noteMutation = useMutation({
    mutationFn: (content: string) => createReviewNote(reviewId, content, workspaceId as string),
    onSuccess: () => {
      setNoteDraft('');
      toast.push('success', '备注已保存');
      queryClient.invalidateQueries({ queryKey: qk.review(workspaceId ?? '', reviewId) });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '保存失败'),
  });

  const replyMutation = useMutation({
    mutationFn: (body: string) => replyToReview(reviewId, body, workspaceId as string),
    onSuccess: () => {
      setReplyDraft('');
      toast.push('success', '回复已发布到商店');
      queryClient.invalidateQueries({ queryKey: qk.review(workspaceId ?? '', reviewId) });
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '回复失败'),
  });

  if (detailQuery.isLoading) return <LoadingBlock rows={8} />;
  if (detailQuery.isError || !detailQuery.data) {
    return <ErrorBlock message="评论不存在或无权访问" onRetry={() => detailQuery.refetch()} />;
  }

  const review = detailQuery.data;

  return (
    <div>
      <PageHeader
        title={review.title || '（无标题评论）'}
        meta={`发表于 ${formatDate(review.sourceCreatedAt)} · 首次采集 ${formatRelative(review.firstSeenAt)}`}
        actions={
          <ReviewStatusSelect
            value={review.internalStatus}
            disabled={statusMutation.isPending}
            onChange={(status) => statusMutation.mutate(status)}
          />
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <SectionCard title="评论内容">
            <div className="flex items-center gap-3">
              <StarRating rating={review.rating} size={16} />
              <span className="text-[12px] text-muted-foreground">{review.rating} 星</span>
              <StoreBadge storeType={review.storeType} />
              {review.countryCode ? <span className="text-[12px] text-muted-foreground">{review.countryCode}</span> : null}
              {review.appVersion ? <span className="text-[12px] text-muted-foreground">v{review.appVersion}</span> : null}
            </div>
            <p className="mt-4 whitespace-pre-wrap text-[13px] leading-relaxed">{review.content || '（无正文）'}</p>
            <p className="mt-4 text-[12px] text-muted-foreground">
              {review.authorName ?? '匿名用户'}
              {review.languageCode ? ` · ${review.languageCode}` : ''}
            </p>
          </SectionCard>

          <SectionCard
            title="开发者回复"
            description={
              review.developerReply
                ? '回复已同步到商店，商店侧不支持修改或删除'
                : REPLY_CAPABLE[review.storeType]
                  ? `回复会直接发布到 ${REPLY_CAPABLE[review.storeType]}`
                  : '该商店暂不支持在线回复'
            }
          >
            {review.developerReply ? (
              <div className="rounded-md border border-emerald-500/25 bg-emerald-500/[0.06] p-3">
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  已回复 {review.developerReplyAt ? `· ${formatDate(review.developerReplyAt)}` : ''}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[12px] text-foreground/90">{review.developerReply}</p>
              </div>
            ) : REPLY_CAPABLE[review.storeType] ? (
              <div className="space-y-2">
                <Textarea
                  rows={4}
                  maxLength={5000}
                  placeholder="感谢反馈，我们会在下个版本修复这个问题…"
                  value={replyDraft}
                  onChange={(event) => setReplyDraft(event.target.value)}
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground">{replyDraft.length} / 5000</span>
                  <Button
                    size="sm"
                    loading={replyMutation.isPending}
                    disabled={!replyDraft.trim()}
                    onClick={() => {
                      if (window.confirm(`确认把这条回复发布到 ${REPLY_CAPABLE[review.storeType]}？发布后无法修改。`)) {
                        replyMutation.mutate(replyDraft.trim());
                      }
                    }}
                  >
                    <Send /> 发布到商店
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-muted-foreground">
                目前只支持 App Store 与 Google Play 的在线回复，其它市场的回复请到对应后台处理。
              </p>
            )}
          </SectionCard>

          <SectionCard
            title="内部备注"
            description="仅工作区成员可见，不会同步到商店"
            action={<span className="text-[12px] text-muted-foreground">{review.notes.length} 条</span>}
          >
            {review.notes.length ? (
              <ul className="space-y-3">
                {review.notes.map((note) => (
                  <li key={note.id} className=" bg-muted/40 px-3 py-2">
                    <p className="whitespace-pre-wrap text-[12px]">{note.content}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {note.author.displayName ?? '系统'} · {formatDate(note.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-muted-foreground">还没有备注，记录一下处理结论吧。</p>
            )}

            <div className="mt-4 space-y-2">
              <Textarea
                rows={3}
                placeholder="例如：已确认问题，将在 1.4.0 修复"
                value={noteDraft}
                maxLength={2000}
                onChange={(event) => setNoteDraft(event.target.value)}
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">{noteDraft.length} / 2000</span>
                <Button
                  size="sm"
                  disabled={!noteDraft.trim() || noteMutation.isPending}
                  onClick={() => noteMutation.mutate(noteDraft.trim())}
                >
                  <Send /> 保存备注
                </Button>
              </div>
            </div>
          </SectionCard>
        </div>

        <div className="flex flex-col gap-4">
          <SectionCard title="情感与主题">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <SentimentBadge sentiment={review.sentiment} pendingLabel="待分析" />
                {review.sentimentScore != null ? (
                  <span className="text-[11px] text-muted-foreground">
                    倾向值 {review.sentimentScore.toFixed(2)}
                  </span>
                ) : null}
              </div>
              {review.topics?.length ? (
                <TopicChips topics={review.topics} max={5} />
              ) : (
                <p className="text-[12px] text-muted-foreground">未识别到明确主题。</p>
              )}
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                由评论文本与星级自动判定，用来快速筛出需要回复的差评。
              </p>
            </div>
          </SectionCard>

          <SectionCard title="来源信息">
            <dl className="space-y-2.5 text-[12px]">
              <Row label="应用">
                <Link to={`/app/applications/${review.application.id}`} className="font-medium text-primary hover:underline">
                  {review.application.name}
                </Link>
              </Row>
              <Row label="商店标识">{review.storeApp.externalAppId}</Row>
              <Row label="外部评论 ID">
                <span className="break-all font-mono text-[11px]">{review.externalReviewId}</span>
              </Row>
              <Row label="应用版本">{review.appVersion ?? '—'}</Row>
              <Row label="设备">{review.device ?? '—'}</Row>
              <Row label="系统版本">{review.osVersion ?? '—'}</Row>
              <Row label="语言">{review.languageCode ?? '—'}</Row>
              <Row label="国家 / 地区">{review.countryCode ?? '—'}</Row>
              <Row label="最近同步">{formatDate(review.lastSyncedAt)}</Row>
              {review.storeApp.storeUrl ? (
                <Row label="商店链接">
                  <a
                    href={review.storeApp.storeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary hover:underline"
                  >
                    打开
                  </a>
                </Row>
              ) : null}
            </dl>
          </SectionCard>

          <SectionCard title="处理轨迹" action={<History className="h-3.5 w-3.5 text-muted-foreground" />}>
            {review.events.length ? (
              <ol className="relative space-y-3 border-l pl-4">
                {review.events.map((event) => (
                  <li key={event.id} className="relative">
                    <span className="absolute -left-[21px] top-1 h-1.5 w-1.5 rounded-full bg-primary" />
                    <p className="text-[12px] font-medium">{EVENT_LABELS[event.eventType] ?? event.eventType}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDate(event.createdAt)} · {event.source}
                    </p>
                    {event.eventType === 'status_changed' && event.newValues ? (
                      <p className={cn('mt-0.5 text-[11px] text-muted-foreground')}>
                        {String((event.oldValues as Record<string, unknown> | null)?.internalStatus ?? '—')} →{' '}
                        {String((event.newValues as Record<string, unknown>).internalStatus ?? '—')}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="flex items-center gap-1 text-[12px] text-muted-foreground">
                <MessageSquare className="h-3.5 w-3.5" /> 暂无事件记录
              </p>
            )}
          </SectionCard>

          <SectionCard title="评分提示">
            <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <Star className="h-3.5 w-3.5 text-star" /> 低星（1–2 星）评论会触发已配置的通知规则。
            </p>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right">{children}</dd>
    </div>
  );
}
