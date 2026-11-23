import Image from "next/image";
import { Sparkles } from "lucide-react";

export function StudioInsight() {
  return (
    <section
      aria-labelledby="studio-insight-title"
      className="relative flex min-h-[21rem] items-end overflow-hidden rounded-lg border border-foreground/10 bg-foreground p-6 shadow-soft sm:p-8 lg:p-10"
    >
      <Image
        alt="A refined strength studio with dumbbells, a training bench, and cable equipment"
        className="object-cover object-center"
        fill
        priority={false}
        sizes="(min-width: 1280px) 64vw, 100vw"
        src="/images/studio-floor.webp"
      />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(31,28,24,0.9)_0%,rgba(31,28,24,0.78)_38%,rgba(31,28,24,0.12)_78%)]" />
      <div className="relative max-w-xl text-white">
        <div className="type-label mb-5 flex items-center gap-2 text-gold-soft">
          <Sparkles aria-hidden="true" className="size-4" />
          Studio intelligence
        </div>
        <h2 className="font-display text-4xl font-normal leading-[1.02] sm:text-5xl" id="studio-insight-title">
          Precision means seeing what deserves attention.
        </h2>
        <p className="type-body mt-5 max-w-md text-white/72">
          Renewal risk is concentrated in four members this week. A personal follow-up today keeps the experience considered.
        </p>
      </div>
    </section>
  );
}
