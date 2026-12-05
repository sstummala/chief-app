import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * Button Component — Clinical Design System
 *
 * Variants:
 * - default: Deep sage primary, white text, no shadow
 * - outline: Border style, minimal background
 * - secondary: Light sage, primary text (for secondary actions)
 * - ghost: Hover state only, transparent default
 * - destructive: Warning color (clinical alerts only)
 * - link: Text-only with underline
 */

const buttonVariants = cva(
  [
    // Base styles: professional, clinical
    "group/button inline-flex shrink-0 items-center justify-center border font-medium text-sm whitespace-nowrap transition-colors outline-none select-none",
    // Disabled state
    "disabled:pointer-events-none disabled:opacity-50",
    // Focus ring
    "focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/50 focus-visible:ring-offset-1",
    // Active state (subtle, no translate)
    "active:opacity-90",
    // SVG sizing
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        // Primary: Deep sage, white text, bold action
        default:
          "bg-[var(--color-primary)] text-white border-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] shadow-sm hover:shadow-md dark:hover:bg-[color-mix(in_srgb,var(--color-primary)_90%,white)]",

        // Outline: Border style, minimal background
        outline:
          "border-[var(--color-border)] bg-transparent text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]",

        // Secondary: Light sage background, primary text
        secondary:
          "bg-[var(--color-primary-light)] text-[var(--color-primary)] border-[var(--color-primary-light)] hover:bg-[color-mix(in_srgb,var(--color-primary-light)_75%,var(--color-primary))]",

        // Ghost: No background, hover only
        ghost:
          "border-transparent text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]",

        // Destructive: Clinical warning only
        destructive:
          "bg-[var(--color-warning)] text-white border-[var(--color-warning)] hover:bg-[color-mix(in_srgb,var(--color-warning)_85%,black)]",

        // Link: Text-only
        link: "border-transparent text-[var(--color-primary)] underline-offset-4 hover:underline",
      },

      size: {
        default: "h-9 gap-2 px-4 rounded-[var(--radius-md)]",
        xs: "h-7 gap-1 px-2.5 text-xs rounded-[var(--radius-sm)] [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3 text-sm rounded-[var(--radius-sm)] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4 rounded-[var(--radius-md)]",
        icon: "size-9 rounded-[var(--radius-md)]",
        "icon-xs": "size-7 rounded-[var(--radius-sm)] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 rounded-[var(--radius-sm)]",
        "icon-lg": "size-10 rounded-[var(--radius-md)]",
      },
    },

    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
