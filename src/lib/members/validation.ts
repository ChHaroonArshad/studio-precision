import "server-only";

import { z } from "zod";

function memberText(label: string, limit: number) {
  return z.string({ error: `Enter the ${label}.` }).trim().min(1, `Enter the ${label}.`)
    .refine((value) => Array.from(value).length <= limit, `Use ${limit} characters or fewer.`)
    .refine((value) => value.isWellFormed() && !value.includes("\0"), "Remove invalid characters.");
}

export const memberNameSchema = memberText("full name", 200);
export const memberNumberSchema = memberText("member number", 60);

export function readMemberText(formData: FormData, name: "fullName" | "memberNumber") {
  const entries = formData.getAll(name);
  return entries.length === 1 && typeof entries[0] === "string" ? entries[0] : undefined;
}
