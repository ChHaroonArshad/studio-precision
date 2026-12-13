import { UserRound } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { AccountProfileForm } from "@/components/auth/account-profile-form";
import { AccountEmailChangeForm } from "@/components/auth/account-email-change-form";
import { AuthLoading } from "@/components/auth/auth-loading";
import { OperationHeader } from "@/components/operations/page-header";
import { IdentityImageForm } from "@/components/operations/identity-image-form";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card } from "@/components/ui/card";
import { accountProfileFields, accountProfileRow } from "@/lib/auth/account-profile";
import { accountEmailChangesEnabled } from "@/lib/auth/email-change";
import { requireAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth/require-user";
import { identityImagesEnabled, profileImageHref, readIdentityImage } from "@/lib/exercise-media/identity-images";

export const metadata: Metadata = { title: "Your profile", robots: { index: false } };

async function readProfile(user: AuthenticatedUser) {
  try {
    const { data, error } = await user.supabase.from("profiles").select(accountProfileFields).eq("id", user.id).maybeSingle();
    if (error) return null;
    if (data === null) return { full_name: "", phone: null };
    const profile = accountProfileRow.safeParse(data);
    return profile.success && profile.data.id === user.id ? profile.data : null;
  } catch {
    return null;
  }
}

async function ProfileContent() {
  await connection();
  const user = await requireAuthenticatedUser();
  const [profile, picture] = user.kind === "authenticated" ? await Promise.all([readProfile(user), identityImagesEnabled()
    ? readIdentityImage({ kind: "profile", gym: null, actor: user.id, supabase: user.supabase }) : null]) : [null, null];
  return (
    <PortalShell operational>
      <OperationHeader compact gym="Account" title="Your profile" emblem={<UserRound />}
        detail="Manage your display name and optional contact number." />
      <Card className="mt-5 max-w-2xl space-y-6 rounded-2xl p-4 sm:p-6">
        {user.kind === "authenticated" && (
          <dl className="rounded-xl bg-background px-4 py-3">
            <dt className="text-xs font-bold text-muted-foreground">Account email</dt>
            <dd className="mt-1 break-all text-sm font-bold">{user.email ?? "No email on file"}</dd>
            {user.email && <dd className="mt-1 text-xs text-muted-foreground">
              {user.emailVerified ? "Email verified" : "Email verification pending"}
            </dd>}
          </dl>
        )}
        {profile ? <AccountProfileForm fullName={profile.full_name} phone={profile.phone ?? ""} />
          : <p role="status" className="text-sm text-muted-foreground">Profile editing is currently unavailable. Try again shortly.</p>}
        {accountEmailChangesEnabled() && user.kind === "authenticated" && user.emailVerified && <AccountEmailChangeForm />}
        {picture?.kind === "ready" && <IdentityImageForm label="Personal profile image" href={profileImageHref} current={picture.image?.id ?? null} />}
        {picture?.kind === "unavailable" && <p role="status" className="text-sm text-muted-foreground">Profile images are currently unavailable.</p>}
      </Card>
    </PortalShell>
  );
}

export default function ProfilePage() {
  return <Suspense fallback={<AuthLoading />}><ProfileContent /></Suspense>;
}
