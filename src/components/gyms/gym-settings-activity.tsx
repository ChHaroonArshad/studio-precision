import { History } from "lucide-react";
import { z } from "zod";

import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

const fields = {
  display_name: "Gym name", timezone: "Timezone", currency: "Currency", opening_hours: "Opening hours",
  attendance_tracking: "Attendance tracking", attendance_grace: "Membership grace period",
} as const;
const activity = z.array(z.object({
  saved_at: z.iso.datetime({ offset: true }),
  changed_fields: z.array(z.enum(Object.keys(fields) as (keyof typeof fields)[])).min(1).max(6),
})).max(8);

export async function GymSettingsActivity({ gymId, supabase, timezone }: {
  gymId: string; supabase: AuthenticatedUser["supabase"]; timezone?: string;
}) {
  const { data, error } = await supabase.rpc("read_gym_settings_activity", { p_gym: gymId }, { get: true });
  const rows = error ? undefined : activity.safeParse(data).data;
  const format = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: timezone ?? "UTC" });
  return <Card className="mt-5 min-w-0 space-y-3 p-4 sm:p-5">
    <PanelHeading title="Recent settings changes" icon={<History aria-hidden="true" />}
      detail={`Settings changes are shown in ${timezone ?? "UTC"}.`} />
    {!rows ? <p className="text-sm text-muted-foreground" role="status">
      {["PGRST202", "42883"].includes(error?.code ?? "") ? "Settings activity is awaiting database activation." : "Settings activity is unavailable."}
    </p> : rows.length ? <ul className="divide-y divide-border">
      {rows.map(row => <li key={row.saved_at} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
        <span className="font-semibold">{row.changed_fields.map(field => fields[field]).join(" · ")}</span>
        <time className="text-muted-foreground" dateTime={row.saved_at}>{format.format(new Date(row.saved_at))}</time>
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">Saved changes will appear here.</p>}
  </Card>;
}
