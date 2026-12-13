import { z } from "zod";

import { gymSettingsSchema } from "@/lib/gyms/settings";
import { parseReportRange } from "@/lib/reports/model";

export const platformPermission = z.enum(["overview", "provision", "gym_status", "audit", "identity_directory", "account_access",
  "identity_suspend", "owner_identity", "support_notes"]);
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
    created_at:instant.optional(),
    onboarding: z.enum(["established", "awaiting_admin", "complete"]), memberships: count, invitation: invitation.nullable(),
  })).max(13),
  stats: z.object({ total: count, active: count, suspended: count, onboarding: count, memberships: count, pending: count }),
  activity: z.array(z.object({
    id, actor_id: id.nullable(), gym_id: id.nullable(), target_id: id.nullable(), action: z.string(),
    reason_code: z.string().nullable(), occurred_at: instant,
  })).max(20),
  period:z.object({
    from:z.iso.date(),to:z.iso.date(),today:z.iso.date(),registrations:count,active_at_close:count.nullable(),alerts:count.nullable(),
    trend:z.array(z.object({day:z.iso.date(),registrations:count,active:count.nullable()})).min(1).max(366),
    recent:z.array(z.object({id,name:z.string(),created_at:instant})).max(5),
  }).optional(),
});

export type PlatformDashboard = z.infer<typeof dashboardSchema>;
export type PlatformPermission = z.infer<typeof platformPermission>;
export type PlatformGym = PlatformDashboard["gyms"][number];
const platformDirectory=z.object({
  status:z.enum(["all","active","suspended","onboarding"]),
  sort:z.enum(["name","newest","oldest"]),
});
export type PlatformDirectory=z.infer<typeof platformDirectory>&{from?:string;to?:string};
export function parsePlatformDirectory(query:Record<string,unknown>):PlatformDirectory|null {
  const dates=parseReportRange(query.from,query.to);
  const filters=platformDirectory.safeParse({status:query.status??"all",sort:query.sort??"name"});
  return dates&&filters.success?{...dates,...filters.data}:null;
}
export function platformDirectorySearch(search: string, page: number, filters: PlatformDirectory) {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (page > 1) params.set("page", String(page));
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.sort !== "name") params.set("sort", filters.sort);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  return params.size ? "?" + params : "";
}
export const platformGymDetailSchema = dashboardSchema.shape.gyms.element
  .omit({ invitation: true })
  .extend({
    created_at: instant,
    initial_admin_email: staffEmail.nullable(),
    activity: dashboardSchema.shape.activity.element.omit({ actor_id: true, gym_id: true, target_id: true }).array().max(20).nullable(),
  });
export const platformFieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep aria-invalid:border-danger sm:text-sm motion-reduce:transition-none";
export const platformAccountStatus = z.enum(["active", "unverified", "suspended"]);
export const platformTenantRole = z.enum(["gym_admin", "trainer", "member"]);
export const platformUsersSchema = z.array(z.object({
  id, full_name: z.string().nullable(), email: z.string().nullable(), email_verified: z.boolean(),
  status: platformAccountStatus, membership_count: count,
  application_suspended: z.boolean().optional(), application_revision: count.nullish(),
  memberships: z.array(z.object({
    gym_id: id, gym_name: z.string(), role: platformTenantRole,
    status: z.enum(["active", "revoked"]), gym_status: gymState,
    suspension_revision:z.number().int().positive().nullish(),
  })).max(12),
})).max(21);
export const platformGymSupportSchema = z.object({
  owner: z.object({full_name:z.string().nullable(),email:z.string().nullable()}).nullable(),
  notes: z.array(z.object({id,actor_id:id,body:z.string(),created_at:instant})).max(20).nullable(),
});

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
