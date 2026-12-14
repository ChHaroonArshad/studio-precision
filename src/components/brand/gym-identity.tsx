import { Activity, Mountain, Orbit } from "lucide-react";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { defaultBrandColors, type WorkspaceBrand } from "@/lib/gyms/branding";
import { cn } from "@/lib/utils";
import { BrandMark } from "./brand-mark";

const logos = { summit: Mountain, stride: Activity, orbit: Orbit };

export function BrandSurface({ identity, children, className }: { identity?: WorkspaceBrand; children: ReactNode; className?: string }) {
  const brand = identity?.brand;
  const style = brand ? {
    "--gym-primary": brand.primary_color ?? defaultBrandColors.primary,
    "--gym-accent": brand.accent_color ?? defaultBrandColors.accent,
  } as CSSProperties : undefined;
  return <div className={className} style={style}>{children}</div>;
}

export function GymIdentity({ identity, className }: { identity?: WorkspaceBrand; className?: string }) {
  const brand = identity?.brand;
  if (!identity || (!identity.logoHref && (!brand || !Object.values(brand).some(Boolean)))) return <BrandMark className={className} />;
  const name = brand?.display_name ?? identity.gymName;
  const Logo = brand?.logo ? logos[brand.logo] : null;
  const initials = name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  return <div className={cn("flex min-w-0 items-center gap-3", className)}>
    <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/20 bg-[var(--gym-primary,#405348)] text-sm font-extrabold text-white shadow-soft">
      {identity.logoHref ? <Image src={identity.logoHref} width={40} height={40} alt="" unoptimized className="size-10 rounded-lg bg-surface-raised object-contain" />
        : Logo ? <Logo className="size-5" /> : initials}
    </span>
    <div className="min-w-0">
      <p className="text-sm leading-snug font-extrabold text-foreground [overflow-wrap:anywhere]">{name}</p>
      <p className="mt-0.5 text-xs leading-relaxed font-semibold text-[var(--gym-accent,#75582E)] [overflow-wrap:anywhere]">{brand?.tagline || "Gym workspace"}</p>
    </div>
  </div>;
}

export function GymContact({ brand }: { brand?: WorkspaceBrand["brand"] }) {
  if (!brand || (!brand.contact_email && !brand.contact_phone)) return null;
  return <section aria-label="Gym contact" className="mt-6 rounded-xl border border-border bg-surface-raised p-4 text-sm">
    <p className="font-extrabold">Contact your gym</p>
    <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
      {brand.contact_email && <a className="min-h-11 content-center break-all underline underline-offset-4" href={`mailto:${brand.contact_email}`}>{brand.contact_email}</a>}
      {brand.contact_phone && <a className="min-h-11 content-center underline underline-offset-4" href={`tel:${brand.contact_phone}`}>{brand.contact_phone}</a>}
    </div>
  </section>;
}
