import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "motion-control inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md border text-sm font-semibold transition-[transform,background-color,border-color,color,box-shadow] disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "border-sage-deep bg-sage-deep px-4 text-white shadow-sm hover:-translate-y-0.5 hover:bg-[#34463b] hover:shadow-lifted active:translate-y-0",
        secondary:
          "border-border-strong bg-surface-raised px-4 text-foreground hover:-translate-y-0.5 hover:border-sage hover:bg-sage-soft active:translate-y-0",
        ghost:
          "border-transparent bg-transparent px-3 text-muted-foreground hover:bg-surface-muted hover:text-foreground",
        icon:
          "size-10 min-h-10 border-border bg-surface p-0 text-muted-foreground hover:border-sage hover:bg-sage-soft hover:text-sage-deep",
      },
      size: {
        default: "h-10",
        sm: "h-9 min-h-9 px-3",
        lg: "h-11 min-h-11 px-5",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : "button";

  return (
    <Component
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
