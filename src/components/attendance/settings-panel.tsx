import { ScanLine } from "lucide-react";
import { z } from "zod";

import { saveAttendanceSettings } from "@/app/(portal)/gyms/[gymId]/admin/settings/attendance-actions";
import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { AttendanceSettingsForm } from "./settings-form";

const settings = z.object({
  enabled: z.boolean(), grace_days: z.number().int().min(0).max(7), revision: z.iso.datetime({ offset: true }),
});

export async function AttendanceSettingsPanel({ gymId, supabase }: { gymId: string; supabase: AuthenticatedUser["supabase"] }) {
  const { data, error } = await supabase.rpc("read_attendance_settings", { p_gym: gymId }, { get: true });
  if (["PGRST202", "42883"].includes(error?.code ?? "")) return null;
  const result = error ? undefined : settings.safeParse(data).data;
  return <Card className="mt-5 min-w-0 space-y-4 rounded-2xl p-4 sm:p-6">
    <PanelHeading title="Attendance settings" icon={<ScanLine aria-hidden="true" />} />
    {result ? <AttendanceSettingsForm action={saveAttendanceSettings.bind(null, gymId)}
      enabled={result.enabled} graceDays={result.grace_days} revision={result.revision} />
      : <p className="text-sm text-muted-foreground" role="status">{data === null && !error
        ? "Save the gym's core settings before changing attendance rules."
        : "Attendance settings could not be loaded. Reload to try again."}</p>}
  </Card>;
}
