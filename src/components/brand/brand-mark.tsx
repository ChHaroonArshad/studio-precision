import { cn } from "@/lib/utils";

type BrandMarkProps = {
  className?: string;
  compact?: boolean;
};

export function BrandMark({ className, compact = false }: BrandMarkProps) {
  return (
    <div className={cn("flex items-center gap-3.5", className)}>
      <span className="relative flex size-10 shrink-0 items-center justify-center border border-gold/55 bg-surface-raised text-sm font-extrabold text-foreground shadow-sm">
        SP
        <span className="absolute -bottom-px left-1/2 h-px w-5 -translate-x-1/2 bg-gold" />
      </span>
      {!compact ? (
        <span className="min-w-0">
          <span className="block font-display text-[1.45rem] font-normal leading-none text-foreground">
            Studio Precision
          </span>
          <span className="mt-1.5 block text-xs font-semibold text-muted-foreground">
            Management Suite
          </span>
        </span>
      ) : null}
    </div>
  );
}
