"use client";

import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { useState } from "react";

import { authInputClassName } from "@/components/auth/form-field";
import { cn } from "@/lib/utils";

type PasswordFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> & {
  error?: string;
  label?: string;
  labelAction?: ReactNode;
};

export function PasswordField({ error, id = "password", label = "Password", labelAction, name = "password", ...props }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const errorId = `${id}-error`;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <label className="block text-sm font-bold text-foreground" htmlFor={id}>
          {label}
        </label>
        {labelAction}
      </div>
      <div className="relative">
        <LockKeyhole aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
          className={cn(authInputClassName, "px-11", error && "border-danger focus:border-danger focus:ring-danger-soft")}
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          {...props}
        />
        <button
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="motion-control absolute right-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sage-soft hover:text-sage-deep"
          onClick={() => setVisible((current) => !current)}
          type="button"
        >
          {visible ? <EyeOff aria-hidden="true" className="size-[18px]" /> : <Eye aria-hidden="true" className="size-[18px]" />}
        </button>
      </div>
      {error ? (
        <p className="mt-1.5 text-sm font-semibold text-danger" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
