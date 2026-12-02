import { z } from "zod";

import { gymSettingsSchema } from "@/lib/gyms/settings";

export const platformPermission = z.enum(["overview", "provision", "gym_status", "audit"]);
export const platformAccessSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ready"), permissions: z.array(platformPermission) }),
  z.object({ kind: z.literal("step_up") }),
  z.object({ kind: z.literal("denied") }),
]);

const gymState = z.enum(["active", "suspended"]);
const instant = z.iso.datetime({ offset: true });
const id = z.uuid();
const count = z.number().int().nonnegative();
const staffEmail = z.email("Enter a valid email address.").max(254);
const invitation = z.object({ id, email: staffEmail, expires_at: instant, state: z.enum(["pending", "expired"]) });

export const dashboardSchema = z.object({
  gyms: z.array(z.object({
    id, name: z.string(), slug: z.string(), status: gymState, updated_at: instant,
    onboarding: z.enum(["established", "awaiting_admin", "complete"]), memberships: count, invitation: invitation.nullable(),
  })).max(13),
  stats: z.object({ total: count, active: count, suspended: count, onboarding: count, memberships: count, pending: count }),
  activity: z.array(z.object({
    id, actor_id: id.nullable(), gym_id: id.nullable(), target_id: id.nullable(), action: z.string(),
    reason_code: z.string().nullable(), occurred_at: instant,
  })).max(20),
});

export type PlatformDashboard = z.infer<typeof dashboardSchema>;
export type PlatformPermission = z.infer<typeof platformPermission>;
export type PlatformGym = PlatformDashboard["gyms"][number];
export const platformFieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep aria-invalid:border-danger sm:text-sm motion-reduce:transition-none";

export const provisionFields = gymSettingsSchema.pick({ displayName: true, timezone: true, currency: true }).extend({
  request: id, slug: z.string().trim().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens."),
  email: z.string().trim().toLowerCase().pipe(staffEmail), state: gymState,
});
export const statusFields = z.object({
  gym: id, expected: instant, state: gymState, reason: z.enum(["client_request", "policy_review", "access_restored"]),
});
export const issueFields = z.object({
  gym: id, request: id, expected: z.union([id, z.literal("")]),
  email: z.string().trim().toLowerCase().pipe(staffEmail),
});
export const acceptFields = z.object({ invitation: id, displayName: gymSettingsSchema.shape.displayName });

export type PlatformFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fields?: Record<string, string | undefined>;
  values?: Record<string, string | undefined>;
};
export const initialPlatformForm: PlatformFormState = { status: "idle" };
