"use client";

import Link from "next/link";
import { Building2, ChevronDown, Info, Mail, MapPin, ShieldCheck, UserRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState, type FormEvent } from "react";

import { AuthActionButton } from "@/components/auth/auth-action-button";
import { FormField, authInputClassName } from "@/components/auth/form-field";
import { FormReveal } from "@/components/auth/form-reveal";
import { studioEase, studioMotion } from "@/lib/motion";
import { useStudioReducedMotion } from "@/lib/use-studio-reduced-motion";
import { cn } from "@/lib/utils";

type SignupValues = {
  email: string;
  location: string;
  memberRange: string;
  name: string;
  studio: string;
};

type SignupErrors = Partial<Record<keyof SignupValues | "consent", string>>;
type SignupStep = 1 | 2;

const initialValues: SignupValues = {
  email: "",
  location: "",
  memberRange: "",
  name: "",
  studio: "",
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignupForm() {
  const [values, setValues] = useState(initialValues);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [step, setStep] = useState<SignupStep>(1);
  const formRef = useRef<HTMLFormElement>(null);
  const prefersReducedMotion = useStudioReducedMotion();

  function fieldError(field: keyof SignupValues, value: string) {
    if (!value.trim()) return "This field is required.";
    if (field === "email" && !emailPattern.test(value)) return "Enter a valid email address.";
    return undefined;
  }

  function updateField(field: keyof SignupValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
    setNotice(null);
  }

  function focusFirstInvalid() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  }

  function handleNext() {
    const nextErrors: SignupErrors = {
      email: fieldError("email", values.email),
      name: fieldError("name", values.name),
    };

    setErrors((current) => ({ ...current, ...nextErrors }));
    setNotice(null);

    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalid();
      return;
    }

    setStep(2);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: SignupErrors = {
      consent: consent ? undefined : "Confirm that you understand the review process.",
      location: fieldError("location", values.location),
      memberRange: fieldError("memberRange", values.memberRange),
      studio: fieldError("studio", values.studio),
    };

    setErrors((current) => ({ ...current, ...nextErrors }));
    setNotice(null);

    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalid();
      return;
    }

    setNotice("This is an onboarding UI preview. No account, gym tenant or privileged role was created.");
  }

  return (
    <div>
      <div className="mb-6">
        <p className="type-label text-sage-deep">Private onboarding</p>
        <h2 className="mt-2 text-[clamp(2rem,5vw,2.75rem)] font-semibold leading-[1.12] tracking-[-0.035em] text-foreground">
          Request studio access
        </h2>
        <p className="mt-3 max-w-lg text-base leading-7 text-muted-foreground">
          Share a few details so we can shape the right workspace for your studio.
        </p>
      </div>

      <FormReveal className="mb-5" order={0}>
        <div className="flex gap-3 rounded-md border border-sage/25 bg-sage-soft/65 p-3.5 text-sm leading-6 text-foreground">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-sage-deep" />
          <p>
            <span className="font-bold">Access is reviewed.</span> Owner self-registration and privileged role assignment are not enabled.
          </p>
        </div>
      </FormReveal>

      <div aria-live="polite" className="mb-5 flex items-end justify-between gap-4 border-b border-border pb-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted">Step {step} of 2</p>
          <p className="mt-1 text-sm font-bold text-foreground">{step === 1 ? "Personal information" : "Studio information"}</p>
        </div>
        <div aria-hidden="true" className="flex w-24 gap-1.5">
          <span className="h-1 flex-1 rounded-full bg-sage-deep" />
          <motion.span
            animate={{ backgroundColor: step === 2 ? "var(--sage-deep)" : "var(--border)" }}
            className="h-1 flex-1 rounded-full"
            transition={{ duration: studioMotion.control, ease: studioEase }}
          />
        </div>
      </div>

      <form className="min-h-72" noValidate onSubmit={handleSubmit} ref={formRef}>
        {step === 1 ? (
            <motion.div
              animate={prefersReducedMotion ? undefined : { opacity: [0.68, 1], x: [-10, 0] }}
              className="space-y-5"
              initial={false}
              key="personal"
              transition={{ duration: studioMotion.control, ease: studioEase }}
            >
              <div className="grid gap-5 sm:grid-cols-2">
                <FormReveal order={0}>
                  <FormField
                    autoComplete="name"
                    error={errors.name}
                    icon={<UserRound aria-hidden="true" className="size-4" />}
                    label="Your name"
                    name="name"
                    onBlur={() => setErrors((current) => ({ ...current, name: fieldError("name", values.name) }))}
                    onChange={(event) => updateField("name", event.target.value)}
                    placeholder="Amina Malik"
                    required
                    value={values.name}
                  />
                </FormReveal>
                <FormReveal order={1}>
                  <FormField
                    autoComplete="email"
                    error={errors.email}
                    icon={<Mail aria-hidden="true" className="size-4" />}
                    inputMode="email"
                    label="Email address"
                    name="email"
                    onBlur={() => setErrors((current) => ({ ...current, email: fieldError("email", values.email) }))}
                    onChange={(event) => updateField("email", event.target.value)}
                    placeholder="you@example.com"
                    required
                    type="email"
                    value={values.email}
                  />
                </FormReveal>
              </div>
              <FormReveal order={2}>
                <AuthActionButton className="w-full" onClick={handleNext} type="button">Continue</AuthActionButton>
              </FormReveal>
            </motion.div>
          ) : (
            <motion.div
              animate={prefersReducedMotion ? undefined : { opacity: [0.68, 1], x: [10, 0] }}
              className="space-y-5"
              initial={false}
              key="studio"
              transition={{ duration: studioMotion.control, ease: studioEase }}
            >
              <FormReveal order={0}>
                <FormField
                  autoComplete="organization"
                  error={errors.studio}
                  icon={<Building2 aria-hidden="true" className="size-4" />}
                  label="Studio or gym name"
                  name="studio"
                  onBlur={() => setErrors((current) => ({ ...current, studio: fieldError("studio", values.studio) }))}
                  onChange={(event) => updateField("studio", event.target.value)}
                  placeholder="Atelier House"
                  required
                  value={values.studio}
                />
              </FormReveal>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormReveal order={1}>
                  <FormField
                    autoComplete="address-level2"
                    error={errors.location}
                    icon={<MapPin aria-hidden="true" className="size-4" />}
                    label="City or region"
                    name="location"
                    onBlur={() => setErrors((current) => ({ ...current, location: fieldError("location", values.location) }))}
                    onChange={(event) => updateField("location", event.target.value)}
                    placeholder="Lahore, Pakistan"
                    required
                    value={values.location}
                  />
                </FormReveal>

                <FormReveal order={2}>
                  <div>
                    <label className="mb-2 block text-sm font-bold text-foreground" htmlFor="memberRange">Active members</label>
                    <div className="relative">
                      <select
                        aria-describedby={errors.memberRange ? "memberRange-error" : undefined}
                        aria-invalid={Boolean(errors.memberRange)}
                        className={cn(authInputClassName, "appearance-none pr-11", errors.memberRange && "border-danger focus:border-danger focus:ring-danger-soft")}
                        id="memberRange"
                        name="memberRange"
                        onBlur={() => setErrors((current) => ({ ...current, memberRange: fieldError("memberRange", values.memberRange) }))}
                        onChange={(event) => updateField("memberRange", event.target.value)}
                        required
                        value={values.memberRange}
                      >
                        <option value="">Select a range</option>
                        <option value="under-100">Under 100</option>
                        <option value="100-499">100–499</option>
                        <option value="500-999">500–999</option>
                        <option value="1000-plus">1,000+</option>
                      </select>
                      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    </div>
                    {errors.memberRange ? <p className="mt-1.5 text-sm font-semibold text-danger" id="memberRange-error" role="alert">{errors.memberRange}</p> : null}
                  </div>
                </FormReveal>
              </div>

              <FormReveal order={3}>
                <div>
                  <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface px-4 py-3 transition-colors hover:border-sage/60" htmlFor="consent">
                    <input
                      aria-describedby={errors.consent ? "consent-error" : undefined}
                      aria-invalid={Boolean(errors.consent)}
                      checked={consent}
                      className="mt-1 size-4 shrink-0 accent-[var(--sage-deep)]"
                      id="consent"
                      onChange={(event) => {
                        setConsent(event.target.checked);
                        if (errors.consent) setErrors((current) => ({ ...current, consent: undefined }));
                        setNotice(null);
                      }}
                      type="checkbox"
                    />
                    <span className="text-sm leading-6 text-muted-foreground">
                      I understand this request does not create an account or assign an administrative role.
                    </span>
                  </label>
                  {errors.consent ? <p className="mt-1.5 text-sm font-semibold text-danger" id="consent-error" role="alert">{errors.consent}</p> : null}
                </div>
              </FormReveal>

              <FormReveal className="grid grid-cols-[0.72fr_1.28fr] gap-3" order={4}>
                <AuthActionButton onClick={() => setStep(1)} type="button" variant="secondary">Back</AuthActionButton>
                <AuthActionButton type="submit">Preview request</AuthActionButton>
              </FormReveal>
            </motion.div>
          )}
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

      <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
        Already have approved access?{" "}
        <Link className="rounded-sm font-bold text-sage-deep underline-offset-4 hover:underline" href="/login">Sign in</Link>
      </p>
    </div>
  );
}
