"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readVerifiedSession } from "@/lib/auth/session";
import { readPlatformAccess, requirePlatformPermission } from "@/lib/platform/access";
import { acceptFields, issueFields, provisionFields, statusFields, type PlatformFormState } from "@/lib/platform/model";
import { createServerSupabaseClient, signalBrowserSessionChange } from "@/lib/supabase/server";

const denied = { status: "error", message: "This action requires current platform permission and a verified security code." } as const;
const unavailable = { status: "error", message: "We couldn’t verify the operation. Reload before trying again." } as const;

function invalid(error: z.ZodError): PlatformFormState {
  const fields = Object.fromEntries(error.issues.map(issue => [String(issue.path[0]), issue.message]));
  return { status: "error", message: "Check the highlighted fields and try again.", fields };
}

async function change(client: Awaited<ReturnType<typeof createServerSupabaseClient>>, operation: string,
  args: Record<string, unknown>, confirmations: Record<string, string>): Promise<PlatformFormState> {
  try {
    const { data, error } = await client.rpc(operation, args);
    if (error) return error.code === "42501" ? denied : unavailable;
    if (typeof data === "string" && Object.hasOwn(confirmations, data)) {
      refresh();
      return { status: "success", message: confirmations[data] };
    }
    if (data === "invalid") return { status: "error", message: "Check the supplied settings and try again." };
    if (data === "rate_limited") return { status: "error", message: "Platform request limit reached. Try again in a minute." };
    if (data === "conflict") return { status: "error", message: "The identifier is in use or the record changed. Reload and check the latest state." };
    return unavailable;
  } catch {
    return unavailable;
  }
}

export async function provisionGym(_state: PlatformFormState, form: FormData): Promise<PlatformFormState> {
  const user = await requirePlatformPermission("provision");
  if (!user) return denied;
  const values = Object.fromEntries(["request","displayName","slug","timezone","currency","email","state"].map(name => {
    const value = form.get(name);
    return [name, typeof value === "string" ? value : ""];
  }));
  const input = provisionFields.safeParse(values);
  const preserved = Object.fromEntries(Object.entries(values).map(([key,value]) => [key,value.slice(0,254)]));
  if (!input.success) return { ...invalid(input.error), values: preserved };
  const { request, displayName, slug, timezone, currency, email, state } = input.data;
  const result = await change(user.supabase, "platform_provision", {
    p_request: request, p_name: displayName, p_slug: slug, p_timezone: timezone, p_currency: currency, p_email: email, p_initial_state: state,
  }, { created: "Gym prepared. Share the invitation after the recipient has confirmed their Auth account.", unchanged: "This gym was already prepared." });
  return result.status === "error" ? { ...result, values: preserved } : result;
}

export async function changeGymStatus(gym: string, expected: string, state: string, _previous: PlatformFormState, form: FormData): Promise<PlatformFormState> {
  const user = await requirePlatformPermission("gym_status");
  if (!user) return denied;
  if (form.get("confirm") !== "yes") return { status: "error", message: "Confirm the access change before submitting." };
  const input = statusFields.safeParse({ gym, expected, state, reason: form.get("reason") });
  if (!input.success) return invalid(input.error);
  return change(user.supabase, "platform_gym_status", {
    p_gym: input.data.gym, p_expected: input.data.expected, p_state: input.data.state, p_reason: input.data.reason,
  }, { updated: state === "active" ? "Gym access restored." : "Gym access suspended." });
}

export async function issueInvitation(gym: string, expected: string, _state: PlatformFormState, form: FormData): Promise<PlatformFormState> {
  const user = await requirePlatformPermission("provision");
  if (!user) return denied;
  const input = issueFields.safeParse({ gym, expected, request: form.get("request"), email: form.get("email") });
  if (!input.success) return invalid(input.error);
  return change(user.supabase, "platform_manage_invitation", {
    p_gym: input.data.gym, p_request: input.data.request, p_expected: input.data.expected || null, p_email: input.data.email, p_action: "issue",
  }, { issued: "Invitation prepared. Share the new link with the intended recipient.", unchanged: "This invitation was already prepared." });
}

