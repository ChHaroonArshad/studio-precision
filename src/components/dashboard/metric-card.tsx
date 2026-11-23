import type { LucideIcon } from "lucide-react";
import type { HTMLAttributes } from "react";

import { AnimatedValue } from "@/components/ui/animated-value";
import { cn } from "@/lib/utils";

type MetricCardProps = {
  label: string;
  value: string;
  detail: string;
  trend?: string;
  icon: LucideIcon;
  accent?: "sage" | "gold" | "neutral";
  featured?: boolean;
  delay?: number;
  className?: HTMLAttributes<HTMLElement>["className"];
};

export function MetricCard({
  label,
  value,
  detail,
  trend,
  icon: Icon,
  accent = "neutral",
  featured = false,
  delay = 0,
  className,
}: MetricCardProps) {
  return (
    <article
      className={cn(
        "motion-control group relative flex h-full min-h-44 flex-col justify-between overflow-hidden p-5 transition-[background-color,color] sm:p-6 lg:min-h-48",
        featured
          ? "bg-sage-deep text-white"
          : "bg-surface-raised text-foreground hover:bg-surface",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <p className={cn("type-card-title", featured ? "text-white/72" : "text-muted-foreground")}>
          {label}
        </p>
        <span
          className={cn(
            "motion-control flex size-10 shrink-0 items-center justify-center rounded-full transition-[transform,background-color] group-hover:-translate-y-0.5 group-hover:rotate-3",
            featured && "bg-white/10 text-white",
            !featured && accent === "sage" && "bg-sage-soft text-sage-deep",
            !featured && accent === "gold" && "bg-gold-soft text-gold-deep",
            !featured && accent === "neutral" && "bg-surface-muted text-muted-foreground",
          )}
        >
          <Icon aria-hidden="true" className="size-[18px]" />
        </span>
      </div>
      <div className="mt-8">
        <AnimatedValue
          className={cn("text-[2.65rem] font-extrabold leading-none", featured ? "text-white" : "text-foreground")}
          delay={delay}
        >
          {value}
        </AnimatedValue>
        <div className={cn("mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs", featured && "text-white/65")}>
          {trend ? (
            <span className={cn("font-extrabold", featured ? "text-gold-soft" : "text-sage-deep")}>
              {trend}
            </span>
          ) : null}
          <span className={featured ? undefined : "text-muted-foreground"}>{detail}</span>
        </div>
      </div>
    </article>
  );
}
