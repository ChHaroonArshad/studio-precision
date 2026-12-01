"use client";

import { ArrowUpRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import type { ReactNode } from "react";

import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

const MotionLink = motion.create(Link);

export function WorkspaceLink({ href, title, description, icon, gold }: {
  href: string;
  title: string;
  description: string;
  icon: ReactNode;
  gold?: boolean;
}) {
  const reduced = useReducedMotion();

  // MOTION: Give each destination a slight lift on hover and settle it on press. The focus outline stays visible and reduced motion skips the movement.
  return (
    <MotionLink href={href} prefetch={false} className="group grid h-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3.5 rounded-2xl border border-border bg-surface-raised p-4 shadow-soft transition-colors hover:border-sage focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sage-deep sm:gap-4 sm:p-5 lg:p-6"
      initial={false} whileHover={reduced ? undefined : { y: -3 }} whileTap={reduced ? undefined : { scale: 0.99 }}
      transition={{ duration: studioMotion.control, ease: studioEase }}>
      <span aria-hidden="true" className={cn("grid size-10 shrink-0 place-items-center rounded-xl bg-sage-soft text-sage-deep sm:size-12 [&_svg]:size-5", gold && "bg-gold-soft text-gold-deep")}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-base font-extrabold tracking-tight text-foreground sm:text-lg">{title}</span>
        <span className="mt-1 block max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</span>
      </span>
      <span aria-hidden="true" className="grid size-7 place-items-center rounded-full border border-border bg-surface text-sage-deep transition-colors group-hover:border-sage group-hover:bg-sage-soft group-focus-visible:border-sage group-focus-visible:bg-sage-soft sm:size-8">
        <ArrowUpRight className="size-3.5 sm:size-4" />
      </span>
    </MotionLink>
  );
}