export async function cancelInvitation(gym: string, invitation: string): Promise<PlatformFormState> {
  const user = await requirePlatformPermission("provision");
  if (!user) return denied;
  if (!z.uuid().safeParse(gym).success || !z.uuid().safeParse(invitation).success) return unavailable;
  return change(user.supabase, "platform_manage_invitation", {
    p_gym: gym, p_request: null, p_expected: invitation, p_email: null, p_action: "cancel",
  }, { cancelled: "Invitation cancelled.", unchanged: "This invitation was already cancelled." });
}

export async function acceptInvitation(invitation: string, _state: PlatformFormState, form: FormData): Promise<PlatformFormState> {
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated") return unavailable;
  const input = acceptFields.safeParse({ invitation, displayName: form.get("displayName") });
  if (!input.success) return invalid(input.error);
  let outcome: unknown;
  try {
    const { data, error } = await user.supabase.rpc("platform_accept", { p_invitation: input.data.invitation, p_name: input.data.displayName });
    if (error) return unavailable;
    outcome = data;
  } catch {
    return unavailable;
  }
  if (outcome === "accepted" || outcome === "already_accepted") redirect("/account");
  return {
    status: "error",
    message: outcome === "expired" ? "This invitation expired. Ask the platform operator for a new link."
      : outcome === "rate_limited" ? "Invitation request limit reached. Try again in a minute."
      : "This invitation is unavailable for your account. Check the invited email address and contact the platform operator.",
  };
}

export async function verifyInvitationEmail(invitation: string, _state: PlatformFormState, form: FormData): Promise<PlatformFormState> {
  const input = z.object({
    invitation: z.uuid(), email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    code: z.string().trim().regex(/^\d{6,10}$/),
  }).safeParse({ invitation, email: form.get("email"), code: form.get("code") });
  const failed = { status: "error", message: "The email code could not be verified. Check your Auth invitation or request help." } as const;
  if (!input.success) return failed;
  try {
    const client = await createServerSupabaseClient({ writable: true });
    const current = await readVerifiedSession(client);
    if (current.kind !== "missing") return failed;
    const { data, error } = await client.auth.verifyOtp({ email: input.data.email, token: input.data.code, type: "invite" });
    if (error?.status === 429) return { status: "error", message: "Too many verification attempts. Wait a few minutes and try again." };
    if (error || !data.user?.email_confirmed_at || data.user.is_anonymous || !data.session) return failed;
  } catch {
    return failed;
  }
  await signalBrowserSessionChange();
  redirect("/platform/join/" + input.data.invitation);
}

export async function verifyPlatformMfa(_state: PlatformFormState, form: FormData): Promise<PlatformFormState> {
  return verifyOperatorCode(form,false);
}

export async function refreshAccountAccessMfa(_state: PlatformFormState,form:FormData):Promise<PlatformFormState> {
  return verifyOperatorCode(form,true);
}

async function verifyOperatorCode(form:FormData,renew:boolean):Promise<PlatformFormState> {
  const user = await requireAuthenticatedUser();
  if(user.kind!=="authenticated") return denied;
  const access=await readPlatformAccess(user);
  if(renew ? access.kind!=="ready" || !(access.permissions.includes("account_access") || access.permissions.includes("identity_suspend")) || !access.permissions.includes("identity_directory")
    : access.kind!=="step_up") return denied;
  const code = z.string().trim().regex(/^\d{6}$/).safeParse(form.get("code"));
  if (!code.success) return { status: "error", message: "Enter the six-digit code from your authenticator.", fields: { code: "Use six digits." } };
  try {
    const client = await createServerSupabaseClient({ writable: true });
    const factors = await client.auth.mfa.listFactors();
    const factor = factors.data?.totp[0];
    if (factors.error || !factor) return { status: "error", message: "A verified authenticator is required. Contact the platform account custodian." };
    const verification = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data });
    if (verification.error?.status === 429) return { status: "error", message: "Too many verification attempts. Wait a few minutes and try again." };
    if (verification.error) return { status: "error", message: "The security code could not be verified. Use the current code from your authenticator." };
    const session = await readVerifiedSession(client);
    if (session.kind !== "account" || session.userId !== user.id || session.assurance !== "aal2") return unavailable;
  } catch {
    return unavailable;
  }
  redirect(renew?"/platform/users":"/platform");
}

