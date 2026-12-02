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

export function AuthActionButton({ children, className, variant = "primary", ...props }: AuthActionButtonProps) {
  const prefersReducedMotion = useStudioReducedMotion();

  return (
    <motion.button
      className={cn(buttonVariants({ size: "lg", variant }), "h-12", className)}
      initial={false}
      tabIndex={0}
      transition={{ duration: studioMotion.control, ease: studioEase }}
      whileHover={prefersReducedMotion ? undefined : { y: -2 }}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.985, y: 0 }}
      {...props}
    >
      {children}
    </motion.button>
  );
}
