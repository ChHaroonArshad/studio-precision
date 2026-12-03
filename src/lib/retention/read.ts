import "server-only";

import { z } from "zod";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { retentionPageSize, type RetentionView, type RetentionFilter } from "./model";

const envelope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ready"), today: z.iso.date(), timezone: z.string(), rows: z.array(z.unknown()) }),
  z.object({ kind: z.enum(["limited", "settings_required"]) }),
]);

export async function readRetention<T>(supabase: AuthenticatedUser["supabase"], gym: string, view: RetentionView, schema: z.ZodType<T>, input: {
  page: number; signal: RetentionFilter; search: string;
}) {
  try {
    const { data, error } = await supabase.rpc("retention_board", {
      p_gym: gym, p_view: view, p_signal: input.signal, p_search: input.search, p_offset: (input.page - 1) * retentionPageSize,
    });
    if (error) return { kind: ["PGRST202", "42883"].includes(error.code) ? "pending" : "unavailable" } as const;
    const meta = envelope.safeParse(data);
    if (!meta.success) return { kind: "unavailable" } as const;
    if (meta.data.kind !== "ready") return { kind: meta.data.kind } as const;
    const parsed = z.array(schema).safeParse(meta.data.rows);
    return parsed.success ? { ...meta.data, rows: parsed.data } : { kind: "unavailable" } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
