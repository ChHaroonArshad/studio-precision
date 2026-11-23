"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type RevealProps = {
  children: ReactNode;
  className?: string;
  delay?: number;
};

export function Reveal({ children, className, delay = 0 }: RevealProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.div
      className={cn(className)}
      data-motion="section-reveal"
      initial={false}
      transition={{ duration: studioMotion.reveal, delay, ease: studioEase }}
      viewport={{ once: true, amount: 0.08 }}
      whileInView={
        prefersReducedMotion
          ? undefined
          : { opacity: [0.78, 1], y: [14, 0] }
      }
    >
      {children}
    </motion.div>
  );
}
