import { Badge } from '@/components/ui/badge';
import type { ReviewSentiment, ReviewTopic } from '@/types/api';
import { cn } from '@/lib/utils';

/**
 * 评论分析结果（情感 / 主题）的统一展示。
 * 文案与后端 `src/analysis/types.ts` 的 TOPIC_LABELS 保持一致，改后端分类要同步这里。
 */

export const SENTIMENT_LABELS: Record<ReviewSentiment, string> = {
  positive: '好评',
  neutral: '中性',
  negative: '差评',
};

export const SENTIMENT_TONES: Record<ReviewSentiment, 'success' | 'muted' | 'danger'> = {
  positive: 'success',
  neutral: 'muted',
  negative: 'danger',
};

export const TOPIC_LABELS: Record<ReviewTopic, string> = {
  bugs: '崩溃与报错',
  performance: '卡顿与性能',
  ui: '界面与设计',
  features: '功能需求',
  pricing: '价格与订阅',
  ads: '广告',
  support: '客服与售后',
  account: '账号与登录',
  content: '内容与数据',
  other: '其他',
};

export function SentimentBadge({
  sentiment,
  pendingLabel,
  className,
}: {
  sentiment: ReviewSentiment | null;
  /** 传入后，未分析时显示这行灰字（列表里用「待分析」）。 */
  pendingLabel?: string;
  className?: string;
}) {
  if (!sentiment) {
    return pendingLabel ? (
      <span className={cn('text-[11px] text-muted-foreground', className)}>{pendingLabel}</span>
    ) : null;
  }
  return (
    <Badge tone={SENTIMENT_TONES[sentiment]} dot className={className}>
      {SENTIMENT_LABELS[sentiment]}
    </Badge>
  );
}

export function TopicChips({
  topics,
  max = 2,
  className,
}: {
  topics: ReviewTopic[] | undefined;
  max?: number;
  className?: string;
}) {
  if (!topics?.length) return null;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      {topics.slice(0, max).map((topic) => (
        <Badge key={topic} tone="neutral">
          {TOPIC_LABELS[topic] ?? topic}
        </Badge>
      ))}
    </span>
  );
}
