import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex min-h-56 flex-col items-center justify-center border border-dashed border-border-strong bg-background/45 p-8 text-center",
        className,
      )}
    >
      <span className="mb-4 flex size-10 items-center justify-center rounded-full bg-sage-soft text-sage-deep">
        {icon}
      </span>
      <h3 className="type-subsection-title text-foreground">{title}</h3>
      <p className="type-body mt-2 max-w-sm text-muted-foreground">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
