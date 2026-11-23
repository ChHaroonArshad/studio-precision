"use client";

import { ClipboardCheck, CreditCard, Plus, ScanLine } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { studioEase, studioMotion } from "@/lib/motion";

const actions = [
  { label: "Add member", detail: "Create a member profile", icon: Plus },
  { label: "Check in", detail: "Open the attendance desk", icon: ScanLine },
  { label: "Record payment", detail: "Add a manual payment", icon: CreditCard },
  { label: "Assign plan", detail: "Start a membership", icon: ClipboardCheck },
] as const;

export function QuickActions() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <section aria-labelledby="quick-actions-heading">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <p className="type-label text-sage-deep">Daily operations</p>
          <h2 className="type-section-title mt-1" id="quick-actions-heading">
            Quick actions
          </h2>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <motion.button
              className="motion-control group flex min-h-24 items-center gap-4 rounded-md border border-border/90 bg-surface-raised p-4 text-left shadow-soft transition-[border-color,box-shadow] hover:border-sage hover:shadow-lifted"
              initial={false}
              key={action.label}
              transition={{ duration: studioMotion.control, ease: studioEase }}
              type="button"
              whileHover={prefersReducedMotion ? undefined : { y: -4 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.985, y: -1 }}
            >
              <span className="motion-control flex size-10 shrink-0 items-center justify-center rounded-md bg-sage-soft text-sage-deep transition-[transform,background-color,color] group-hover:-translate-y-0.5 group-hover:rotate-3 group-hover:bg-sage-deep group-hover:text-white">
                <Icon aria-hidden="true" className="size-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="type-card-title block text-foreground">{action.label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{action.detail}</span>
              </span>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}
