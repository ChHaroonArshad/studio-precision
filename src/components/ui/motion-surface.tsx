"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";

import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";
import { cn } from "@/lib/utils";

type MotionSurfaceProps = {
  children: ReactNode;
  className?: string;
  press?: boolean;
};

export function MotionSurface({ children, className, press = false }: MotionSurfaceProps) {
  const prefersReducedMotion = useStudioReducedMotion();

  // MOTION: Give interactive operational cards a quiet lift and tactile press response; reduced-motion preference disables both.
  // The nested controls own keyboard focus, regardless of whether the press animation is enabled.
  return (
    <motion.div
      className={cn("motion-surface h-full rounded-lg", className)}
      data-motion="surface"
      initial={false}
      tabIndex={press ? -1 : undefined}
      transition={{ duration: studioMotion.control, ease: studioEase }}
      whileHover={prefersReducedMotion ? undefined : { y: -3 }}
      whileTap={prefersReducedMotion || !press ? undefined : { scale: 0.995, y: 0 }}
    >
      {children}
    </motion.div>
  );
}
