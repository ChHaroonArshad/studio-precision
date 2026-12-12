"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";

import { contactFormValues, memberContactSchema, readMemberContacts, type MemberContactFields } from "@/lib/members/contacts";
import { memberProfileHref, membersDirectoryHref } from "@/lib/members/directory-filters";
import { readMemberProfile } from "@/lib/members/profile";
import { memberNameSchema, readMemberText } from "@/lib/members/validation";

type EditError = { message?: string; fieldError?: string; value?: string };

export type EditMemberState =
  | { status: "idle" }
  | ({ status: "error" } & EditError)
  | { status: "success" };

function editError(details: EditError): EditMemberState {
  // Refresh the native form response so Next.js restores the request cookie context.
  refresh();
  return { status: "error", ...details };
}

export async function editMemberName(gymId: string, memberId: string, _previous: EditMemberState, formData: FormData): Promise<EditMemberState> {
  if (typeof gymId !== "string") return editError({ message: "Gym Admin access is required to edit members." });
  const profile = await readMemberProfile(gymId, memberId);
  if (profile.kind !== "ready") {
    return editError({ message: profile.kind === "forbidden" || profile.kind === "missing"
      ? "This member is unavailable for editing."
      : "We couldn’t verify the member profile. Try again." });
  }

  const { member, membership, supabase } = profile;
  if (member.status !== "active") return editError({ message: "Archived members are read-only." });
  // React includes $ACTION_ metadata when JavaScript is unavailable.
  if (!(formData instanceof FormData) || Array.from(formData.keys()).some((name) => name !== "fullName" && !name.startsWith("$ACTION_"))) {
    return editError({ message: "This submission contains unsupported fields. Reopen the editor and try again." });
  }

  const value = readMemberText(formData, "fullName");
  const parsed = memberNameSchema.safeParse(value);
  if (!parsed.success) return editError({ fieldError: parsed.error.issues[0]?.message, value: value?.slice(0, 1000) ?? "" });

  const fullName = parsed.data;
  const saveError = { message: "We couldn’t confirm the update. Check the profile before trying again.", value: fullName };
  try {
    // Ask for the affected row count without requesting a mutation representation.
    const { count, error } = await supabase.from("members").update({ full_name: fullName }, { count: "exact" })
      .eq("gym_id", membership.gymId).eq("id", member.id).eq("status", "active").eq("updated_at", member.updated_at);
    if (error?.code === "42501") {
      return editError({ message: "Name editing is unavailable. Write permissions may still be pending, or your gym access may have changed.", value: fullName });
    }
    if (error || count === null || count > 1) return editError(saveError);
    if (count !== 1) return editError({ message: "This member changed or is no longer editable. Review the profile before trying again.", value: fullName });
  } catch {
    return editError(saveError);
  }

  revalidatePath(memberProfileHref(membership.gymId, member.id));
  revalidatePath(membersDirectoryHref(membership.gymId));
  return { status: "success" };
}

export type EditMemberContactState =
  | { status: "idle" | "success" }
  | { status: "error"; message?: string; errors?: Partial<MemberContactFields>; values?: MemberContactFields };

function contactError(details: Omit<Extract<EditMemberContactState, { status: "error" }>, "status">): EditMemberContactState {
  refresh();
  return { status: "error", ...details };
}

export async function editMemberContact(gymId: string, memberId: string, updatedAt: string,
  _previous: EditMemberContactState, formData: FormData): Promise<EditMemberContactState> {
  const profile = await readMemberProfile(gymId, memberId);
  if (profile.kind !== "ready" || profile.member.status !== "active") {
    return contactError({ message: "This member is unavailable for editing." });
  }

  if (!(formData instanceof FormData) || [...formData.keys()].some(field =>
    field !== "contactEmail" && field !== "contactPhone" && !field.startsWith("$ACTION_"))) {
    return contactError({ message: "This submission contains unsupported fields." });
  }

  const input = readMemberContacts(formData);
  const values = contactFormValues(input);
  const parsed = memberContactSchema.safeParse(input);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return contactError({ values, errors: { contactEmail: fieldErrors.contactEmail?.[0], contactPhone: fieldErrors.contactPhone?.[0] } });
  }

  const stale = { values, message: "This member changed while you were editing. Reload the profile before saving." };
  const { member, membership, supabase } = profile;
  if (updatedAt !== member.updated_at) return contactError(stale);
  try {
    const { count, error } = await supabase.from("members").update({
      contact_email: parsed.data.contactEmail || null,
      contact_phone: parsed.data.contactPhone || null,
    }, { count: "exact" }).eq("gym_id", membership.gymId).eq("id", member.id)
      .eq("status", "active").eq("updated_at", updatedAt);
    if (error || count === null || count > 1) {
      return contactError({ values, message: "We couldn’t confirm the update. Check the profile before trying again." });
    }
    if (count !== 1) return contactError(stale);
  } catch {
    return contactError({ values, message: "We couldn’t confirm the update. Check the profile before trying again." });
  }

  revalidatePath(memberProfileHref(membership.gymId, member.id));
  revalidatePath(membersDirectoryHref(membership.gymId));
  revalidatePath(`/gyms/${membership.gymId}/admin/attendance`);
  revalidatePath(`/gyms/${membership.gymId}/member/membership`);
  return { status: "success" };
}
