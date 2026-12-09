"use server";

import { revalidatePath } from "next/cache";

import { accountProfileFields, accountProfileInput, accountProfileRow, type AccountProfileState } from "@/lib/auth/account-profile";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";

const unavailable: AccountProfileState = { status: "error", message: "Could not save your profile. Reload the page and try again." };

export async function saveAccountProfile(_state: AccountProfileState, form: FormData): Promise<AccountProfileState> {
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated") return unavailable;

  const allowed = new Set(["fullName", "phone"]);
  if ([...form.keys()].some(key => !key.startsWith("$ACTION_") && !allowed.has(key))
    || [...allowed].some(key => form.getAll(key).length !== 1)) return unavailable;
  const parsed = accountProfileInput.safeParse({ fullName: form.get("fullName"), phone: form.get("phone") });
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    return { status: "error", fields: { fullName: fields.fullName?.[0], phone: fields.phone?.[0] } };
  }

  const { id, supabase } = user;
  const values = { full_name: parsed.data.fullName, phone: parsed.data.phone || null };
  try {
    const current = await supabase.from("profiles").select("id").eq("id", id).maybeSingle();
    if (current.error || (current.data && current.data.id !== id)) return unavailable;
    const write = current.data
      ? supabase.from("profiles").update(values).eq("id", id)
      : supabase.from("profiles").insert(values);
    const result = await write.select(accountProfileFields).single();
    const saved = accountProfileRow.safeParse(result.data);
    if (result.error || !saved.success || saved.data.id !== id) return unavailable;
  } catch {
    return unavailable;
  }

  revalidatePath("/profile");
  return { status: "saved", message: "Your profile was saved." };
}
