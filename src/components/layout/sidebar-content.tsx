"use client";

import Link from "next/link";
import { Building2, ChevronsUpDown, Crown } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { BrandMark } from "@/components/brand/brand-mark";
import { gymAdminNavigation } from "@/config/navigation";
import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type SidebarContentProps = {
  className?: string;
};

export function SidebarContent({ className }: SidebarContentProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className={cn("flex h-full flex-col bg-[#ece8de]", className)}>
      <div className="flex h-[4.75rem] items-center border-b border-border/80 px-5">
        <BrandMark />
      </div>

      <div className="px-4 pt-4">
        <motion.button
          aria-label="Current gym: Atelier House, Downtown"
          className="motion-control group flex w-full items-center gap-3 rounded-md border border-border-strong/80 bg-surface-raised p-3 text-left shadow-sm transition-[border-color,box-shadow] hover:border-sage hover:shadow-soft"
          initial={false}
          transition={{ duration: studioMotion.control, ease: studioEase }}
          type="button"
          whileHover={prefersReducedMotion ? undefined : { y: -2 }}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.99, y: 0 }}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-sage-deep text-white">
            <Building2 aria-hidden="true" className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-foreground">Atelier House</span>
            <span className="block truncate text-xs text-muted-foreground">Downtown studio</span>
          </span>
          <ChevronsUpDown aria-hidden="true" className="motion-control size-4 text-muted transition-transform group-hover:translate-y-0.5" />
        </motion.button>
      </div>

      <nav aria-label="Gym administration" className="studio-scrollbar flex-1 overflow-y-auto px-3 py-4">
        {gymAdminNavigation.map((group) => (
          <div className="mb-4" key={group.label}>
            <p className="mb-1.5 px-3 text-xs font-bold text-muted">{group.label}</p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const classes = cn(
                  "motion-control relative flex min-h-10 w-full items-center gap-3 overflow-hidden rounded-md px-3 text-sm font-semibold transition-[background-color,color,transform] [&_svg]:transition-transform [&_svg]:duration-[var(--motion-control)]",
                  item.active
                    ? "bg-surface-raised text-foreground shadow-sm"
                    : "text-muted-foreground",
                  item.disabled && "cursor-default opacity-55",
                );

                return (
                  <li key={item.label}>
                    {item.disabled ? (
                      <span aria-disabled="true" className={classes} title="Planned for a later phase">
                        <Icon aria-hidden="true" className="size-[18px]" />
                        <span>{item.label}</span>
                        <span className="ml-auto text-xs font-semibold text-muted">Later</span>
                      </span>
                    ) : (
                      <motion.div
                        initial={false}
                        transition={{ duration: studioMotion.control, ease: studioEase }}
                        whileHover={prefersReducedMotion ? undefined : { x: 2 }}
                        whileTap={prefersReducedMotion ? undefined : { scale: 0.99 }}
                      >
                        <Link
                          aria-current={item.active ? "page" : undefined}
                          className={cn(classes, "hover:bg-surface/70 hover:text-foreground hover:[&_svg]:translate-x-0.5")}
                          href={item.href}
                        >
                          {item.active ? (
                            <motion.span
                              className="absolute inset-y-2 left-0 w-0.5 bg-sage-deep"
                              layoutId="sidebar-active-indicator"
                              transition={{ duration: studioMotion.control, ease: studioEase }}
                            />
                          ) : null}
                          <Icon aria-hidden="true" className="relative z-10 size-[18px]" />
                          <span className="relative z-10">{item.label}</span>
                        </Link>
                      </motion.div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-border/80 px-4 py-4">
        <div className="flex items-center gap-3 px-1">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-gold/25 bg-gold-soft text-gold-deep">
            <Crown aria-hidden="true" className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-foreground">Studio preview</span>
            <span className="block text-xs text-muted-foreground">Foundation phase</span>
          </span>
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-border">
          <motion.div
            className="h-full w-2/3 origin-left rounded-full bg-gold"
            initial={prefersReducedMotion ? false : { scaleX: 0 }}
            transition={{ delay: 0.16, duration: studioMotion.reveal, ease: studioEase }}
            whileInView={{ scaleX: 1 }}
          />
        </div>
      </div>
    </div>
  );
}
