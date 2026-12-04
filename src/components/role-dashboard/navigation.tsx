"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { CreditCard, LayoutGrid, Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type MouseEvent } from "react";

import { BrandSurface, GymIdentity } from "@/components/brand/gym-identity";
import { Button } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { WorkspaceBrand } from "@/lib/gyms/branding";

import { dashboardDefinitions, dashboardOverview, memberWorkspacePanels, type DashboardRole } from "./config";

type NavigationProps = { role: DashboardRole; scope: string; preview: boolean; identity?: WorkspaceBrand };

function subscribeToSection(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToMotionPreference(onChange: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function SidebarContent({ role, scope, preview, identity, onNavigate, onPreviewNavigate }: NavigationProps & {
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, id: string) => void;
  onPreviewNavigate?: () => void;
}) {
  const definition = dashboardDefinitions[role];
  const ScopeIcon = definition.scopeIcon;
  const brandedNavigation = Boolean(identity?.brand?.primary_color || identity?.brand?.accent_color);
  const liveMember=role==="member"&&!preview;
  const panels=liveMember?memberWorkspacePanels():definition.panels;
  const items = [dashboardOverview, ...panels.flatMap((panel) => panel.navLabel
    ? [{ id: panel.id, title: panel.navLabel, icon: panel.icon }] : [])];
  if(liveMember) items.push({id:"payments",title:"Billing",icon:CreditCard},{id:"member-tools",title:"Member tools",icon:LayoutGrid});
  const hash = useSyncExternalStore(subscribeToSection, () => window.location.hash.slice(1), () => "");
  const current = items.some((item) => item.id === hash) ? hash : dashboardOverview.id;

  return (
    <BrandSurface identity={identity} className="flex h-full min-h-0 flex-col bg-surface">
      <div className="shrink-0 border-b border-border/75 px-5 py-5">
        <GymIdentity identity={identity} className={onNavigate ? "pr-9" : undefined} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pt-5 pb-4 [scrollbar-width:thin]">
        <div className="mx-1 mb-6 flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-sage-soft text-sage-deep">
            <ScopeIcon aria-hidden="true" className="size-[17px]" />
          </span>
          <div className="min-w-0">
            <p className="break-words text-sm font-bold text-foreground">{scope}</p>
            <p className="mt-0.5 text-xs font-medium text-muted-foreground">{definition.scopeLabel}</p>
          </div>
        </div>
        <nav aria-label={definition.navTitle}>
          <ul className="space-y-1">
            {items.map(({ id, title, icon: Icon }) => (
              <li key={id}>
                <a
                  aria-current={current === id ? "location" : undefined}
                  className={cn(
                    "motion-control relative flex min-h-11 items-center gap-3 rounded-md px-3.5 text-sm font-semibold transition-colors",
                    current === id ? (brandedNavigation ? "bg-background text-[var(--gym-primary)]" : "bg-sage-soft text-sage-deep") : "text-muted-foreground hover:bg-background hover:text-foreground",
                  )}
                  href={"#" + id}
                  onClick={onNavigate ? (event) => onNavigate(event, id) : undefined}
                >
                  {current === id ? <span aria-hidden="true" className="absolute inset-y-2.5 left-0 w-0.5 rounded-full bg-[var(--gym-accent,var(--sage-deep))]" /> : null}
                  <Icon aria-hidden="true" className="size-[17px] shrink-0" />
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {preview ? (
          <nav aria-label="Development previews" className="mt-6 border-t border-border/80 px-1 pt-4">
            <p className="px-2 text-xs font-bold text-muted-foreground">Development previews</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {(Object.keys(dashboardDefinitions) as DashboardRole[]).map((item) => (
                <li key={item}>
                  <Link
                    aria-current={role === item ? "page" : undefined}
                    className={cn("flex min-h-9 items-center rounded-md border px-2 text-xs font-semibold",
                      role === item ? "border-sage bg-sage-soft text-sage-deep" : "border-border bg-surface-raised text-muted-foreground hover:bg-background")}
                    href={"/preview/" + item}
                    onClick={onPreviewNavigate}
                    prefetch={false}
                  >
                    {dashboardDefinitions[item].title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
    </BrandSurface>
  );
}

export function RoleSidebar(props: NavigationProps) {
  return <aside className="sticky top-0 hidden h-dvh border-r border-border/80 lg:block"><SidebarContent {...props} /></aside>;
}

export function RoleMobileNavigation(props: NavigationProps) {
  const [open, setOpen] = useState(false);
  const section = useRef<string | undefined>(undefined);
  const reduced = useSyncExternalStore(subscribeToMotionPreference, () => window.matchMedia(reducedMotionQuery).matches, () => true);

  function navigate(event: MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault();
    section.current = id;
    setOpen(false);
  }

  return (
    <Dialog.Root onOpenChange={setOpen} open={open}>
      <Dialog.Trigger asChild>
        <Button aria-label="Open navigation" className="lg:hidden" type="button" variant="icon">
          <Menu aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal forceMount>
        <AnimatePresence>
          {open ? (
            <>
              <Dialog.Overlay asChild forceMount>
                <motion.div animate={{ opacity: 1 }} className="fixed inset-0 z-40 bg-foreground/40"
                  exit={{ opacity: 0 }} initial={reduced ? false : { opacity: 0 }}
                  transition={{ duration: reduced ? 0 : studioMotion.control, ease: studioEase }} />
              </Dialog.Overlay>
              <Dialog.Content
                asChild forceMount
                onCloseAutoFocus={(event) => {
                  if (!section.current) return;
                  const id = section.current;
                  section.current = undefined;
                  const target = document.getElementById(id);
                  if (!target) return;
                  event.preventDefault();
                  window.location.hash = id;
                  target.focus({ preventScroll: true });
                  target.scrollIntoView({ block: "start" });
                }}
              >
                <motion.div animate={{ x: 0 }} className="fixed inset-y-0 left-0 z-50 w-[min(88vw,19rem)] border-r border-border shadow-lifted focus:outline-none"
                  exit={reduced ? undefined : { x: "-100%" }} initial={reduced ? false : { x: "-100%" }}
                  transition={{ duration: reduced ? 0 : studioMotion.control, ease: studioEase }}>
                  <Dialog.Title className="sr-only">Dashboard navigation</Dialog.Title>
                  <Dialog.Description className="sr-only">Go to a dashboard section.</Dialog.Description>
                  <Dialog.Close asChild>
                    <Button aria-label="Close navigation" className="absolute top-4 right-3 z-10" type="button" variant="icon">
                      <X aria-hidden="true" />
                    </Button>
                  </Dialog.Close>
                  <SidebarContent {...props} onNavigate={navigate} onPreviewNavigate={() => setOpen(false)} />
                </motion.div>
              </Dialog.Content>
            </>
          ) : null}
        </AnimatePresence>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
