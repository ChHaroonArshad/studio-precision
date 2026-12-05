"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { studioEase, studioMotion } from "@/lib/motion";

export function OperationReveal({ children, className, delay = 0 }: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduced = useReducedMotion();

  // MOTION: Use a coordinated fade/lift/settle for sections and list items; content stays visible, and reduced-motion users get no movement.
  return <motion.div className={className} data-motion="operational-reveal" initial={false}
    transition={{ duration: studioMotion.reveal, delay, ease: studioEase }} viewport={{ once: true, amount: 0.08 }}
    whileInView={reduced ? undefined : { opacity: [0.68, 1], y: [16, 0], scale: [0.985, 1] }}>
    {children}
  </motion.div>;
}
