"use client";

import { Info } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";
import { cn } from "@/lib/utils";

export function AuthFormNotice({ className, error, message }: { className?: string; error?: boolean; message?: string }) {
  const prefersReducedMotion = useStudioReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {message ? (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className={cn("flex gap-3 rounded-md border p-4 text-sm leading-6 text-foreground",
            error ? "border-danger/30 bg-danger-soft" : "border-gold/30 bg-gold-soft/55", className)}
          exit={prefersReducedMotion ? undefined : { opacity: 0 }}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          role={error ? "alert" : "status"}
          transition={{ duration: prefersReducedMotion ? 0 : studioMotion.control, ease: studioEase }}
        >
          <Info aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", error ? "text-danger" : "text-gold-deep")} />
          <span>{message}</span>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
