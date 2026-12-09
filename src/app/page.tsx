import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, CalendarDays, Dumbbell, Heart, ScanLine, ShieldCheck, UsersRound } from "lucide-react";

import { BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";

export const metadata: Metadata = {
  title: { absolute: "Studio Precision · Gym management software" },
  description: "Manage members, check-ins, classes, and training in one place. Studio Precision gives studio teams and members a workspace for the work they do.",
};

const features = [
  { icon: ScanLine, title: "Keep the front desk moving", detail: "Find a member, check them in, and review their membership dates and renewals from the same workspace." },
  { icon: CalendarDays, title: "Make class planning easier", detail: "Publish classes, manage capacity and waitlists, and give members a place to book their own sessions." },
  { icon: Dumbbell, title: "Connect the training floor", detail: "Build workout templates, assign sessions, and review completed sets with the members you coach." },
];

const roles = [
  { icon: UsersRound, title: "Gym Admins", detail: "Run the studio day to day. Manage members, plans, trainers, class rosters, and manual billing records." },
  { icon: Dumbbell, title: "Trainers", detail: "See your assigned members, build workouts, and follow their training progress." },
  { icon: Heart, title: "Members", detail: "Check your membership dates, book classes, and log your workouts." },
  { icon: ShieldCheck, title: "Platform operators", detail: "Set up studios and review platform activity through a separate workspace secured with multi-factor authentication." },
];

const frame = "mx-auto w-full max-w-[90rem] px-5 sm:px-9 lg:px-14 xl:px-16";
const editorial = "font-display font-normal tracking-[-0.025em]";

function SignIn({ className }: { className?: string }) {
  return <Button asChild size="lg" className={className}>
    <Link href="/login" prefetch={false}>Sign in <ArrowUpRight aria-hidden="true" /></Link>
  </Button>;
}

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-surface text-foreground">
      <a className="sr-only z-50 focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-md focus:bg-surface-raised focus:px-4 focus:py-3" href="#landing-main">Skip to content</a>
      <header className="border-b border-border/85">
        <div className={`${frame} grid min-h-20 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]`}>
          <BrandMark className="min-w-0 gap-2.5 sm:gap-3.5 [&>span:last-child>span:first-child]:text-xl sm:[&>span:last-child>span:first-child]:text-[1.45rem]" />
          <nav aria-label="Product" className="hidden items-center gap-7 text-sm font-bold text-muted-foreground md:flex">
            <a className="rounded-sm px-1 py-3 underline-offset-4 hover:text-foreground hover:underline" href="#product">Features</a>
            <a className="rounded-sm px-1 py-3 underline-offset-4 hover:text-foreground hover:underline" href="#workspaces">Workspaces</a>
          </nav>
          <SignIn className="justify-self-end px-3.5 sm:px-5" />
        </div>
      </header>

      <main id="landing-main" tabIndex={-1}>
        <section className={`${frame} grid items-center gap-9 pt-10 pb-12 sm:gap-11 sm:pt-14 sm:pb-16 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12 lg:pt-16 lg:pb-20 xl:gap-16`} aria-labelledby="landing-title">
          <div className="min-w-0">
            <p className="flex items-center gap-3 text-xs font-extrabold tracking-[0.17em] text-sage-deep uppercase"><span aria-hidden="true" className="h-px w-7 bg-gold" />Gym management software</p>
            <h1 className={`${editorial} mt-5 text-[clamp(3.6rem,8.3vw,6rem)] leading-[0.94] lg:text-[clamp(4.1rem,6.55vw,6rem)]`} id="landing-title">
              A better way to<br className="hidden min-[365px]:block" /> <em className="text-sage-deep">run your studio.</em>
            </h1>
            <p className="mt-6 max-w-[33rem] text-base leading-relaxed text-muted-foreground sm:mt-7 sm:text-[1.075rem]">
              Manage memberships, check-ins, classes, and training in one place. Give your team and members a workspace built around what they do.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-8">
              <SignIn className="h-12 min-h-12 px-5" />
              <a className="inline-flex min-h-12 items-center gap-2 rounded-md px-3 text-sm font-extrabold text-sage-deep underline-offset-4 hover:underline sm:px-4" href="#product">
                Explore features <ArrowDownRight aria-hidden="true" className="size-4" />
              </a>
            </div>
            <p className="mt-5 text-sm font-semibold text-muted-foreground">Sign in with the account your studio provided.</p>
          </div>

          <div className="relative min-w-0 rounded-[1.3rem] border border-[#cdbc9e] bg-[#eee6d9] p-2.5 shadow-[0_20px_55px_#33291817] sm:p-3.5">
            <div className="relative aspect-[1.20] overflow-hidden rounded-[0.8rem] bg-[#e4d7c6] sm:aspect-[1.48] lg:aspect-[1.16]">
              <Image src="/images/studio-floor.webp" alt="Illustration of a sunlit strength studio with a training bench, free weights, and a cable station" fill preload unoptimized
                className="object-cover object-[76%_center] sm:object-[74%_center]" />
            </div>
          </div>
        </section>

        <section aria-labelledby="product-heading" className="scroll-mt-6 border-y border-border bg-[#f3efe6]" id="product">
          <div className={`${frame} py-12 sm:py-16 lg:py-20`}>
            {/* MOTION: Reveal product details on entry without delaying keyboard access or the hero image. */}
            <Reveal>
              <h2 className={`${editorial} max-w-3xl text-[clamp(2.7rem,6vw,4.4rem)] leading-[0.98]`} id="product-heading">One place for the daily work.</h2>
              <div className="mt-7 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:mt-9 md:grid-cols-3">
                {features.map(({ icon: Icon, title, detail }) => <div key={title} className="min-w-0 bg-surface-raised p-5 sm:p-7">
                  <span className="grid size-10 place-items-center rounded-lg bg-sage-soft text-sage-deep"><Icon aria-hidden="true" className="size-5" /></span>
                  <h3 className="mt-4 text-lg leading-snug font-extrabold tracking-tight">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</p>
                </div>)}
              </div>
            </Reveal>
          </div>
        </section>

        <section aria-labelledby="workspaces-heading" className="scroll-mt-6 border-y border-[#253c30] bg-[#283d33] text-[#fffdf6]" id="workspaces">
          <div className={`${frame} py-12 sm:py-16 lg:py-20`}>
            {/* MOTION: The workspace overview shares the reduced-motion-aware reveal used by product features. */}
            <Reveal>
              <div className="grid gap-3 lg:grid-cols-[1fr_minmax(0,24rem)] lg:items-end lg:gap-8">
                <h2 className={`${editorial} text-[clamp(2.7rem,6vw,4.4rem)] leading-[0.98]`} id="workspaces-heading">A workspace for each role.</h2>
                <p className="max-w-lg text-sm leading-relaxed text-[#e3e8e0] sm:text-base">Each person signs in to the tools and gym records their role permits.</p>
              </div>
              <div className="mt-7 grid grid-cols-1 gap-3 sm:mt-9 sm:grid-cols-2 lg:grid-cols-4">
                {roles.map(({ icon: Icon, title, detail }) => <div key={title} className="min-w-0 rounded-xl border border-[#66766b] bg-[#31483b] p-5 sm:p-6">
                  <Icon aria-hidden="true" className="size-5 text-[#e4c992]" />
                  <h3 className="mt-4 text-base font-extrabold">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#e3e8e0]">{detail}</p>
                </div>)}
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface-raised">
        <div className={`${frame} flex flex-wrap items-center justify-between gap-5 py-6 sm:py-8`}>
          <BrandMark />
          <SignIn className="px-4" />
        </div>
      </footer>
    </div>
  );
}
