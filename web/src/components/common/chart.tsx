import { cn } from '@/lib/utils';

/** 统一的图表视觉规范：细网格、无轴线、弱化刻度、卡片式 tooltip。 */
// 用 CSS 变量而不是固定十六进制，亮/暗主题下自动换色
export const CHART_PRIMARY = 'hsl(var(--chart-1))';
export const CHART_ACCENT = 'hsl(var(--chart-2))';
export const CHART_MUTED = 'hsl(var(--chart-3))';

export const GRID_PROPS = {
  stroke: 'hsl(var(--border))',
  strokeDasharray: '4 4',
  vertical: false,
} as const;

export const AXIS_PROPS = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11, fill: 'hsl(var(--muted-foreground))' },
  tickMargin: 8,
} as const;

type TooltipPayload = {
  name?: string | number;
  value?: string | number | null;
  color?: string;
  dataKey?: string | number;
};

export function ChartTooltip({
  active,
  payload,
  label,
  labelPrefix = '',
  format,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string | number;
  labelPrefix?: string;
  format?: Record<string, (value: string | number) => string>;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[9rem] rounded-lg border border-border bg-popover px-3 py-2.5 text-xs shadow-popover">
      {label !== undefined ? (
        <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.05em] text-muted-foreground">
          {labelPrefix}
          {label}
        </p>
      ) : null}
      <ul className="space-y-1.5">
        {payload.map((item) => {
          const key = String(item.dataKey ?? item.name ?? '');
          const formatter = format?.[key];
          const value = item.value ?? '—';
          return (
            <li key={key} className="flex items-center justify-between gap-5">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color ?? CHART_PRIMARY }}
                />
                {item.name}
              </span>
              <span className={cn('font-medium tabular-nums text-foreground')}>
                {formatter && value !== '—' ? formatter(value as string | number) : value}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
