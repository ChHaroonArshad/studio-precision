"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";

import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";
import { cn } from "@/lib/utils";

type FormRevealProps = {
  children: ReactNode;
  className?: string;
  order?: number;
};

export function FormReveal({ children, className, order = 0 }: FormRevealProps) {
  const prefersReducedMotion = useStudioReducedMotion();

  return (
    <motion.div
      animate={prefersReducedMotion ? undefined : { opacity: [0.66, 1], y: [8, 0] }}
      className={cn(className)}
      initial={false}
      transition={{ delay: 0.06 + order * studioMotion.stagger, duration: studioMotion.reveal, ease: studioEase }}
    >
      {children}
    </motion.div>
  );
}
