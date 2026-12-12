import { z } from "zod";

import { minimumNewPasswordLength } from "@/lib/auth/form-state";
import { gymSettingsSchema } from "@/lib/gyms/settings";

export const onboardingName = z.string().trim().min(1).max(150).refine(name => !/\p{Cc}/u.test(name));
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const slug = z.string().trim().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const ownerProfile = gymSettingsSchema.pick({ displayName: true, timezone: true, currency: true }).extend({
  owner: onboardingName, slug, confirm: z.literal("yes"),
}).strict();
export const ownerSignup = ownerProfile.extend({
  email: email.refine(value => value.endsWith(".test"), "Use a synthetic email address ending in .test."),
  password: z.string().min(minimumNewPasswordLength).max(128),
});
export const tenantInvitationRole = z.enum(["trainer", "member"]);
export const invitationProof = z.string().regex(/^[0-9a-f]{64}$/);
export const invitedSignup = z.strictObject({
  token: invitationProof,
  name: onboardingName,
  email: email.refine(value => value.endsWith(".test")),
  password: z.string().min(minimumNewPasswordLength).max(128),
});
export const tenantInvitation = z.strictObject({
  email, role: tenantInvitationRole, member: z.union([z.uuid(), z.literal("")]),
}).refine(value => value.role === "member" || !value.member, { path: ["member"] });
export const invitationResponse = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("disabled") }),
  z.object({ kind: z.literal("ready"), rows: z.array(z.object({
    id: z.uuid(), email, role: tenantInvitationRole, member_id: z.uuid().nullable(), expires_at: z.iso.datetime({ offset: true }),
    disposition: z.enum(["accepted", "revoked", "expired", "pending"]),
  })).max(50) }),
]);
export type OnboardingState = { status: "idle" | "error" | "success"; message?: string; saved?: Record<string, string> };

export function submittedOnboardingFields(form: FormData, names: readonly string[]) {
  const userFields = [...form.keys()].filter(name => !name.startsWith("$ACTION_"));
  if (userFields.some(name => !names.includes(name)) || new Set(userFields).size !== userFields.length) return null;
  return Object.fromEntries(names.map(name => [name, form.get(name) ?? ""]));
}
