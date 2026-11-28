"use server";

import { refresh, revalidatePath } from "next/cache";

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
