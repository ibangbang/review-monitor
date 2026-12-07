import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const labelVariants = cva(
  "block text-[12.5px] font-medium leading-4 text-foreground peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
)

type LabelProps = React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> &
  VariantProps<typeof labelVariants> & {
    /** 右侧的辅助说明，例如「从 @BotFather 获取」 */
    hint?: React.ReactNode
  }

const Label = React.forwardRef<React.ElementRef<typeof LabelPrimitive.Root>, LabelProps>(
  ({ className, hint, children, ...props }, ref) => {
    if (!hint) {
      return (
        <LabelPrimitive.Root ref={ref} className={cn(labelVariants(), "mb-1.5", className)} {...props}>
          {children}
        </LabelPrimitive.Root>
      )
    }

    return (
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <LabelPrimitive.Root ref={ref} className={cn(labelVariants(), className)} {...props}>
          {children}
        </LabelPrimitive.Root>
        <span className="shrink-0 text-[11.5px] font-normal text-muted-foreground">{hint}</span>
      </div>
    )
  }
)
Label.displayName = LabelPrimitive.Root.displayName

function FieldError({ message, children }: { message?: string; children?: React.ReactNode }) {
  const content = message ?? children
  if (!content) return null
  return <p className="mt-1 text-[11.5px] leading-4 text-destructive">{content}</p>
}

export { Label, FieldError }
