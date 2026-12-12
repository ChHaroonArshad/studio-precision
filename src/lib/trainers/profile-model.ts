import { z } from "zod";
import { memberContactSchema } from "@/lib/members/contacts";

export const trainerProfileSchema = memberContactSchema.extend({
  specialty:z.string().trim().max(120,"Use 120 characters or fewer.").refine(value=>!/[\u0000-\u001f\u007f]/.test(value),"Remove unsupported characters."),
  qualifications:z.string().trim().max(1000,"Use 1,000 characters or fewer.").refine(value=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),"Remove unsupported characters."),
  experience:z.string().trim().refine(value=>value==="" || (/^\d{1,2}$/.test(value) && Number(value)<=80),
    "Enter a whole number from 0 to 80."),
});

export type TrainerProfileValues = z.input<typeof trainerProfileSchema>;
