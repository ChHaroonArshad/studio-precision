"use client";

import { useFormStatus } from "react-dom";

import { AuthActionButton } from "@/components/auth/auth-action-button";

export function SignOutButton() {
  const { pending } = useFormStatus();

  return (
    <AuthActionButton className="w-full sm:w-auto" disabled={pending} type="submit" variant="secondary">
      {pending ? "Signing out…" : "Sign out"}
    </AuthActionButton>
  );
}
