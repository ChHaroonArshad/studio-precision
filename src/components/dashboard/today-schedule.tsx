import { CalendarCheck2, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { todaysSessions } from "@/lib/mock-data";

export function TodaySchedule() {
  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <p className="type-label text-sage-deep">Monday, 23 November</p>
          <h2 className="type-section-title mt-1 text-foreground">Today&apos;s studio</h2>
        </div>
        <Button aria-label="Open schedule" size="sm" type="button" variant="icon">
          <CalendarCheck2 aria-hidden="true" />
        </Button>
      </CardHeader>
      <CardContent className="pt-3">
        <ol className="divide-y divide-border">
          {todaysSessions.map((session) => (
            <li className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 py-4 first:pt-0" key={session.title}>
              <time className="text-center">
                <span className="block text-sm font-bold text-foreground">{session.time}</span>
                <span className="block text-xs text-muted-foreground">{session.period}</span>
              </time>
              <span className="min-w-0 border-l border-border pl-3">
                <span className="block truncate text-sm font-semibold text-foreground">{session.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{session.trainer}</span>
              </span>
              <Badge variant="neutral">{session.attendance}</Badge>
            </li>
          ))}
        </ol>
        <EmptyState
          className="mt-3 min-h-36 border-x-0 border-b-0 px-4 pb-0"
          description="There are no access exceptions waiting for review."
          icon={<ShieldCheck aria-hidden="true" className="size-5" />}
          title="All clear"
        />
      </CardContent>
    </Card>
  );
}
