"use client";

import { BadgeCheck, Palette, RotateCcw } from "lucide-react";
import { useActionState, useState } from "react";
import { BrandSurface, GymContact, GymIdentity } from "@/components/brand/gym-identity";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { brandLogos, defaultBrandColors, gymBrandSchema, isBrandColor, type BrandingState, type GymBrand } from "@/lib/gyms/branding";

const fieldStyle = "min-h-11 w-full rounded-lg border border-control-border bg-surface-raised px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep aria-[invalid=true]:border-danger sm:text-sm";
const fields = [
  { key: "display_name", label: "Gym display name", max: 72 },
  { key: "tagline", label: "Tagline", max: 120 },
  { key: "primary_color", label: "Primary color", max: 7, placeholder: defaultBrandColors.primary },
  { key: "accent_color", label: "Secondary accent", max: 7, placeholder: defaultBrandColors.accent },
  { key: "contact_email", label: "Public contact email", max: 120, type: "email" },
  { key: "contact_phone", label: "Public contact phone", max: 16, type: "tel" },
] as const;

export function BrandingForm({ gymName, initial, revision, action }: {
  gymName: string; initial: GymBrand; revision: number; action: (state: BrandingState, form: FormData) => Promise<BrandingState>;
}) {
  const [state, submit, pending] = useActionState(action, { outcome: "idle", message: "" });
  const currentRevision = state.revision ?? revision;
  const [draft, setDraft] = useState({ revision, values: initial });
  const values = draft.revision === currentRevision ? draft.values : state.values ?? initial;
  function change(key: keyof GymBrand, value: string) {
    setDraft({ revision: currentRevision, values: { ...values, [key]: value || null } });
  }

  const previewFields = gymBrandSchema.shape;
  const preview = { ...values };
  for (const key of Object.keys(preview) as (keyof GymBrand)[]) {
    const value = values[key]?.trim() || null;
    const result = previewFields[key].safeParse(key.endsWith("_color") ? value?.toUpperCase() ?? null : value);
    Object.assign(preview, { [key]: result.success ? result.data : null });
  }

  const control = ({ key, label, max, ...options }: typeof fields[number]) => {
    const value = values[key] ?? "";
    const badColor = key.endsWith("_color") && !!value && !isBrandColor(value.trim().toUpperCase());
    const error = badColor ? "Use a darker six-digit hex color for readable contrast." : state.fields?.[key]?.[0];
    return <div className="min-w-0 space-y-1.5" key={key}>
      <label className="block text-sm font-extrabold" htmlFor={`brand-${key}`}>{label}</label>
      <input {...options} aria-describedby={error ? `brand-${key}-error` : undefined} aria-invalid={Boolean(error)}
        className={fieldStyle} id={`brand-${key}`} maxLength={max} name={key} onChange={(event) => change(key, event.target.value)} value={value} />
      {error && <p className="text-xs font-bold text-danger" id={`brand-${key}-error`}>{error}</p>}
    </div>;
  };

  return <div className="mt-5 grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
    <OperationReveal>
      <form action={submit} className="space-y-5 rounded-2xl border border-border bg-surface-raised p-4 shadow-soft sm:p-6">
        <input type="hidden" name="revision" value={currentRevision} />
        <fieldset disabled={pending || state.outcome === "stale"} className="min-w-0 space-y-5">
          <legend className="mb-4 text-lg font-extrabold tracking-tight">Identity and palette</legend>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">{fields.slice(0, 2).map(control)}</div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-sm font-extrabold" htmlFor="brand-logo">Approved logo mark</label>
            <select className={fieldStyle} id="brand-logo" name="logo" onChange={(event) => change("logo", event.target.value)} value={values.logo ?? ""}>
              <option value="">Default mark</option>
              {brandLogos.map((logo) => <option key={logo} value={logo}>{logo[0].toUpperCase() + logo.slice(1)}</option>)}
            </select>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">{fields.slice(2, 4).map(control)}</div>
          <div className="space-y-3 border-t border-border pt-4">
            <h2 className="font-extrabold">Member-facing contact</h2>
            <p className="text-sm text-muted-foreground">Optional details visible to signed-in members and staff of this gym.</p>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">{fields.slice(4).map(control)}</div>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button className="min-h-11" type="submit" name="intent" value="save" disabled={pending}><BadgeCheck aria-hidden="true" />{pending ? "Saving…" : "Save branding"}</Button>
            <Button className="min-h-11" type="submit" name="intent" value="reset" variant="secondary" disabled={pending} formNoValidate><RotateCcw aria-hidden="true" />Reset to Studio Precision</Button>
          </div>
        </fieldset>
        <div aria-live="polite" className="text-sm font-semibold" role="status">{pending ? "Saving your workspace identity…" : state.message}</div>
        {state.outcome === "stale" && <Button asChild variant="secondary"><a href="">Reload branding</a></Button>}
      </form>
    </OperationReveal>
    {/* // MOTION: Reveal the preview just after the settings controls without hiding either on initial paint. */}
    <OperationReveal delay={0.06}>
      <BrandSurface identity={{ gymName, brand: preview }} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface-raised shadow-soft">
        <div className="flex min-h-20 items-center gap-3 border-b border-border px-4 py-4 sm:px-6"><GymIdentity identity={{ gymName, brand: preview }} /></div>
        <div className="space-y-3 bg-background p-4 sm:p-6">
          <p className="flex items-center gap-2 text-xs font-extrabold tracking-widest text-[var(--gym-accent)] uppercase"><Palette aria-hidden="true" className="size-4" />Live preview</p>
          <h2 className="break-words text-xl font-extrabold">{preview.display_name || gymName}</h2>
          <p className="text-sm text-muted-foreground">Your brand appears inside your gym’s signed-in workspace.</p>
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="rounded-md bg-[var(--gym-primary)] px-3 py-2 text-white">Primary action</span>
            <span className="rounded-md border border-[var(--gym-accent)] px-3 py-2 text-[var(--gym-accent)]">Navigation accent</span>
          </div>
          <GymContact brand={preview} />
        </div>
      </BrandSurface>
    </OperationReveal>
  </div>;
}
