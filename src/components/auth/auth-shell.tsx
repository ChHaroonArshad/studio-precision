"use client";

import Image from "next/image";
import Link from "next/link";
import { Check, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand/brand-mark";
import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";

type AuthShellProps = {
  children: ReactNode;
  mode: "login" | "signup";
};

const shellContent = {
  login: {
    eyebrow: "Private studio operations",
    title: "A calmer way to run what matters.",
    body: "Return to the details that shape member experience, team rhythm and a healthy studio.",
    points: ["One considered workspace", "Designed for daily clarity", "Tenant-ready foundation"],
  },
  signup: {
    eyebrow: "Considered studio onboarding",
    title: "Build your next chapter with intention.",
    body: "Tell us about your studio. Access is reviewed before any workspace or privileged role is created.",
    points: ["Private onboarding review", "No automatic role assignment", "A workspace shaped around your studio"],
  },
} as const;

export function AuthShell({ children, mode }: AuthShellProps) {
  const prefersReducedMotion = useStudioReducedMotion();
  const content = shellContent[mode];
  const previewsAvailable = process.env.NODE_ENV === "development";

  return (
    <main className="min-h-dvh bg-background p-2 sm:p-3 lg:h-dvh lg:p-4">
      <div className="mx-auto grid min-h-[calc(100dvh-1rem)] max-w-[100rem] overflow-hidden rounded-lg border border-border/80 bg-surface-raised shadow-lifted sm:min-h-[calc(100dvh-1.5rem)] lg:h-full lg:min-h-0 lg:grid-cols-[minmax(26rem,0.9fr)_minmax(34rem,1.1fr)]">
        <motion.aside
          animate={prefersReducedMotion ? undefined : { opacity: [0.84, 1], x: [-14, 0] }}
          className="relative hidden min-h-full overflow-hidden bg-surface-strong lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:justify-between"
          initial={false}
          transition={{ duration: studioMotion.reveal, ease: studioEase }}
        >
          <motion.div
            animate={prefersReducedMotion ? undefined : { scale: [1.025, 1] }}
            className="absolute inset-0"
            initial={false}
            transition={{ duration: 1.1, ease: studioEase }}
          >
            <Image
              alt="A refined contemporary fitness studio"
              className="object-cover object-center opacity-60"
              fill
              priority
              sizes="(min-width: 1024px) 44vw, 0px"
              src="/images/studio-floor.webp"
            />
          </motion.div>
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(37,32,28,0.2)_0%,rgba(37,32,28,0.7)_56%,rgba(37,32,28,0.96)_100%)]" />

          <div className="relative z-10 flex items-center gap-3 px-8 py-8 xl:px-10">
            <span className="flex size-10 items-center justify-center border border-gold/70 bg-white/10 text-sm font-extrabold text-white backdrop-blur-sm">
              SP
            </span>
            <span>
              <span className="block font-display text-2xl leading-none text-white">Studio Precision</span>
              <span className="mt-1.5 block text-xs font-semibold text-white/68">Management Suite</span>
            </span>
          </div>

          <div className="relative z-10 px-8 pb-9 xl:px-10 xl:pb-11">
            <div className="mb-6 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.12em] text-gold-soft">
              <span className="h-px w-8 bg-gold" />
              {content.eyebrow}
            </div>
            <h1 className="max-w-xl font-display text-[clamp(3rem,4.5vw,5rem)] leading-[0.98] tracking-[-0.02em] text-white">
              {content.title}
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-white/72">{content.body}</p>
            <ul className="mt-8 grid gap-3 border-t border-white/15 pt-6 text-sm font-semibold text-white/82">
              {content.points.map((point) => (
                <li className="flex items-center gap-3" key={point}>
                  <span className="flex size-6 items-center justify-center rounded-full border border-gold/45 bg-gold/10 text-gold-soft">
                    <Check aria-hidden="true" className="size-3.5" />
                  </span>
                  {point}
                </li>
              ))}
            </ul>
          </div>
        </motion.aside>

        <motion.section
          animate={prefersReducedMotion ? undefined : { opacity: [0.82, 1], x: [16, 0] }}
          className="flex min-h-full flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto"
          initial={false}
          transition={{ delay: 0.08, duration: studioMotion.reveal, ease: studioEase }}
        >
          <header className="flex items-center justify-between border-b border-border/70 px-5 py-5 sm:px-8 lg:border-b-0 lg:px-10 lg:py-7 xl:px-14">
            {previewsAvailable ? (
              <Link aria-label="Studio Precision dashboard preview" className="rounded-sm lg:hidden" href="/">
                <BrandMark />
              </Link>
            ) : <div className="lg:hidden"><BrandMark /></div>}
            <span className="ml-auto hidden items-center gap-2 rounded-full border border-sage/25 bg-sage-soft/70 px-3 py-1.5 text-xs font-bold text-sage-deep sm:flex">
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              {mode === "signup" ? "Onboarding preview" : "Private access"}
            </span>
          </header>

          <div className="flex flex-1 items-center px-5 py-9 sm:px-8 sm:py-10 lg:px-10 lg:py-6 xl:px-14">
            <div className="mx-auto w-full max-w-[34rem]">{children}</div>
          </div>

          <footer className="flex flex-col gap-1 border-t border-border/70 px-5 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10 xl:px-14">
            <span>{mode === "signup" ? "Private onboarding preview" : "Studio Precision"}</span>
            {previewsAvailable ? <Link className="rounded-sm font-semibold underline-offset-4 hover:underline" href="/">Dashboard preview</Link> : null}
          </footer>
        </motion.section>
      </div>
    </main>
  );
}
