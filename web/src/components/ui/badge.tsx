import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-[3px] text-[11px] font-medium leading-4 transition-colors focus:outline-none [&_svg]:size-3",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground",
        outline: "border-border text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger" | "muted"

const badgeTones: Record<BadgeTone, string> = {
  neutral: "border-border bg-card text-foreground/80",
  primary: "border-foreground/10 bg-foreground/[0.06] text-foreground",
  success: "border-emerald-600/15 bg-emerald-500/[0.08] text-emerald-700",
  warning: "border-amber-600/15 bg-amber-500/[0.10] text-amber-700",
  danger: "border-red-600/15 bg-red-500/[0.08] text-red-700",
  muted: "border-transparent bg-muted text-muted-foreground",
}

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  tone?: BadgeTone
  /** 左侧小圆点，用于状态标记 */
  dot?: boolean
}

function Badge({ className, variant, tone, dot, children, ...props }: BadgeProps) {
  return (
    <div
      className={cn(badgeVariants({ variant }), tone ? badgeTones[tone] : null, className)}
      {...props}
    >
      {dot ? <span className="size-1.5 rounded-full bg-current opacity-80" /> : null}
      {children}
    </div>
  )
}

export { Badge, badgeVariants }
