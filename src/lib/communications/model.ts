import { z } from "zod";

export const communicationChannels = ["in_app", "email", "sms", "whatsapp"] as const;
export const communicationCategories = ["transactional", "service", "marketing"] as const;
export const communicationTemplates = {
  announcement_published: { title: "New gym announcement", text: "Your gym posted an update for you.", destination: "/announcements" },
  membership_assigned: { title: "Membership assigned", text: "Review your new membership dates and plan details.", destination: "/membership" },
  membership_renewed: { title: "Membership renewed", text: "Review the dates of your next membership term.", destination: "/membership" },
  membership_expiring: { title: "Membership expiring soon", text: "Review your membership and its expiry date.", destination: "/membership" },
  membership_expired: { title: "Membership expired", text: "Open your membership to review your options.", destination: "/membership" },
  workout_assigned: { title: "Workout assigned", text: "Your trainer added a workout to your plan.", destination: "/workouts" },
  booking_confirmed: { title: "Class booking confirmed", text: "Your reservation is listed in your classes.", destination: "/classes" },
  class_waitlist_offer: { title: "Class waitlist offer", text: "A seat was offered from the waitlist. Open Classes to check its current status and deadline.", destination: "/classes" },
  crm_follow_up: { title: "Lead follow-up due", text: "Review due tasks in the lead follow-up queue.", destination: "/leads?view=followups&stage=due" },
  class_cancelled: { title: "Class cancelled", text: "A class on your schedule has been cancelled.", destination: "/classes" },
  class_rescheduled: { title: "Class rescheduled", text: "Check the schedule for the updated start time.", destination: "/classes" },
  class_reminder: { title: "Class coming up", text: "Open your class schedule for the start time.", destination: "/classes" },
  payment_recorded: { title: "Payment recorded", text: "Your gym recorded a payment. See your receipt in billing.", destination: "/billing" },
  payment_settled: { title: "Online payment verified", text: "Your payment settled and your receipt is available in billing.", destination: "/billing" },
  payment_reversed: { title: "Payment reversed", text: "Your billing history shows the reversal and updated balance.", destination: "/billing" },
  billing_due: { title: "Membership balance reminder", text: "Check billing for the outstanding balance and payment options.", destination: "/billing" },
  trainer_assigned: { title: "Trainer assignment added", text: "Your training workspace has an updated assignment.", destination: "" },
  trainer_ended: { title: "Trainer assignment ended", text: "Open your workspace to review your current training arrangements.", destination: "" },
} as const;

const kind = z.enum(Object.keys(communicationTemplates) as [keyof typeof communicationTemplates, ...(keyof typeof communicationTemplates)[]]);
const channel = z.enum(communicationChannels);
const category = z.enum(communicationCategories);
const timestamp = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();

export const inboxResponse = z.object({
  unread: count,
  timezone: z.string().nullable(),
  items: z.array(z.object({
    id: z.uuid(), kind, category, day: z.iso.date(), created_at: timestamp, read: z.boolean(),
  })),
  preferences: z.array(z.object({ channel, category, enabled: z.boolean(), updated_at: timestamp })),
  verified: z.object({ email: z.boolean(), sms: z.boolean(), whatsapp: z.boolean() }),
});

export const deliveryResponse = z.object({
  timezone: z.string().nullable(),
  rules: z.object({
    membership_days: z.array(z.number()), class_minutes: z.array(z.number()), billing_reminders: z.boolean(),
    quiet_start: z.string(), quiet_end: z.string(),
  }),
  counts: z.object({ queued: count, accepted: count, failed: count, delivered: count }),
  usage: z.array(z.object({ channel, used: count, enabled: z.boolean() })),
  history: z.array(z.object({
    id: z.uuid(), kind, channel, state: z.enum(["queued", "leased", "accepted", "delivered", "failed", "cancelled"]),
    attempts: count, generation: count, reason: z.string().nullable(), updated_at: timestamp,
    audit: z.array(z.object({ id: z.uuid(), activity: z.string(), reason: z.string().nullable(), recorded_at: timestamp })),
  })),
});

export type InboxData = z.infer<typeof inboxResponse>;
export type DeliveryData = z.infer<typeof deliveryResponse>;
export const notificationPageSize = 12;
export const channelLabels = { in_app: "In-app", email: "Email", sms: "SMS", whatsapp: "WhatsApp" };
