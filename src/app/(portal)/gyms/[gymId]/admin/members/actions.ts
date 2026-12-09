"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";

import { requireGymRole } from "@/lib/auth/gym-access";
import { membersDirectoryHref } from "@/lib/members/directory-filters";
import { memberNameSchema, memberNumberSchema, readMemberText } from "@/lib/members/validation";

type MemberFields = { fullName: string; memberNumber: string };
type CreatedMember = { full_name: string; member_number: string; id?: string };
type FormErrorDetails = { message?: string; errors?: Partial<MemberFields>; values?: MemberFields };

export type AddMemberState =
  | { status: "idle" }
  | ({ status: "error" } & FormErrorDetails)
  | { status: "success"; member: CreatedMember };

const memberSchema = z.object({
  fullName: memberNameSchema,
  memberNumber: memberNumberSchema,
});

function formError(details: FormErrorDetails): AddMemberState {
  // Next.js 16.4.6 needs a refresh to restore the render cookie context after a native form POST.
  refresh();
  return { status: "error", ...details };
}

export async function addMember(gymId: string, _previous: AddMemberState, formData: FormData): Promise<AddMemberState> {
  return saveMember(gymId, formData, false);
}

export async function intakeMember(gymId: string, _previous: AddMemberState, formData: FormData): Promise<AddMemberState> {
  return saveMember(gymId, formData, true);
}

async function saveMember(gymId: string, formData: FormData, resolveProfile: boolean): Promise<AddMemberState> {
  if (typeof gymId !== "string") return formError({ message: "Gym Admin access is required to add members." });
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") {
    return formError({
      message: access.kind === "unavailable" ? "We couldn’t verify your gym access. Try again."
        : "Gym Admin access is required to add members.",
    });
  }

  if (!(formData instanceof FormData) || ["gym_id", "user_id", "status"].some((field) => formData.has(field))) {
    return formError({ message: "This submission contains unsupported fields. Reopen Add member and try again." });
  }

  const input = { fullName: readMemberText(formData, "fullName"), memberNumber: readMemberText(formData, "memberNumber") };
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return formError({
      errors: { fullName: fieldErrors.fullName?.[0], memberNumber: fieldErrors.memberNumber?.[0] },
      values: { fullName: input.fullName?.slice(0, 1000) ?? "", memberNumber: input.memberNumber?.slice(0, 1000) ?? "" },
    });
  }

  const { membership, supabase } = access;
  const values = parsed.data;
  const saveError = { values, message: "We couldn’t confirm the save. Check the directory before trying again." };
  const member: CreatedMember = { full_name: values.fullName, member_number: values.memberNumber };
  try {
    // PostgREST includes the protected primary key in a mutation's RETURNING clause when a row is requested.
    const { error, status } = await supabase.from("members").insert({
      gym_id: membership.gymId,
      ...member,
    }, { defaultToNull: false });

    if (error?.code === "23505") {
      return formError({ values, errors: { memberNumber: "This member number already exists in this gym." } });
    }
    if (error?.code === "42501") {
      return formError({ values, message: "Member creation is unavailable. Write permissions may still be pending, or your gym access may have changed." });
    }
    if (error || status !== 201) return formError(saveError);
  } catch {
    return formError(saveError);
  }

  revalidatePath(membersDirectoryHref(membership.gymId));
  if (resolveProfile) {
    // The insert has committed. A failed read should leave the successful save visible.
    try {
      const { data, error } = await supabase.from("members").select("id")
        .eq("gym_id", membership.gymId).eq("member_number", member.member_number).maybeSingle();
      const found = z.uuid().safeParse(data?.id);
      if (!error && found.success) member.id = found.data;
    } catch {
      // The directory remains a safe recovery path for locating the saved record.
    }
  }
  return { status: "success", member };
}
