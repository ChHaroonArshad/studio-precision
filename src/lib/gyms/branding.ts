import { z } from "zod";

export const brandLogos = ["summit", "stride", "orbit"] as const;
export const defaultBrandColors = { primary: "#405348", accent: "#75582E" };

export function brandLuminance(color: string) {
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function isBrandColor(color: string) {
  return color.length === 7 && /^#[0-9A-F]{6}$/.test(color) && brandLuminance(color) <= 0.15;
}

const color = z.string().refine(isBrandColor, "Use a dark six-digit hex color for readable contrast.").nullable();
const text = (min: number, max: number) => z.string().min(min).max(max)
  .refine((v) => !/[\u0000-\u001f\u007f-\u009f<>]/.test(v) && v.trim() === v, "Use plain text without brackets or control characters.").nullable();
export const gymBrandSchema = z.object({
  display_name: text(2, 72), tagline: text(1, 120), logo: z.enum(brandLogos).nullable(),
  primary_color: color, accent_color: color,
  contact_email: z.string().max(120).regex(/^[A-Za-z0-9_+.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/, "Enter a valid email address.").nullable(),
  contact_phone: z.string().regex(/^\+[1-9][0-9]{6,14}$/, "Use an international number, such as +442079460123.").nullable(),
}).strict();
export const gymBrandRow = gymBrandSchema.extend({ revision: z.number().int().positive() });
export type GymBrand = z.infer<typeof gymBrandSchema>;
export type GymBrandRow = z.infer<typeof gymBrandRow>;
export type WorkspaceBrand = { gymName: string; brand: GymBrand | null; logoHref?: string };

export const blankBrand: GymBrand = {
  display_name: null, tagline: null, logo: null, primary_color: null, accent_color: null, contact_email: null, contact_phone: null,
};

export type BrandingState = { outcome: "idle" | "saved" | "error" | "stale"; message: string; revision?: number; values?: GymBrand; fields?: Partial<Record<keyof GymBrand, string[]>> };

export const brandingHref = (gym: string) => `/gyms/${gym}/admin/settings/branding`;
