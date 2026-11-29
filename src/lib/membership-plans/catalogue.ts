import { gymCurrencies } from "@/lib/gyms/currencies";

export const planDurations = [
  { months: 1, label: "Monthly" },
  { months: 3, label: "Quarterly" },
  { months: 12, label: "Yearly" },
] as const;

export const planPageSize = 12;
export const maxPlanPriceMinor = 999_999_999_999;
export const planCurrencyForeignKey = "membership_plans_gym_currency_fkey";
export type PlanStatus = "active" | "inactive";

const supportedCurrencies = new Set(gymCurrencies);
// ISO 4217 List One, SIX, 2026-09-17. Keep in sync with the migration's precision constraint.
const zeroDecimals = new Set("BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split(" "));
const threeDecimals = new Set("BHD IQD JOD KWD LYD OMR TND".split(" "));

export function planCurrencyDigits(currency: string) {
  if (!supportedCurrencies.has(currency)) return null;
  if (zeroDecimals.has(currency)) return 0;
  return threeDecimals.has(currency) ? 3 : 2;
}

export function parsePlanPrice(price: string, digits: number) {
  const match = /^([0-9]{1,12})(?:\.([0-9]{1,3}))?$/.exec(price.trim());
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  if (fraction.length > digits) return null;

  const minor = BigInt(whole + fraction.padEnd(digits, "0"));
  return minor > BigInt(0) && minor <= BigInt(maxPlanPriceMinor) ? minor.toString() : null;
}

export function formatPlanPrice(minor: string, currency: string, digits: number) {
  const amount = minor.padStart(digits + 1, "0");
  const whole = digits ? amount.slice(0, -digits) : amount;
  const fraction = digits ? "." + amount.slice(-digits) : "";
  return currency + " " + new Intl.NumberFormat("en").format(BigInt(whole)) + fraction;
}

export function membershipPlansHref(gymId: string, page = 1) {
  const path = `/gyms/${gymId}/admin/membership-plans`;
  return page > 1 ? path + "?page=" + page : path;
}

export function cataloguePage(value?: string | string[]) {
  return typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : 1;
}
