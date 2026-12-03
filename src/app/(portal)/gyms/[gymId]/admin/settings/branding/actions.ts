"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireGymRole } from "@/lib/auth/gym-access";
import { blankBrand, brandingHref, gymBrandSchema, type BrandingState, type GymBrand } from "@/lib/gyms/branding";

export async function saveGymBranding(gym: string, _previous: BrandingState, form: FormData): Promise<BrandingState> {
  const access = await requireGymRole(gym, "gym_admin");
  if (access.kind !== "authorized") return { outcome: "error", message: "You need active Gym Admin access to save this branding." };

  const revision = z.string().regex(/^(0|[1-9]\d{0,9})$/).transform(Number).pipe(z.number().max(2147483646)).safeParse(form.get("revision"));
  const intent = form.get("intent");
  const reset = intent === "reset";
  if (!revision.success || (!reset && intent !== "save")) return { outcome: "error", message: "Reload the branding settings and try again." };

  const values = { ...blankBrand };
  if (!reset) for (const key of Object.keys(values) as (keyof GymBrand)[]) {
    const value = form.get(key);
    if (typeof value !== "string" || form.getAll(key).length !== 1) return { outcome: "error", message: "Reload the form and try again." };
    const normalized = value.trim();
    Object.assign(values, { [key]: (key.endsWith("_color") ? normalized.toUpperCase() : normalized) || null });
  }
  const parsed = gymBrandSchema.safeParse(values);
  if (!parsed.success) return { outcome: "error", message: "Review the highlighted fields.", fields: z.flattenError(parsed.error).fieldErrors };

  try {
    const { data, error } = await access.supabase.rpc("save_gym_branding", {
      p_gym: access.membership.gymId, p_revision: revision.data, p_reset: reset, p_brand: parsed.data,
    });
    if (error) return { outcome: "error", message: ["42883", "PGRST202"].includes(error.code) ? "Branding is awaiting database activation." : "Branding could not be saved. Try again." };
    if (data === null) return { outcome: "stale", message: "Branding changed in another session. Reload it before saving again." };
    if (data !== revision.data + 1) return { outcome: "error", message: "The result could not be confirmed. Reload the page to verify your changes." };
    revalidatePath(brandingHref(access.membership.gymId));
    revalidatePath("/account");
    return { outcome: "saved", message: reset ? "Studio Precision defaults restored." : "Gym branding saved.", revision: data, values: parsed.data };
  } catch {
    return { outcome: "error", message: "The result could not be confirmed. Reload the page to verify your changes." };
  }
}
