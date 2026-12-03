import { z } from "zod";

export const stages = ["new", "contacted", "trial_scheduled", "trial_completed", "converted", "lost"] as const;
export const stageLabels = {
  new: "New", contacted: "Contacted", trial_scheduled: "Trial scheduled", trial_completed: "Trial completed",
  converted: "Converted", lost: "Lost",
};
export const sources = ["walk_in", "website", "referral", "event", "other"] as const;
export const sourceLabels = { walk_in: "Walk-in", website: "Website", referral: "Referral", event: "Event", other: "Other" };
export const referralStates = ["attributed", "pending", "approved", "rejected"] as const;
export const referralLabels = { attributed: "Awaiting conversion", pending: "Pending review", approved: "Approved", rejected: "Declined" };
export const trialLabels = { scheduled: "Scheduled", checked_in: "Checked in", completed: "Completed", no_show: "No show", cancelled: "Cancelled" };
export const taskLabels = { open: "Open", done: "Completed", cancelled: "Cancelled" };

const id = z.uuid();
const text = z.string();
const time = z.iso.datetime({ offset: true });
const day = z.iso.date();
const count = z.int().nonnegative();
const revision = z.int().positive().max(2_147_483_647);
const staffChoice = z.object({ id, name: text, role: z.enum(["gym_admin", "trainer"]) });
const stage = z.enum(stages);
const source = z.enum(sources);
const referralState = z.enum(referralStates);
const taskRow = z.object({ id, due_on: day, summary: text, state: z.enum(["open", "done", "cancelled"]),
  reminded_at: time.nullable(), staff_name: text.nullable() });
const metrics = z.object({ leads: count, converted: count, trial_completed: count, trial_converted: count, due: count });
const envelope = z.object({ timezone: text.nullable(), today: day.nullable(), staff: z.array(staffChoice) });

export const pipelineSchema = envelope.extend({ metrics, data: z.array(z.object({ id, name: text, stage, source,
  next_due: day.nullable(), updated_at: time })) });
export const followupsSchema = envelope.extend({ data: z.array(taskRow.extend({ lead_id: id, name: text, revision })) });
export const programsSchema = envelope.extend({ data: z.array(z.object({ id, title: text, active: z.boolean() })) });
export const codesSchema = envelope.extend({ data: z.array(z.object({ id, code: text, created_at: time, title: text,
  full_name: text, member_number: text, active: z.boolean(), points: count })) });
export const referralsSchema = envelope.extend({ data: z.array(z.object({ lead_id: id, name: text, revision,
  state: referralState, attributed_at: time, referrer: text, title: text, points: count })) });
export const detailSchema = envelope.extend({ data: z.object({
  lead: z.object({ id, name: text, email: text.nullable(), phone: text.nullable(), source, interests: text, stage, revision,
    staff_id: id.nullable(), converted_member: id.nullable(), created_at: time, updated_at: time }),
  converted_number: text.nullable(),
  similar_leads: z.array(z.object({ id, name: text, stage })),
  similar_members: z.array(z.object({ id, full_name: text, member_number: text, status: z.enum(["active", "archived"]) })),
  activity: z.array(z.object({ id_str: text, kind: text, note: text.nullable(), occurred_at: time, actor: text.nullable() })),
  tasks: z.array(taskRow),
  trials: z.array(z.object({ id, visit_at: time, timezone: text, status: z.enum(["scheduled", "checked_in", "completed", "no_show", "cancelled"]),
    check_in_at: time.nullable() })),
  referral: z.object({ state: referralState, program: text, code: text, referrer: text, points: count, reviewed_at: time.nullable() }).nullable(),
}) });

export const crmPageSize = 12;
export const crmViews = ["pipeline", "followups", "referrals", "programs", "codes"] as const;
export type CrmView = typeof crmViews[number];
export type StaffChoice = z.infer<typeof staffChoice>;
export type CrmDetail = z.infer<typeof detailSchema>;
export type CrmTask = z.infer<typeof taskRow>;
export const crmHref = (gym: string) => `/gyms/${gym}/admin/leads`;

const required = (max: number) => text.trim().min(1).max(max);
const empty = z.literal("");
const note = required(2000);
const code = text.trim().toUpperCase().pipe(z.string().regex(/^[A-F0-9]{16}$/));
const memberNumber = required(60).transform(value => value.toUpperCase());
const leadFields = {
  name: required(120), email: text.trim().toLowerCase().pipe(z.union([empty, z.email().max(254)])),
  phone: text.trim().pipe(z.union([empty, z.e164()])), source, interests: text.trim().max(500), staff: z.union([id, empty]),
};
export const crmCommands = {
  lead_create: z.strictObject({ ...leadFields, note: text.trim().max(2000), code: z.union([empty, code]) }),
  lead_edit: z.strictObject(leadFields),
  lead_note: z.strictObject({ note }),
  lead_stage: z.strictObject({ stage: z.enum(["contacted", "lost"]) }),
  task_create: z.strictObject({ summary: required(200), day, staff: z.union([id, empty]) }),
  task_close: z.strictObject({ id, state: z.enum(["done", "cancelled"]) }),
  task_remind: z.strictObject({ id }),
  trial_schedule: z.strictObject({ start: text.regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/), occurrence: z.enum(["", "earlier", "later"]) }),
  trial_transition: z.strictObject({ id, state: z.enum(["checked_in", "completed", "no_show", "cancelled"]) }),
  convert: z.strictObject({ mode: z.enum(["existing", "walk_in"]), number: memberNumber, confirm_name: z.literal("yes").optional() }),
  program_create: z.strictObject({ title: required(100) }),
  program_state: z.strictObject({ id, state: z.enum(["active", "inactive"]) }),
  code_create: z.strictObject({ id, number: memberNumber }),
  refer: z.strictObject({ code }),
  review: z.strictObject({ decision: z.enum(["approved", "rejected"]), note }),
};
export type CrmCommand = keyof typeof crmCommands;
