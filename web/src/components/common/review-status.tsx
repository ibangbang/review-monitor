import { Select } from '@/components/ui/input';
import { REVIEW_STATUS_LABELS } from '@/components/common/status';
import type { ReviewStatus } from '@/types/api';
import { cn } from '@/lib/utils';

/** 评论状态的色值：列表里的状态 chip 与详情页的状态选择器共用一套。 */
export const STATUS_TONES: Record<ReviewStatus, string> = {
  unprocessed: 'bg-amber-500/[0.10] text-amber-700 dark:text-amber-300',
  processing: 'bg-foreground/[0.06] text-foreground',
  resolved: 'bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300',
  ignored: 'bg-muted text-muted-foreground',
};

/**
 * 评论状态下拉：外观与列表里的胶囊 chip 一致（按状态着色、无描边、无阴影）。
 * 列表和详情页都必须用它，避免两处状态控件长得不一样。
 */
export function ReviewStatusSelect({
  value,
  onChange,
  disabled,
  className,
}: {
  value: ReviewStatus;
  onChange: (status: ReviewStatus) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select
      className={cn(
        'h-7 w-[6.75rem] rounded-full border-transparent pl-2.5 pr-7 text-[11.5px] font-medium shadow-none transition-colors hover:border-transparent focus-visible:border-transparent focus-visible:ring-0',
        STATUS_TONES[value],
        className
      )}
      value={value}
      disabled={disabled}
      aria-label="评论状态"
      onChange={(event) => onChange(event.target.value as ReviewStatus)}
    >
      {(Object.keys(REVIEW_STATUS_LABELS) as ReviewStatus[]).map((status) => (
        <option key={status} value={status} className="bg-card text-foreground">
          {REVIEW_STATUS_LABELS[status]}
        </option>
      ))}
    </Select>
  );
}
