import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * 抽屉式分段选择器（单选）：轨道底色 + 选中项白卡片。
 * 表单里的「市场」「渠道类型」这类二选一/四选一都用它，避免各页自己拼按钮导致直角、尺寸不一。
 */
export function SegmentedGroup({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      role="group"
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border border-border/70 bg-muted p-1",
        className
      )}
    >
      {children}
    </div>
  )
}

export function SegmentedItem({
  active,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "rounded-[5px] px-2.5 py-1 text-[12px] font-medium leading-4 text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/10 disabled:pointer-events-none disabled:opacity-50",
        active && "bg-card text-foreground shadow-subtle dark:bg-foreground/[0.12] dark:shadow-none",
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}

/** 多选标签（应用、渠道这类多选筛选项） */
export function ToggleChip({
  active,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-7 items-center rounded-full border px-2.5 text-[11.5px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/10",
        active
          ? "border-primary/35 bg-primary/10 text-primary"
          : "border-border/80 text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground",
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}
