import { Apple, ArrowDownRight, Bell, ChartLine, CreditCard, LockKeyhole } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { GymContact } from "@/components/brand/gym-identity";
import type { WorkspaceBrand } from "@/lib/gyms/branding";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MemberDashboardMemberships } from "@/components/memberships/member-dashboard-memberships";
import { WorkspaceLink } from "@/components/portal/workspace-link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Reveal } from "@/components/ui/reveal";
import type { MemberDashboardData } from "@/lib/memberships/member-dashboard";
import { cn } from "@/lib/utils";

import { dashboardDefinitions, memberWorkspacePanels, type DashboardRole } from "./config";
import type { DashboardPanelData, DashboardPreview } from "./dashboard-data";
import { RoleDashboardShell } from "./dashboard-shell";

type DashboardProps =
  | { role: "trainer"; scope: string; firstName?: string; preview?: never; liveMembership?: never; liveAttendance?: never; liveWorkouts?: never }
  | { role: DashboardRole; scope: string; firstName?: string; preview: DashboardPreview; liveMembership?: never; liveAttendance?: never; liveWorkouts?: never }
  | { role: "member"; scope: string; identity?: WorkspaceBrand; firstName?: string; preview?: never; liveMembership: { data: MemberDashboardData; href: string; page: number }; liveAttendance: ReactNode; liveWorkouts: ReactNode };

const heroSurfaces: Record<DashboardRole, string> = {
  trainer: "bg-[#293b32]",
  member: "bg-[#304238]",
  "super-admin": "bg-[#302822]",
};

function DashboardHero({ role, scope, firstName, preview, liveMembership }: DashboardProps) {
  const definition = dashboardDefinitions[role];
  const label = role === "super-admin" ? "Platform overview" : firstName
    ? (role === "trainer" ? "Good to see you, " : "Welcome back, ") + firstName
    : "Welcome back";
  const FeatureIcon = definition.scopeIcon;

  return (
    <section
      aria-labelledby="role-heading"
      className={cn("relative isolate grid min-w-0 scroll-mt-20 gap-6 overflow-hidden rounded-xl border border-black/10 px-5 py-6 text-white shadow-soft sm:px-7 sm:py-8 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,0.48fr)] xl:items-end xl:px-9 xl:py-9", heroSurfaces[role])}
      id="overview"
      tabIndex={-1}
    >
      {role === "member" ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 hidden w-1/2 sm:block">
          <Image alt="" className="object-cover object-[75%_center]" fill sizes="(max-width: 767px) 0px, 600px" src="/images/studio-floor.webp" />
          <span className="absolute inset-0 bg-linear-to-r from-[#304238] via-[#304238]/60 to-[#1f3227]/45" />
        </div>
      ) : (
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/3 bg-[radial-gradient(ellipse_at_top_right,rgba(224,202,157,0.16),transparent_66%)]" />
      )}
      <div className="min-w-0">
        <p className="flex items-center gap-2.5 text-xs font-bold tracking-[0.14em] text-[#eee3cd] uppercase">
          <span aria-hidden="true" className="h-px w-5 shrink-0 bg-gold" /> {definition.title} dashboard
        </p>
        <h1 className="mt-3 max-w-[22ch] font-sans text-[clamp(1.85rem,4vw,3.4rem)] leading-[1.12] font-semibold tracking-[-0.035em] [overflow-wrap:anywhere]" id="role-heading">
          {label}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#f3f0e8] sm:text-base">{liveMembership ? "See your membership dates, upcoming renewals, and past terms." : definition.intro}</p>
      </div>
      <div className={cn("relative min-w-0 rounded-lg border border-white/20 p-4 sm:max-w-md sm:p-5", role === "super-admin" ? "bg-[#211b17]/75" : "bg-[#1e3028]/80")}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-bold tracking-[0.08em] text-[#eee3cd] uppercase">{liveMembership ? "Your gym" : definition.featureLabel}</p>
          <FeatureIcon aria-hidden="true" className="size-4 shrink-0 text-[#eee3cd]" />
        </div>
        <p className="mt-2 text-base leading-snug font-semibold text-white sm:text-lg [overflow-wrap:anywhere]">{liveMembership ? scope : preview?.feature.title ?? definition.featurePending}</p>
        {preview?.feature.detail ? <p className="mt-1 text-sm leading-relaxed text-[#f3f0e8]">{preview.feature.detail}</p> : null}
      </div>
    </section>
  );
}

