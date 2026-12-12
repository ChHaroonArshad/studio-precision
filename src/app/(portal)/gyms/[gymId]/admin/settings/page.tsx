import type { Metadata } from "next";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { GymSettingsForm } from "@/components/gyms/gym-settings-form";
import { GymSettingsActivity } from "@/components/gyms/gym-settings-activity";
import { ReceiptProfile } from "@/components/gyms/receipt-profile";
import { AttendanceSettingsPanel } from "@/components/attendance/settings-panel";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymCurrencies } from "@/lib/gyms/currencies";
import { brandingHref } from "@/lib/gyms/branding";
import { gymSettingsHref, gymSettingsRowSchema, weekdays } from "@/lib/gyms/settings";
import { saveGymSettings } from "./actions";

export const metadata: Metadata = { title: "Gym Settings", robots: { index: false } };

function SettingsLoading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-5xl space-y-5 p-5 sm:p-8">
      <p className="text-sm font-semibold text-muted-foreground" role="status">Loading Gym Settings…</p>
      <Skeleton className="h-28 rounded-lg motion-reduce:animate-none" />
      <Skeleton className="h-56 rounded-lg motion-reduce:animate-none" />
    </main>
  );
}

async function SettingsContent({ params }: { params: Promise<{ gymId: string }> }) {
  await connection();
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;

  const { membership, supabase } = access;
  const adminHref = gymPortalHref(membership.gymId, "gym_admin");
  const settingsHref = gymSettingsHref(membership.gymId);
  // Read the name with the edit token so the form always starts from one database snapshot.
  const { data, error } = await supabase.from("gym_settings").select("timezone,currency,opening_hours,updated_at,gyms!inner(name)")
    .eq("gym_id", membership.gymId).maybeSingle();

  const parsed = data === null ? null : gymSettingsRowSchema.safeParse(data);
  const settings = parsed?.success ? parsed.data : null;
  const gymName = settings?.gyms.name ?? membership.gymName;
  const pending = error && ["PGRST200", "PGRST205", "42P01", "42501"].includes(error.code);
  const unavailable = error || (parsed && !parsed.success);
  const timezoneOptions = Array.from(new Set(["UTC", ...Intl.supportedValuesOf("timeZone"), ...(settings ? [settings.timezone] : [])])).sort();
  const currencyNames = new Intl.DisplayNames("en", { type: "currency" });

  return (
    <PortalShell backHref={adminHref} backLabel="Gym Admin" operational gymId={membership.gymId}>
      <OperationHeader gym={gymName} title="Gym Settings" emblem={<Settings2 />}
        detail="Update your gym profile, local time, billing currency, and weekly hours."
        actions={<>
          <Button asChild variant="secondary"><Link href={brandingHref(membership.gymId)} prefetch={false}>Gym branding</Link></Button>
          <Button asChild variant="secondary"><Link href={adminHref + "/notifications?view=preferences"} prefetch={false}>My notification preferences</Link></Button>
        </>} />
      {unavailable ? (
        <Card className="mt-6 space-y-3 rounded-2xl px-5 py-6 sm:px-7" role="status">
          <h2 className="text-base font-bold text-foreground">{pending ? "Settings activation pending" : "Settings could not be loaded"}</h2>
          <p className="text-sm text-muted-foreground">
            {pending ? "Gym Settings will be editable once this environment has the required database access." : "Try refreshing the page."}
          </p>
          <Button asChild variant="secondary"><Link href={settingsHref} prefetch={false}>Reload settings</Link></Button>
        </Card>
      ) : (
        <GymSettingsForm
          action={saveGymSettings.bind(null, membership.gymId)}
          adminHref={adminHref}
          currencyOptions={gymCurrencies.map((code) => ({ code, name: currencyNames.of(code) ?? code }))}
          initial={{
            displayName: gymName,
            timezone: settings?.timezone ?? "",
            currency: settings?.currency ?? "",
            days: weekdays.map((_, index) => {
              const interval = settings?.opening_hours[index];
              return interval ? { mode: "open", opens: interval[0], closes: interval[1] }
                : { mode: "closed", opens: "", closes: "" };
            }),
          }}
          initialEditToken={settings?.updated_at ?? ""}
          isConfigured={Boolean(settings)}
          permalink={settingsHref}
          timezoneOptions={timezoneOptions}
        />
      )}
      <Suspense fallback={<p className="mt-5 text-sm text-muted-foreground" role="status">Loading attendance settings…</p>}>
        <AttendanceSettingsPanel gymId={membership.gymId} supabase={supabase} />
      </Suspense>
      <Suspense fallback={<p className="mt-5 text-sm text-muted-foreground" role="status">Loading settings activity…</p>}>
        <GymSettingsActivity gymId={membership.gymId} supabase={supabase} timezone={settings?.timezone} />
      </Suspense>
      <Suspense fallback={null}><ReceiptProfile gymId={membership.gymId} supabase={supabase} /></Suspense>
    </PortalShell>
  );
}

export default function GymSettingsPage({ params }: { params: Promise<{ gymId: string }> }) {
  return <Suspense fallback={<SettingsLoading />}><SettingsContent params={params} /></Suspense>;
}
