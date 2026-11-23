import { Clock3, UsersRound } from "lucide-react";

import { AttendanceRing } from "@/components/dashboard/attendance-ring";
import { AnimatedValue } from "@/components/ui/animated-value";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export function AttendanceSummary() {
  return (
    <Card className="h-full">
      <CardHeader>
        <p className="type-label text-sage-deep">Today&apos;s attendance</p>
        <h2 className="type-section-title mt-1 text-foreground">A healthy rhythm</h2>
      </CardHeader>
      <CardContent className="pt-5">
        <div className="flex flex-col items-center gap-7 sm:flex-row sm:items-stretch lg:flex-col xl:flex-row">
          <AttendanceRing />

          <div className="grid w-full grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:flex-1">
            <div className="bg-surface p-4">
              <UsersRound aria-hidden="true" className="size-4 text-sage-deep" />
              <AnimatedValue className="mt-4 text-3xl font-extrabold">186</AnimatedValue>
              <p className="mt-1 text-xs text-muted-foreground">Check-ins</p>
            </div>
            <div className="bg-surface p-4">
              <Clock3 aria-hidden="true" className="size-4 text-gold-deep" />
              <AnimatedValue className="mt-4 text-3xl font-extrabold" delay={0.08}>42</AnimatedValue>
              <p className="mt-1 text-xs text-muted-foreground">Inside now</p>
            </div>
            <div className="col-span-2 bg-surface px-4 py-3">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-muted-foreground">Peak period</span>
                <span className="font-bold text-foreground">5:00-7:00 PM</span>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
