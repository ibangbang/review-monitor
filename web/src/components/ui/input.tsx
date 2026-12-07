import * as React from "react"

import { cn } from "@/lib/utils"

const fieldBase =
  "w-full rounded-md border border-input bg-card text-[12.5px] text-foreground shadow-subtle transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 focus-visible:border-foreground/25 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/10 disabled:cursor-not-allowed disabled:opacity-50"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-8 px-2.5 py-1 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
          fieldBase,
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn("flex min-h-[76px] px-2.5 py-2 leading-5 file:border-0", fieldBase, className)}
    {...props}
  />
))
Textarea.displayName = "Textarea"

const chevron =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23737373' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 6.5 8 10.5 12 6.5'/%3E%3C/svg%3E\")"

/** 原生 select，保留 <option> 写法；新的表单优先用 shadcn 的 Select 组件 */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, style, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "flex h-8 cursor-pointer appearance-none py-1 pl-2.5 pr-7",
      fieldBase,
      className
    )}
    style={{
      backgroundImage: chevron,
      backgroundRepeat: "no-repeat",
      backgroundPosition: "right 0.55rem center",
      backgroundSize: "16px 16px",
      ...style,
    }}
    {...props}
  >
    {children}
  </select>
))
Select.displayName = "Select"
