"use client";

import { motion, type HTMLMotionProps } from "motion/react";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";
import { cn } from "@/lib/utils";

type AuthActionButtonProps = Omit<HTMLMotionProps<"button">, "children"> & {
  children: ReactNode;
  variant?: "primary" | "secondary";
};

export function AuthActionButton({ children, className, disabled, variant = "primary", ...props }: AuthActionButtonProps) {
  const prefersReducedMotion = useStudioReducedMotion();
  const animate = !prefersReducedMotion && !disabled;

  // MOTION: Keep sign-in and sign-out feedback still while submission disables the control.
  return (
    <motion.button
      className={cn(buttonVariants({ size: "lg", variant }), "h-12", className)}
      disabled={disabled}
      initial={false}
      tabIndex={0}
      transition={{ duration: studioMotion.control, ease: studioEase }}
      whileHover={animate ? { y: -2 } : undefined}
      whileTap={animate ? { scale: 0.985, y: 0 } : undefined}
      {...props}
    >
      {children}
    </motion.button>
  );
}
