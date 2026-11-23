import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex min-h-6 items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold",
  {
    variants: {
      variant: {
        sage: "border-sage/25 bg-sage-soft text-sage-deep",
        gold: "border-gold/30 bg-gold-soft text-gold-deep",
        neutral: "border-border bg-surface-muted text-muted-foreground",
        danger: "border-danger/20 bg-danger-soft text-danger",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

type BadgeProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof badgeVariants>;

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
