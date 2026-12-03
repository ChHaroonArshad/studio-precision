import "server-only";

import type { z } from "zod";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { crmPageSize, type CrmView } from "./model";

export async function readCrm<T>(supabase: AuthenticatedUser["supabase"], gym: string,
  view: CrmView | "detail", schema: z.ZodType<T>, input: { page: number; lead?: string; search?: string; stage?: string }) {
  try {
    const { data, error } = await supabase.rpc("crm_board", {
      p_gym: gym, p_view: view, p_lead: input.lead ?? null, p_search: input.search ?? "", p_stage: input.stage ?? "",
      p_offset: (input.page - 1) * crmPageSize,
    });
    if (error) return { kind: ["PGRST202", "42883"].includes(error.code) ? "pending" : "unavailable" } as const;
    if (data === null) return { kind: "missing" } as const;
    const parsed = schema.safeParse(data);
    return parsed.success ? { kind: "ready", data: parsed.data } as const : { kind: "unavailable" } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
