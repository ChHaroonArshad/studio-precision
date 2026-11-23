import { cn } from "@/lib/utils";

type AvatarProps = {
  initials: string;
  className?: string;
  label?: string;
};

export function Avatar({ initials, className, label }: AvatarProps) {
  return (
    <span
      aria-label={label}
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold-soft text-xs font-bold text-gold-deep",
        className,
      )}
      role={label ? "img" : undefined}
    >
      {initials}
    </span>
  );
}
