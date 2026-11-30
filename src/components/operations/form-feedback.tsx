"use client";

import { ArrowRight, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function OperationNotice({ children, tone, className, ...props }: Pick<ComponentProps<"p">, "children" | "className" | "ref" | "tabIndex"> & {
  tone: "error" | "success";
}) {
  const success = tone === "success";
  const reduced = useReducedMotion();
  const Icon = success ? CircleCheck : CircleAlert;

  // MOTION: Bring new feedback into view with a short fade and lift while keeping its existing focus target.
  return <motion.p className={cn("relative min-w-0 rounded-xl border py-3 pr-3.5 pl-10 text-sm leading-relaxed font-semibold [overflow-wrap:anywhere]",
    success ? "border-sage/25 bg-sage-soft text-sage-deep" : "border-danger/25 bg-danger-soft text-danger", className)}
    role={success ? "status" : "alert"} initial={false} viewport={{ once: true }}
    transition={{ duration: studioMotion.control, ease: studioEase }}
    whileInView={reduced ? undefined : { opacity: [0.65, 1], y: [4, 0] }} {...props}>
    {children}<Icon aria-hidden="true" className="absolute top-3.5 left-3.5 size-4" />
  </motion.p>;
}

export function OperationSubmit({ pending, children }: { pending: boolean; children: string }) {
  const reduced = useReducedMotion();

  // MOTION: Lift the button slightly on hover and compress it on press. Keep pending and reduced-motion controls still.
  return <motion.span className="inline-flex" whileHover={pending || reduced ? undefined : { y: -1 }}
    whileTap={pending || reduced ? undefined : { scale: 0.98 }}
    transition={{ duration: studioMotion.fast, ease: studioEase }}>
    <Button disabled={pending} size="lg" type="submit">
      {pending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowRight aria-hidden="true" />}
      {pending ? "Saving…" : children}
    </Button>
  </motion.span>;
}