export async function changeTenantAccountAccess(gym:string,target:string,revision:number|null,_previous:PlatformFormState,form:FormData):Promise<PlatformFormState> {
  refresh();
  const operator=await requirePlatformPermission("account_access");
  if(!operator || target===operator.id) return denied;
  const reason=form.get("reason");
  if(!z.uuid().safeParse(gym).success || !z.uuid().safeParse(target).success || form.getAll("reason").length!==1
    || form.getAll("confirm").length!==1 || form.get("confirm")!=="yes"
    || (revision===null ? !["policy_review","client_request"].includes(String(reason))
      : !z.number().int().positive().safeParse(revision).success || reason!=="access_restored")) {
    return {status:"error",message:"Confirm the selected access change and reason."};
  }
  try {
    const {data,error}=await operator.supabase.rpc("platform_account_access",{
      p_gym:gym,p_user:target,p_suspend:revision===null,p_expected:revision,p_reason:reason,
    });
    if(error?.code==="42501") return denied;
    if(!error && data==="updated") return {status:"success",message:revision===null?"Gym access suspended.":"Gym access restored."};
    if(data==="step_up") return {status:"error",message:"Verify a current authenticator code above, then review the account and try again."};
    if(data==="last_admin") return {status:"error",message:"This gym needs another active Gym Admin before suspending this account."};
    if(data==="protected") return {status:"error",message:"This account requires the separate operator access process."};
    if(data==="stale") return {status:"error",message:"The membership or suspension changed. Reload the directory to review its latest state."};
    return unavailable;
  } catch {
    return unavailable;
  }
}

export async function changeApplicationAccess(target:string,revision:number,suspend:boolean,_previous:PlatformFormState,form:FormData):Promise<PlatformFormState> {
  refresh();
  const operator=await requirePlatformPermission("identity_suspend");
  if(!operator || operator.id===target) return denied;
  const reason=form.get("reason");
  if(!z.uuid().safeParse(target).success || !z.number().int().min(0).max(2147483646).safeParse(revision).success
    || typeof suspend!=="boolean" || form.getAll("reason").length!==1 || form.getAll("confirm").length!==1 || form.get("confirm")!=="yes"
    || (suspend?!["policy_review","client_request"].includes(String(reason)):reason!=="access_restored"))
    return {status:"error",message:"Confirm the application access change and select its reason."};
  try {
    const {data,error}=await operator.supabase.rpc("platform_identity_control",{p_user:target,p_expected:revision,p_suspend:suspend,p_reason:reason});
    if(error?.code==="42501") return denied;
    if(!error&&data==="updated") return {status:"success",message:suspend?"Application access suspended.":"Application access restored."};
    if(data==="step_up") return {status:"error",message:"Verify a current authenticator code and try again."};
    if(data==="protected") return {status:"error",message:"This identity requires the separate operator recovery process."};
    if(data==="last_admin") return {status:"error",message:"At least one gym needs another active administrator first."};
    if(data==="stale") return {status:"error",message:"Access changed since this page opened. Reload and review the current status."};
  } catch { /* The directory can be safely reloaded. */ }
  return unavailable;
}

export async function addPlatformSupportNote(gym:string,request:string,_previous:PlatformFormState,form:FormData):Promise<PlatformFormState> {
  refresh();
  const operator=await requirePlatformPermission("support_notes");
  if(!operator) return denied;
  const body=z.string().trim().min(1).max(1200).safeParse(form.get("body"));
  if(!body.success || form.getAll("body").length!==1 || !z.uuid().safeParse(gym).success || !z.uuid().safeParse(request).success)
    return {status:"error",message:"Enter an operational note of up to 1,200 characters."};
  try {
    const {data,error}=await operator.supabase.rpc("platform_add_support_note",{p_gym:gym,p_request:request,p_body:body.data});
    if(error?.code==="42501") return denied;
    if(!error&&data===true) return {status:"success",message:"Support note saved."};
  } catch { /* Keep the form available for an authorized retry. */ }
  return unavailable;
}
