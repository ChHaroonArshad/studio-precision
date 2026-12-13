import type { Metadata } from "next";
import { Palette } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { BrandingForm } from "@/components/gyms/branding-form";
import { IdentityImageForm } from "@/components/operations/identity-image-form";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card } from "@/components/ui/card";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymLogoHref, identityImagesEnabled, readIdentityImage } from "@/lib/exercise-media/identity-images";
import { blankBrand } from "@/lib/gyms/branding";
import { readGymBrand } from "@/lib/gyms/read-branding";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { saveGymBranding } from "./actions";

export const metadata: Metadata = { title: "Gym branding", robots: { index: false } };

async function BrandingContent({ params }: { params: Promise<{ gymId: string }> }) {
  await connection();
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const { membership, supabase } = access;
  const gym = membership.gymId;
  const [result, logo] = await Promise.all([readGymBrand(supabase, gym), identityImagesEnabled()
    ? readIdentityImage({ kind: "logo", gym, actor: access.userId, supabase }) : null]);
  const href = gymLogoHref(gym);
  return <PortalShell backHref={gymSettingsHref(membership.gymId)} backLabel="Gym Settings" operational
    identity={{ gymName: membership.gymName, brand: result.kind === "ready" ? result.brand : null,
      logoHref: logo?.kind === "ready" && logo.image ? `${href}?v=${logo.image.id}` : undefined }}>
    <OperationHeader gym={membership.gymName} title="Gym branding" emblem={<Palette />}
      detail="Set the logo, colors, and business contact information shown in this gym’s workspace." />
    {result.kind === "ready" ? <BrandingForm action={saveGymBranding.bind(null, membership.gymId)} gymName={membership.gymName}
      initial={result.brand ?? blankBrand} revision={result.revision ?? 0} /> : <p className="mt-5 rounded-xl border border-border bg-surface-raised p-5 text-sm" role="status">
        {result.kind === "pending" ? "Gym branding is awaiting database activation." : "Gym branding could not be loaded. Refresh the page to try again."}
      </p>}
    {logo?.kind === "ready" && <Card className="mt-5 max-w-2xl p-5 sm:p-6">
      <IdentityImageForm label="Gym logo" href={href} current={logo.image?.id ?? null} />
    </Card>}
    {logo?.kind === "unavailable" && <p className="mt-5 text-sm text-muted-foreground" role="status">Logo uploads are currently unavailable.</p>}
  </PortalShell>;
}

export default function BrandingPage({ params }: { params: Promise<{ gymId: string }> }) {
  return <Suspense fallback={<PortalShell operational><p role="status" className="mt-5 text-sm">Loading Gym branding…</p></PortalShell>}>
    <BrandingContent params={params} />
  </Suspense>;
}
