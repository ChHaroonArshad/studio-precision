"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";

import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";

export function OperationReveal({ children, className, delay = 0 }: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduced = useStudioReducedMotion();

  // MOTION: Fade and lift operational sections after hydration, with a still first frame and reduced-motion support.
  return <motion.div className={className} data-motion="operational-reveal" initial={false}
    transition={{ duration: studioMotion.reveal, delay, ease: studioEase }} viewport={{ once: true, amount: 0.08 }}
    whileInView={reduced ? undefined : { opacity: [0.88, 1], y: [6, 0] }}>
    {children}
  </motion.div>;
}