function Metrics({ role, values }: { role: DashboardRole; values?: DashboardPreview["metrics"] }) {
  const definition = dashboardDefinitions[role];
  return (
    <section aria-labelledby="role-summary-title">
      <h2 className="mb-3 font-sans text-lg font-bold tracking-tight text-foreground" id="role-summary-title">{definition.summaryTitle}</h2>
      <dl className="grid gap-3 min-[480px]:grid-cols-3 xl:gap-4">
        {definition.metrics.map(({ label, period, icon: Icon }, index) => (
          <div className="min-w-0 rounded-lg border border-border/85 bg-surface-raised px-4 py-3.5 shadow-soft sm:px-5 sm:py-4" key={label}>
            <dt className="flex min-w-0 items-center justify-between gap-2 text-sm leading-snug font-bold text-muted-foreground">
              <span>{label}</span>
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", index === 2 ? "bg-gold-soft text-gold-deep" : "bg-sage-soft text-sage-deep")}>
                <Icon aria-hidden="true" className="size-4" />
              </span>
            </dt>
            <dd className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="type-number text-[1.65rem] leading-tight font-semibold text-foreground sm:text-[1.85rem]">
                {values?.[index] ?? <span aria-hidden="true">—</span>}
              </span>
              <span className="text-xs font-medium text-muted-foreground">{values ? period : "Data pending"}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

type SectionDefinition = (typeof dashboardDefinitions)[DashboardRole]["panels"][number];

function DashboardPanel({ panel, data }: { panel: SectionDefinition; data?: DashboardPanelData }) {
  const Icon = panel.icon;
  return (
    <section aria-labelledby={panel.id + "-heading"} className="h-full scroll-mt-20" id={panel.id} tabIndex={-1}>
      <Card className="h-full px-4 pt-4 pb-5 sm:px-5 sm:pt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-sage-deep">
              <Icon aria-hidden="true" className="size-4" />
            </span>
            <h2 className="font-sans text-[1.05rem] leading-tight font-bold text-foreground sm:text-lg" id={panel.id + "-heading"}>{panel.title}</h2>
          </div>
          {data?.caption ? <span className="text-xs font-semibold text-muted-foreground">{data.caption}</span> : null}
        </div>
        {panel.actions ? (
          <ul className="mt-3 divide-y divide-border/70">
            {panel.actions.map((action) => (
              <li key={action}>
                <button className="flex min-h-11 w-full cursor-not-allowed items-center justify-between gap-2 px-1 py-2 text-left text-sm font-semibold text-muted-foreground"
                  disabled type="button">
                  <span>{action}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-gold-deep">
                    <LockKeyhole aria-hidden="true" className="size-3" /> Preview
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : data?.rows ? (
          <ul className="mt-2 divide-y divide-border/75">
            {data.rows.map((row) => (
              <li className="flex min-h-[3.75rem] flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5" key={row.title}>
                {row.marker ? (
                  <span className="type-number flex min-w-10 items-center justify-center rounded-md bg-sage-soft px-1.5 py-2 text-xs font-bold text-sage-deep">{row.marker}</span>
                ) : <ArrowDownRight aria-hidden="true" className="ml-0.5 size-4 shrink-0 text-sage" />}
                <div className="min-w-[8rem] flex-1">
                  <p className="break-words text-sm leading-snug font-bold text-foreground">{row.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{row.subtitle}</p>
                </div>
                {row.tag ? <Badge className="ml-auto" variant={row.tone ?? "neutral"}>{row.tag}</Badge> : null}
              </li>
            ))}
          </ul>
        ) : data?.measures ? (
          <div className="mt-5 space-y-4">
            {data.measures.map((measure) => (
              <div key={measure.label}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="text-sm font-bold text-foreground">{measure.label}</span>
                  <span className="type-number text-xs font-semibold text-muted-foreground">{measure.detail}</span>
                </div>
                <div aria-label={measure.label} aria-valuemin={0} aria-valuemax={measure.max}
                  aria-valuenow={measure.value} aria-valuetext={measure.detail}
                  className="h-2 overflow-hidden rounded-full bg-surface-muted" role="meter">
                  <div className={cn("h-full rounded-full", measure.tone === "gold" ? "bg-gold" : "bg-sage-deep")}
                    style={{ width: `${measure.value / measure.max * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState className="mt-4 min-h-36 rounded-md px-5 py-4 [&_h3]:text-base [&_p]:text-sm"
            description={panel.empty ?? "Details will appear here when the service is connected."}
            icon={<Icon aria-hidden="true" className="size-4" />} title="Data pending" />
        )}
      </Card>
    </section>
  );
}

function MemberTools({ href }: { href: string }) {
  const tools = [
    { path: "nutrition", label: "Nutrition", detail: "Review meal plans and log your own diary.", icon: Apple },
    { path: "progress", label: "My progress", detail: "Track measurements, goals, and training activity.", icon: ChartLine },
    { path: "notifications", label: "Notifications", detail: "Review your inbox and communication preferences.", icon: Bell },
  ];
  return <section aria-labelledby="member-tools-title" className="mt-5 scroll-mt-24" id="member-tools" tabIndex={-1}>
    <h2 className="mb-3 text-lg font-extrabold tracking-tight" id="member-tools-title">Member tools</h2>
    <ul className="grid gap-3 md:grid-cols-3">{tools.map(({ path, label, detail, icon: Icon }) => <li key={path} className="min-w-0">
      <WorkspaceLink href={`${href}/${path}`} title={label} description={detail} icon={<Icon />} />
    </li>)}</ul>
  </section>;
}

export function RoleDashboard(props: DashboardProps) {
  const { role, scope, preview, liveMembership, liveAttendance, liveWorkouts } = props;
  const definition = dashboardDefinitions[role];
  const identity = "identity" in props ? props.identity : undefined;
  const panels = liveMembership ? [
    ...memberWorkspacePanels().filter(({ id }) => id !== "membership" && id !== "attendance"),
    { id: "payments", title: "Payments", icon: CreditCard },
  ] : definition.panels;
  return (
    <RoleDashboardShell preview={Boolean(preview)} role={role} scope={scope} identity={identity}>
      {preview ? (
        <p className="mb-3 flex items-center gap-2 text-xs leading-relaxed font-semibold text-muted-foreground">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-gold-deep" /> Synthetic examples for UI review
        </p>
      ) : null}
      <Reveal><DashboardHero {...props} /></Reveal>
      <Reveal className="mt-5 sm:mt-6" delay={0.06}>
        {liveMembership ? <MemberDashboardMemberships {...liveMembership} /> : <Metrics role={role} values={preview?.metrics} />}
      </Reveal>
      <div className="mt-4 grid gap-4 xl:mt-5 xl:grid-cols-5 xl:gap-5">
          {liveAttendance ? <Reveal className="min-w-0 xl:col-span-2" delay={0.06}>{liveAttendance}</Reveal> : null}
        {panels.map((panel: SectionDefinition, index) => (
          <Reveal className={cn("min-w-0", panel.wide ? "xl:col-span-3" : "xl:col-span-2")} delay={Math.min(index, 3) * 0.035} key={panel.id}>
            {liveWorkouts && panel.id === "workouts" ? liveWorkouts : liveMembership && panel.id === "sessions" ?
              <section id="sessions" aria-labelledby="classes-title" className="scroll-mt-24" tabIndex={-1}><Card className="space-y-3 rounded-2xl p-4 sm:p-5">
                <h2 id="classes-title" className="text-lg font-extrabold tracking-tight">Classes &amp; bookings</h2>
                <p className="text-sm text-muted-foreground">Find a class or review your reservations.</p>
                <Button asChild variant="secondary"><Link prefetch={false} href={liveMembership.href+"/classes"}>Browse classes</Link></Button>
              </Card></section> : liveMembership && panel.id === "payments" ?
              <section id="payments" aria-labelledby="billing-title" className="scroll-mt-24" tabIndex={-1}><Card className="space-y-3 rounded-2xl p-4 sm:p-5">
                <h2 id="billing-title" className="text-lg font-extrabold tracking-tight">Billing</h2>
                <p className="text-sm text-muted-foreground">View membership balances and payment receipts.</p>
                <Button asChild variant="secondary"><Link prefetch={false} href={liveMembership.href+"/billing"}>My billing</Link></Button>
              </Card></section> : <DashboardPanel data={preview?.panels[panel.id]} panel={panel} />}
          </Reveal>
        ))}
      </div>
      {liveMembership && <MemberTools href={liveMembership.href} />}
      <GymContact brand={identity?.brand} />
    </RoleDashboardShell>
  );
}
