import type { InputHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

type FormFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & {
  error?: string;
  hint?: string;
  icon?: ReactNode;
  label: string;
};

export const authInputClassName =
  "motion-control h-12 w-full rounded-md border bg-surface-raised px-4 text-base font-medium text-foreground outline-none transition-[border-color,box-shadow,background-color] placeholder:text-muted/75 hover:border-border-strong focus:border-sage-deep focus:ring-4 focus:ring-sage-soft/80 disabled:cursor-not-allowed disabled:opacity-55";

export function FormField({ error, hint, icon, id, label, name, ...props }: FormFieldProps) {
  const inputId = id ?? name;
  const descriptionId = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;

  return (
    <div>
      <label className="mb-2 block text-sm font-bold text-foreground" htmlFor={inputId}>
        {label}
      </label>
      <div className="relative">
        {icon ? (
          <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-muted-foreground">
            {icon}
          </span>
        ) : null}
        <input
          aria-describedby={descriptionId}
          aria-invalid={Boolean(error)}
          className={cn(authInputClassName, icon && "pl-11", error && "border-danger focus:border-danger focus:ring-danger-soft")}
          id={inputId}
          name={name}
          {...props}
        />
      </div>
      {error ? (
        <p className="mt-1.5 text-sm font-semibold text-danger" id={`${inputId}-error`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-sm text-muted-foreground" id={`${inputId}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
