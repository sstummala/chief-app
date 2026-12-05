import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

/**
 * Input Component — Clinical Design System
 *
 * Features:
 * - Subtle border in clinical grey
 * - White background
 * - Clear focus states
 * - Proper placeholder styling
 */

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        // Base sizing and spacing - proper alignment
        "h-9 w-full min-w-0 px-3 py-2 text-sm leading-snug",
        // Colors and borders
        "bg-[var(--color-surface)] border border-[var(--color-border)]",
        "text-[var(--color-text)] placeholder:text-[var(--color-text-soft)]",
        // Styling
        "rounded-[var(--radius-md)] transition-colors outline-none",
        // Focus state
        "focus-visible:border-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/30",
        // Disabled state
        "disabled:cursor-not-allowed disabled:bg-[var(--color-surface-soft)] disabled:text-[var(--color-text-muted)]",
        // Invalid/error state
        "aria-invalid:border-[var(--color-warning)] aria-invalid:ring-2 aria-invalid:ring-[var(--color-warning)]/20",
        // File input styling
        "file:inline-flex file:h-6 file:border-0 file:bg-[var(--color-primary)] file:text-white file:px-2.5 file:font-medium file:cursor-pointer",
        // Dark mode
        "dark:bg-[var(--color-surface)] dark:border-[var(--color-border)]",
        className
      )}
      {...props}
    />
  )
}

export { Input }
