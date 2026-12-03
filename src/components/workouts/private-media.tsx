"use client";

import { useId, useState } from "react";
import Image from "next/image";
import { CirclePlay, ImageOff } from "lucide-react";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";

export function PrivateExerciseMedia({ src, kind, description }: {
  src: string; kind: "photo" | "thumbnail" | "clip"; description: string;
}) {
  const [open, setOpen] = useState(kind !== "clip");
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const id = useId();
  // MOTION: Reveal a requested demonstration without autoplay and honor reduced motion.
  return <OperationReveal className="min-w-0 space-y-2 rounded-xl border border-border bg-background/70 p-3">
    {failed ? <p role="status" className="flex gap-2 text-sm text-muted-foreground"><ImageOff className="size-4 shrink-0" aria-hidden="true" />
      Media is unavailable. Read the written cues below.</p> : open ? <>
      {loading && <p role="status" className="text-xs text-muted-foreground">Loading exercise media</p>}
      {kind === "clip"
        ? <video src={src} controls playsInline preload="metadata" aria-describedby={id} className="aspect-video w-full rounded-lg bg-[#24392f]"
          onLoadedMetadata={() => setLoading(false)} onError={() => { setFailed(true); setLoading(false); }} />
        : <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-surface-muted">
          <Image src={src} unoptimized fill alt={description} sizes="(min-width: 768px) 45vw, 90vw" className="object-contain"
            onLoad={() => setLoading(false)} onError={() => { setFailed(true); setLoading(false); }} />
        </div>}
    </> : <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
      <CirclePlay aria-hidden="true" /> Open demonstration clip
    </Button>}
    <p id={id} className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{description}</p>
  </OperationReveal>;
}
