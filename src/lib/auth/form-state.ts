export type AuthField = "email" | "password" | "confirmation";

export type AuthFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  errors?: Partial<Record<AuthField, string>>;
};

export const initialAuthFormState: AuthFormState = { status: "idle" };
export const minimumNewPasswordLength = 8;

export function validateEmail(value: string) {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email address.";
}

export function validatePassword(value: string) {
  if (!value) return "Enter your password.";
}

export function validateNewPassword(password: string, confirmation: string) {
  return {
    password: password.length < minimumNewPasswordLength
      ? `Use at least ${minimumNewPasswordLength} characters.`
      : undefined,
    confirmation: !confirmation
      ? "Confirm your new password."
      : confirmation !== password ? "The passwords must match." : undefined,
  };
}
