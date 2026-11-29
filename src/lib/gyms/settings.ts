import { z } from "zod";

import { gymCurrencies } from "./currencies";

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const dayField = (day: number, part: "mode" | "opens" | "closes") => `hours-${day}-${part}`;

const timePattern = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const zonePattern = /^(UTC|[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+)$/;
const currencySet = new Set(gymCurrencies);

function isIanaTimezone(zone: string) {
  if (!zonePattern.test(zone) || /^(posix|right)\//.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const timezoneSchema = z.string().refine(isIanaTimezone, "Choose a valid IANA timezone.");
const currencySchema = z.string().refine((value) => currencySet.has(value), "Choose a supported ISO currency.");
const daySchema = z.object({
  mode: z.enum(["open", "closed"]),
  opens: z.string(),
  closes: z.string(),
}).superRefine(({ mode, opens, closes }, context) => {
  if (mode === "closed") return;
  const hasOpening = timePattern.test(opens);
  const hasClosing = timePattern.test(closes);
  if (!hasOpening) context.addIssue({ code: "custom", path: ["opens"], message: "Enter an opening time." });
  if (!hasClosing) context.addIssue({ code: "custom", path: ["closes"], message: "Enter a closing time." });
  if (hasOpening && hasClosing && closes <= opens) {
    context.addIssue({ code: "custom", path: ["closes"], message: "Closing time must be later on the same day." });
  }
});

export const gymSettingsSchema = z.object({
  displayName: z.string().trim().min(1, "Enter a gym display name.")
    .refine((name) => Array.from(name).length <= 200, "Use 200 characters or fewer.")
    .refine((name) => !/\p{Cc}/u.test(name), "Remove control characters from the display name."),
  timezone: timezoneSchema,
  currency: z.string().trim().toUpperCase().pipe(currencySchema),
  days: z.array(daySchema).length(weekdays.length),
});

const updatedAtSchema = z.iso.datetime({ offset: true });

export const gymSettingsRowSchema = z.object({
  gyms: z.object({ name: z.string().min(1) }),
  timezone: timezoneSchema,
  currency: currencySchema,
  opening_hours: z.array(z.tuple([z.string().regex(timePattern), z.string().regex(timePattern)])
    .refine(([opens, closes]) => opens < closes).nullable()).length(weekdays.length),
  updated_at: updatedAtSchema,
});

export const gymSettingsEditTokenSchema = z.union([z.literal(""), updatedAtSchema]);

export type GymSettingsValues = {
  displayName: string;
  timezone: string;
  currency: string;
  days: { mode: string; opens: string; closes: string }[];
};

export type GymSettingsState =
  | { status: "idle" }
  | { status: "error"; message: string; errors?: Record<string, string>; values?: GymSettingsValues; editToken?: string }
  | { status: "stale" }
  | { status: "success" };

export function gymSettingsHref(gymId: string) {
  return `/gyms/${gymId}/admin/settings`;
}
