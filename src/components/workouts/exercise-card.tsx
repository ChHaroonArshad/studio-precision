import { CirclePlay, Dumbbell, Timer } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { studioImage, type Exercise } from "@/lib/workouts/model";

export function ExerciseCard({exercise,children}:{exercise:Omit<Exercise,"id">;children?:ReactNode}) {
  const Icon=exercise.kind==="timed"?Timer:Dumbbell;
  return <Card className="h-full min-w-0 overflow-hidden rounded-2xl">
    <div className="relative isolate flex h-28 items-end overflow-hidden bg-[#293f35] p-4 text-white sm:h-32">
      {exercise.image_ref==="studio-floor" ? <>
        <Image alt="" src={studioImage} fill sizes="(min-width: 1040px) 400px, (min-width: 640px) 50vw, 100vw" className="-z-20 object-cover object-center" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#182a23]/90 to-[#182a23]/30" />
      </> : <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,#527364_0%,transparent_78%)]" />}
      <span className="grid size-10 place-items-center rounded-xl border border-[#eddbad]/30 bg-[#f4e3bd]/10 text-[#f4e3bd]"><Icon aria-hidden="true" className="size-5" /></span>
      <span className="ml-auto rounded-full border border-white/25 bg-[#24392f]/90 px-2.5 py-1 text-xs font-bold text-[#f5e5c4]">{exercise.kind==="timed"?"Timed":"Repetitions"}</span>
    </div>
    <div className="space-y-3 p-4 sm:p-5">
      <h3 className="text-lg leading-snug font-extrabold tracking-tight text-foreground [overflow-wrap:anywhere]">{exercise.name}</h3>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant="sage" className="rounded-full [overflow-wrap:anywhere]">{exercise.muscle_group}</Badge>
        <Badge variant="gold" className="rounded-full [overflow-wrap:anywhere]">{exercise.equipment}</Badge>
      </div>
      <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{exercise.instructions}</p>
      {exercise.video_id?<Button asChild size="sm" variant="secondary"><a href={'https://www.youtube.com/watch?v='+exercise.video_id}
        target="_blank" rel="noopener noreferrer" aria-label={`Watch demonstration for ${exercise.name} on YouTube (opens in a new tab)`}>
        <CirclePlay aria-hidden="true" />Watch demo</a></Button>:null}
      {children}
    </div>
  </Card>;
}
