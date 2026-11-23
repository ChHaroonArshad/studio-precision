"use client";

import { motion, useReducedMotion } from "motion/react";

import { AnimatedValue } from "@/components/ui/animated-value";
import { studioEase, studioMotion } from "@/lib/motion";

export function AttendanceRing() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      aria-label="Attendance is at 72 percent of the weekday average"
      className="relative flex size-36 shrink-0 items-center justify-center"
      role="img"
    >
      <svg aria-hidden="true" className="absolute inset-0 size-full -rotate-90" viewBox="0 0 144 144">
        <circle cx="72" cy="72" fill="none" r="62" stroke="var(--surface-muted)" strokeWidth="14" />
        <motion.circle
          cx="72"
          cy="72"
          fill="none"
          initial={prefersReducedMotion ? false : { opacity: 0.45, pathLength: 0 }}
          r="62"
          stroke="var(--sage-deep)"
          strokeLinecap="round"
          strokeWidth="14"
          transition={{ duration: studioMotion.chart, delay: 0.08, ease: studioEase }}
          viewport={{ amount: 0.7, once: true }}
          whileInView={{ opacity: 1, pathLength: 0.72 }}
        />
      </svg>
      <div className="relative flex size-[7.25rem] flex-col items-center justify-center rounded-full bg-surface">
        <AnimatedValue className="text-4xl font-extrabold leading-none">72%</AnimatedValue>
        <span className="mt-1 text-xs text-muted-foreground">of average</span>
      </div>
    </div>
  );
}
