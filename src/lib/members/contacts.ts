import { z } from "zod";

const phoneInput = /^\+?[0-9(). -]+$/;
const normalizedPhone = /^\+?[0-9]{7,15}$/;

export const memberContactSchema = z.object({
  contactEmail: z.string({ error: "Enter one email address." }).max(254, "Use 254 characters or fewer.")
    .transform(value => value.trim().toLowerCase())
    .refine(value => !value || z.email().safeParse(value).success, "Enter a valid email address."),
  contactPhone: z.string({ error: "Enter one phone number." }).max(64, "Use 64 characters or fewer.")
    .transform(value => value.trim())
    .refine(value => !value || phoneInput.test(value), "Use digits and an optional leading +.")
    .refine(value => !value || normalizedPhone.test(value.replace(/[(). -]/g, "")), "Enter 7 to 15 digits.")
    .transform(value => value.replace(/[(). -]/g, "")),
});

export type MemberContactFields = z.input<typeof memberContactSchema>;

export function readMemberContacts(data: FormData, optional = false) {
  function read(name: keyof MemberContactFields) {
    const values = data.getAll(name);
    if (optional && values.length === 0) return "";
    return values.length === 1 && typeof values[0] === "string" ? values[0] : undefined;
  }
  return { contactEmail: read("contactEmail"), contactPhone: read("contactPhone") };
}

export function contactFormValues(input: ReturnType<typeof readMemberContacts>): MemberContactFields {
  return { contactEmail: input.contactEmail?.slice(0, 254) ?? "", contactPhone: input.contactPhone?.slice(0, 64) ?? "" };
}

export function contactPhoneFragment(search: string) {
  if (!phoneInput.test(search)) return undefined;
  const digits = search.replace(/[^0-9]/g, "");
  return digits.length >= 3 && digits.length <= 15 ? digits : undefined;
}
