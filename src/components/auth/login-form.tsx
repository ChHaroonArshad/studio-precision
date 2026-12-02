"use client";

import Link from "next/link";
import { Mail, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { useActionState, useState, type FormEvent } from "react";

import { requestPasswordReset, signIn } from "@/app/(auth)/actions";
import { AuthActionButton } from "@/components/auth/auth-action-button";
import { AuthFormNotice } from "@/components/auth/auth-form-notice";
import { FormField } from "@/components/auth/form-field";
import { FormReveal } from "@/components/auth/form-reveal";
import { PasswordField } from "@/components/auth/password-field";
import { initialAuthFormState, validateEmail, validatePassword, type AuthFormState } from "@/lib/auth/form-state";
import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";
import { cn } from "@/lib/utils";

type LoginFormProps = {
  mode?: "login" | "recovery";
  notice?: string;
};

export function LoginForm({ mode = "login", notice }: LoginFormProps) {
  const recovery = mode === "recovery";
  const prefersReducedMotion = useStudioReducedMotion();
  const action = recovery ? requestPasswordReset : signIn;
  const [state, formAction, pending] = useActionState(action, initialAuthFormState, recovery ? "/login?mode=recovery" : "/login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<NonNullable<AuthFormState["errors"]>>({});
  const [dismissedState, setDismissedState] = useState<AuthFormState>();
  const result = state === dismissedState ? initialAuthFormState : state;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const values = new FormData(form);
    const nextErrors = {
      email: validateEmail(String(values.get("email") ?? "")),
      password: recovery ? undefined : validatePassword(String(values.get("password") ?? "")),
    };
    setErrors(nextErrors);

    if (nextErrors.email || nextErrors.password) {
      event.preventDefault();
      setDismissedState(state);
      requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
    }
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
            ? "Enter the email address associated with your account to request a reset link."
            : "Use your Studio Precision credentials to continue to the management workspace."}
        </p>
      </div>

      {notice ? <AuthFormNotice className="mb-5" message={notice} /> : null}

      <form action={formAction} aria-busy={pending} className={cn("space-y-5", recovery && "rounded-lg border border-border/90 bg-surface p-5 shadow-soft sm:p-6")} noValidate onSubmit={handleSubmit}>
        <FormReveal order={0}>
          <FormField
            autoComplete="email"
            error={errors.email ?? result.errors?.email}
            icon={<Mail aria-hidden="true" className="size-4" />}
            inputMode="email"
            label="Email address"
            name="email"
            onChange={(event) => {
              setEmail(event.target.value);
              if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
              setDismissedState(state);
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
              error={errors.password ?? result.errors?.password}
              labelAction={
                <Link className="rounded-sm text-sm font-bold text-sage-deep underline-offset-4 hover:underline" href="/login?mode=recovery">
                  Forgot password?
                </Link>
              }
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
                setDismissedState(state);
              }}
              placeholder="Enter your password"
              required
              value={password}
            />
          </FormReveal>
        ) : null}

        <FormReveal order={recovery ? 1 : 2}>
          <AuthActionButton className="w-full" disabled={pending} type="submit">
            {recovery ? (pending ? "Requesting link…" : "Send reset link") : (pending ? "Signing in…" : "Sign in")}
          </AuthActionButton>
        </FormReveal>
      </form>

      <AuthFormNotice className="mt-5" error={result.status === "error"} message={pending ? undefined : result.message} />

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
