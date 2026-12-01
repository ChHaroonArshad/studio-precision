import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { OperationReveal } from "./reveal";

export function OperationHeader({ gym, title, detail, emblem, actions, headingId, compact = false }: {
  gym: string;
  title: string;
  detail: ReactNode;
  emblem: ReactNode;
  actions?: ReactNode;
  headingId?: string;
  compact?: boolean;
}) {
  return (
    <OperationReveal className="mt-4 sm:mt-5">
      <header className={cn("relative isolate overflow-hidden rounded-2xl border border-[#24392f] bg-[#293f35] px-5 text-white shadow-soft sm:px-7 lg:px-8", compact ? "py-3.5 sm:py-4" : "py-5 sm:py-6")}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,#557365_0%,transparent_65%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-36 -z-10 size-80 rounded-full border border-[#eddbad]/25 shadow-[0_0_0_32px_#eddbad0c,0_0_0_68px_#eddbad08]" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5 sm:gap-5">
            <div aria-hidden="true" className={cn("mt-1 grid shrink-0 place-items-center rounded-xl border border-[#edd7a4]/35 bg-[#f4e3bd]/10 text-[#f4e3bd] [&_svg]:size-5", compact ? "size-10 sm:size-11" : "size-11 sm:size-14 sm:[&_svg]:size-6")}>{emblem}</div>
            <div className="min-w-0">
              <p className="break-words text-[0.7rem] font-extrabold tracking-[0.13em] text-[#f3e2bd] uppercase">{gym}</p>
              <h1 className={cn("mt-1 font-sans leading-[1.13] font-bold tracking-[-0.035em] [overflow-wrap:anywhere]", compact ? "text-[clamp(1.45rem,3vw,2rem)]" : "text-[clamp(1.65rem,3.5vw,2.65rem)]")} id={headingId}>{title}</h1>
              <div className={cn("max-w-2xl text-sm leading-relaxed text-[#f3f0e9]", compact ? "mt-1" : "mt-2")}>{detail}</div>
            </div>
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      </header>
    </OperationReveal>
  );
}

export function PanelHeading({ title, detail, icon, id }: { title: string; detail?: string; icon: ReactNode; id?: string }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-sage-soft text-sage-deep [&_svg]:size-[18px]">{icon}</span>
      <div className="min-w-0">
        <h2 className="text-lg leading-snug font-bold tracking-tight text-foreground sm:text-xl" id={id}>{title}</h2>
        {detail ? <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{detail}</p> : null}
      </div>
    </div>
  );
}
