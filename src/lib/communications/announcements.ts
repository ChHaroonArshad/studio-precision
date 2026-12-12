import { z } from "zod";

export const audiences = ["all", "plan", "selected"] as const;
export const announcementStatus = z.enum(["draft", "published", "archived"]);
export const announcementFields = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(120),
  message: z.string().trim().min(1, "Enter a message.").max(2000),
  audience: z.enum(audiences),
  plan: z.union([z.uuid(), z.literal("")]),
  numbers: z.array(z.string().min(1).max(60)).max(50),
  starts: z.iso.date(),
  expires: z.iso.date(),
}).superRefine((value, ctx) => {
  if (value.expires <= value.starts) ctx.addIssue({ code: "custom", path: ["expires"], message: "Choose a date after publication." });
  if (value.audience === "plan" && !value.plan) ctx.addIssue({ code: "custom", path: ["plan"], message: "Choose a plan." });
  if (value.audience === "selected" && !value.numbers.length) ctx.addIssue({ code: "custom", path: ["numbers"], message: "Enter at least one member number." });
  if (new Set(value.numbers).size !== value.numbers.length) ctx.addIssue({ code: "custom", path: ["numbers"], message: "Enter each member number once." });
});

export const announcementBoard = z.object({
  timezone: z.string().nullable(),
  items: z.array(z.object({
    id: z.uuid(), title: z.string(), message: z.string(), status: announcementStatus,
    publish_on: z.iso.date(), expires_on: z.iso.date(), timezone: z.string(),
    revision: z.number().int().positive().nullable(), audience: z.enum(audiences).nullable(), plan_id: z.uuid().nullable(),
    member_numbers: z.array(z.string()).nullable(), recipient_count: z.number().int().nonnegative().nullable(),
    published_at: z.iso.datetime({ offset: true }).nullable(), archived_at: z.iso.datetime({ offset: true }).nullable(),
  })).max(13),
});
export type Announcement = z.infer<typeof announcementBoard>["items"][number];
export const announcementGroups = z.array(z.object({
  id:z.uuid(),name:z.string(),revision:z.number().int().positive(),numbers:z.array(z.string()).max(50),
})).max(100);
export type AnnouncementGroup = z.infer<typeof announcementGroups>[number];
export type AnnouncementState = {
  status: "idle" | "success" | "error";
  message?: string;
  errors?: Partial<Record<keyof z.input<typeof announcementFields>, string[]>>;
};
