"use client";

import { animate, motion, useInView, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type AnimatedValueProps = {
  children: string;
  className?: string;
  delay?: number;
};

type ParsedValue = {
  decimals: number;
  prefix: string;
  suffix: string;
  value: number;
};

function parseValue(value: string): ParsedValue | null {
  const match = value.match(/^([^\d-]*)(-?[\d,.]+)(.*)$/);

  if (!match) return null;

  const numeric = match[2].replaceAll(",", "");
  const parsed = Number.parseFloat(numeric);

  if (!Number.isFinite(parsed)) return null;

  return {
    decimals: numeric.includes(".") ? numeric.split(".")[1].length : 0,
    prefix: match[1],
    suffix: match[3],
    value: parsed,
  };
}

function formatValue(value: number, parsed: ParsedValue) {
  const number = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: parsed.decimals,
    minimumFractionDigits: parsed.decimals,
  }).format(value);

  return `${parsed.prefix}${number}${parsed.suffix}`;
}

export function AnimatedValue({ children, className, delay = 0 }: AnimatedValueProps) {
  const prefersReducedMotion = useReducedMotion();
  const parsed = useMemo(() => parseValue(children), [children]);
  const elementRef = useRef<HTMLSpanElement>(null);
  const hasAnimated = useRef(false);
  const isInView = useInView(elementRef, { amount: 0.7, once: true });
  const value = useMotionValue(parsed?.value ?? 0);
  const [displayValue, setDisplayValue] = useState(children);

  useMotionValueEvent(value, "change", (latest) => {
    if (parsed) setDisplayValue(formatValue(latest, parsed));
  });

  useEffect(() => {
    if (!parsed || !isInView || hasAnimated.current || prefersReducedMotion) return;

    hasAnimated.current = true;
    let controls: ReturnType<typeof animate> | undefined;
    const frame = requestAnimationFrame(() => {
      value.jump(parsed.value * 0.88);
      controls = animate(value, parsed.value, {
        delay,
        duration: studioMotion.count,
        ease: studioEase,
      });
    });

    return () => {
      cancelAnimationFrame(frame);
      controls?.stop();
    };
  }, [delay, isInView, parsed, prefersReducedMotion, value]);

  return (
    <motion.span
      aria-label={children}
      className={cn("type-number relative block", className)}
      data-motion="metric-value"
      initial={false}
      ref={elementRef}
      transition={{ duration: studioMotion.reveal, delay, ease: studioEase }}
      viewport={{ once: true, amount: 0.7 }}
      whileInView={
        prefersReducedMotion
          ? undefined
          : { opacity: [0.35, 1], y: [8, 0] }
      }
    >
      <span aria-hidden="true" className="invisible block">{children}</span>
      <span aria-hidden="true" className="absolute inset-0">{prefersReducedMotion ? children : displayValue}</span>
    </motion.span>
  );
}
