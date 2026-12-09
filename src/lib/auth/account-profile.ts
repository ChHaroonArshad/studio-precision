import { z } from "zod";

export const accountProfileInput = z.object({
  fullName: z.string().trim().min(1, "Enter your display name.").max(200, "Use 200 characters or fewer.")
    .regex(/\P{C}/u, "Enter your display name.").refine(value => !/[\u0000-\u001f\u007f-\u009f]/u.test(value), "Use a single line."),
  phone: z.string().trim().max(40, "Use 40 characters or fewer.")
    .refine(value => value === "" || (/^\+?[\d ().-]+$/.test(value) && /\d/.test(value)), "Enter a phone number, with country code if needed."),
});

export const accountProfileRow = z.object({ id: z.uuid(), full_name: z.string(), phone: z.string().nullable() });
export const accountProfileFields = "id,full_name,phone";

export type AccountProfileState = {
  status: "idle" | "saved" | "error";
  message?: string;
  fields?: { fullName?: string; phone?: string };
};
