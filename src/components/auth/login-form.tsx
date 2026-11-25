"use client";

import Link from "next/link";
import { Info, Mail, RotateCcw } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState, type FormEvent } from "react";

import { AuthActionButton } from "@/components/auth/auth-action-button";
import { FormField } from "@/components/auth/form-field";
import { FormReveal } from "@/components/auth/form-reveal";
import { PasswordField } from "@/components/auth/password-field";
import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type LoginFormProps = {
  mode?: "login" | "recovery";
};

type LoginErrors = {
  email?: string;
  password?: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm({ mode = "login" }: LoginFormProps) {
  const recovery = mode === "recovery";
  const prefersReducedMotion = useReducedMotion();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({});
  const [notice, setNotice] = useState<string | null>(null);

  function validateEmail(value: string) {
    if (!value.trim()) return "Enter your email address.";
    if (!emailPattern.test(value)) return "Enter a valid email address.";
    return undefined;
  }

  function validatePassword(value: string) {
    return value ? undefined : "Enter your password.";
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;

    const nextErrors: LoginErrors = {
      email: validateEmail(email),
      password: recovery ? undefined : validatePassword(password),
    };

    setErrors(nextErrors);
    setNotice(null);

    if (Object.values(nextErrors).some(Boolean)) {
      requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }

    setNotice(
      recovery
        ? "Password recovery is not connected in this UI phase. No email was sent."
        : "Authentication is not connected in this UI phase. No sign-in was attempted.",
    );
  }

  return (
    <motion.div
      animate={prefersReducedMotion ? undefined : { opacity: [0.7, 1], x: recovery ? [10, 0] : [-6, 0] }}
      initial={false}
      transition={{ duration: studioMotion.reveal, ease: studioEase }}
    >
      <div className={cn("mb-8", recovery && "mb-6")}>
        <p className="type-label text-sage-deep">{recovery ? "Account recovery" : "Welcome back"}</p>
        <h2 className="mt-2 text-[clamp(2rem,5vw,2.75rem)] font-semibold leading-[1.12] tracking-[-0.035em] text-foreground">
          {recovery ? "Reset your password" : "Sign in to your studio"}
        </h2>
        <p className="mt-3 max-w-lg text-base leading-7 text-muted-foreground">
          {recovery
            ? "Enter the email address associated with your account to begin the recovery process."
            : "Use your Studio Precision credentials to continue to the management workspace."}
        </p>
      </div>

      {recovery ? (
        <FormReveal className="mb-5" order={0}>
          <div className="flex gap-3 rounded-md border border-gold/30 bg-gold-soft/50 p-4 text-sm leading-6 text-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-gold-deep" />
            <p><span className="font-bold">Preview mode.</span> Recovery requests are not sent yet.</p>
          </div>
        </FormReveal>
      ) : null}

      <form className={cn("space-y-5", recovery && "rounded-lg border border-border/90 bg-surface p-5 shadow-soft sm:p-6")} noValidate onSubmit={handleSubmit}>
        <FormReveal order={recovery ? 1 : 0}>
          <FormField
            autoComplete="email"
            error={errors.email}
            icon={<Mail aria-hidden="true" className="size-4" />}
            inputMode="email"
            label="Email address"
            name="email"
            onBlur={() => setErrors((current) => ({ ...current, email: validateEmail(email) }))}
            onChange={(event) => {
              setEmail(event.target.value);
              if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
              setNotice(null);
            }}
            placeholder="you@example.com"
            required
            type="email"
            value={email}
          />
        </FormReveal>

        {!recovery ? (
          <FormReveal order={1}>
            <PasswordField
              autoComplete="current-password"
              error={errors.password}
              labelAction={
                <Link className="rounded-sm text-sm font-bold text-sage-deep underline-offset-4 hover:underline" href="/login?mode=recovery">
                  Forgot password?
                </Link>
              }
              onBlur={() => setErrors((current) => ({ ...current, password: validatePassword(password) }))}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
                setNotice(null);
              }}
              placeholder="Enter your password"
              required
              value={password}
            />
          </FormReveal>
        ) : null}

        <FormReveal order={2}>
          <AuthActionButton className="w-full" type="submit">
            Continue
          </AuthActionButton>
        </FormReveal>
      </form>

      <AnimatePresence initial={false}>
        {notice ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="mt-5 flex gap-3 rounded-md border border-gold/30 bg-gold-soft/55 p-4 text-sm leading-6 text-foreground"
            exit={{ opacity: 0, y: -4 }}
            initial={{ opacity: 0, y: 6 }}
            role="status"
            transition={{ duration: studioMotion.control, ease: studioEase }}
          >
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-gold-deep" />
            <span>{notice}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <FormReveal className="mt-8 border-t border-border pt-6 text-center text-sm text-muted-foreground" order={3}>
        {recovery ? (
          <Link className="inline-flex items-center gap-2 rounded-sm font-bold text-sage-deep hover:underline" href="/login">
            <RotateCcw aria-hidden="true" className="size-4" />
            Return to sign in
          </Link>
        ) : (
          <p>
            Planning a new studio workspace?{" "}
            <Link className="rounded-sm font-bold text-sage-deep underline-offset-4 hover:underline" href="/signup">
              Request access
            </Link>
          </p>
        )}
      </FormReveal>
    </motion.div>
  );
}
