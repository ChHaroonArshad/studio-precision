import "server-only";

import { cache } from "react";
import { requireGymAccess } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { gymBrandRow } from "./branding";

export async function readGymBrand(supabase: AuthenticatedUser["supabase"], gym: string) {
  try {
    const { data, error } = await supabase.from("gym_branding")
      .select("display_name,tagline,logo,primary_color,accent_color,contact_email,contact_phone,revision").eq("gym_id", gym).maybeSingle();
    if (error) return { kind: ["42P01", "PGRST205"].includes(error.code) ? "pending" : "unavailable" } as const;
    if (data === null) return { kind: "ready", brand: null, revision: 0 } as const;
    const parsed = gymBrandRow.safeParse(data);
    if (parsed.success) {
      const { revision, ...brand } = parsed.data;
      return { kind: "ready", brand, revision } as const;
    }
  } catch {
    // The platform identity remains available when the optional brand record cannot be read.
  }
  return { kind: "unavailable" } as const;
}

// React's server cache shares this lookup only inside the current request.
export const readWorkspaceBrand = cache(async (gym: string) => {
  const access = await requireGymAccess(gym);
  if (access.kind !== "authorized") return undefined;
  const result = await readGymBrand(access.supabase, access.membership.gymId);
  return { gymName: access.membership.gymName, brand: result.kind === "ready" ? result.brand : null };
});
