"use client";

import { CalendarDays } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { AnimatedValue } from "@/components/ui/animated-value";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { studioEase, studioMotion } from "@/lib/motion";
import { revenueData } from "@/lib/mock-data";

export function RevenueOverview() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <Card className="h-full overflow-hidden">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <p className="type-label text-sage-deep">Financial performance</p>
          <h2 className="type-section-title mt-1 text-foreground">Revenue movement</h2>
        </div>
        <button
          className="motion-control flex h-9 shrink-0 items-center gap-2 rounded-md border border-border bg-surface-raised px-3 text-xs font-semibold text-muted-foreground transition-[transform,border-color,color] hover:-translate-y-0.5 hover:border-sage hover:text-foreground active:translate-y-0"
          type="button"
        >
          <CalendarDays aria-hidden="true" className="size-4" />
          6 months
        </button>
      </CardHeader>
      <CardContent className="pt-4">
        <div className="mb-7 flex flex-wrap items-end gap-x-3 gap-y-1">
          <AnimatedValue className="text-4xl font-extrabold leading-none text-foreground">$48,200</AnimatedValue>
          <span className="pb-0.5 text-sm font-extrabold text-sage-deep">+12.6%</span>
          <span className="pb-0.5 text-sm text-muted-foreground">vs last month</span>
        </div>
        <p className="sr-only">
          Monthly revenue index rose from 42 in June to 86 in November, with a small decline in August.
        </p>
        <div aria-hidden="true" className="relative flex h-52 items-end gap-3 border-b border-border sm:gap-5">
          <span className="absolute inset-x-0 top-1/4 border-t border-dashed border-border/65" />
          <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-border/65" />
          <span className="absolute inset-x-0 top-3/4 border-t border-dashed border-border/65" />
          {revenueData.map((item, index) => (
            <div className="relative z-10 flex h-full min-w-0 flex-1 flex-col justify-end" key={item.month}>
              <motion.div
                className="motion-control group relative mx-auto w-full max-w-11 origin-bottom rounded-t-sm bg-sage-soft transition-colors hover:bg-sage"
                data-motion="revenue-bar"
                initial={prefersReducedMotion ? false : { opacity: 0.35, scaleY: 0.04 }}
                style={{ height: `${item.value}%` }}
                transition={{ duration: studioMotion.chart, delay: 0.08 + index * studioMotion.stagger, ease: studioEase }}
                viewport={{ once: true, amount: 0.25 }}
                whileInView={prefersReducedMotion ? undefined : { opacity: 1, scaleY: 1 }}
              >
                <span className="absolute -top-7 left-1/2 -translate-x-1/2 text-xs font-semibold text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                  {item.value}
                </span>
                {index === revenueData.length - 1 ? (
                  <span className="absolute inset-0 rounded-t-sm bg-sage-deep" />
                ) : null}
              </motion.div>
            </div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-6 gap-3 text-center text-xs font-medium text-muted-foreground sm:gap-5">
          {revenueData.map((item) => (
            <span key={item.month}>{item.month}</span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
