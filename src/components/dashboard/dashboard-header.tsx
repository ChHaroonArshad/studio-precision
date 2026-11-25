import { Download, Plus, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function DashboardHeader() {
  return (
    <header className="scroll-mt-24 border-b border-border pb-8 pt-1 sm:pb-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <p className="type-label text-sage-deep">Monday / Studio brief</p>
            <span aria-hidden="true" className="h-px w-8 bg-gold" />
            <Badge variant="gold">Preview data</Badge>
          </div>
          <h1 className="max-w-[48rem] font-sans text-[2.7rem] font-semibold leading-[1.04] tracking-[-0.045em] text-foreground sm:text-[3.85rem] lg:text-[4.35rem]">
            Good morning, <span className="text-sage-deep">Amina.</span>
          </h1>
          <p className="type-body mt-5 max-w-[40rem] text-muted-foreground">
            Your studio is moving well. Membership activity is ahead of last month, with a small renewal window worth watching.
          </p>
        </div>

        <div className="flex flex-col gap-4 lg:items-end">
          <div className="flex items-center gap-2 text-sm font-semibold text-sage-deep">
            <span className="flex size-7 items-center justify-center rounded-full bg-sage-soft">
              <Sparkles aria-hidden="true" className="size-3.5" />
            </span>
            Studio is open and on pace
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button type="button" variant="secondary">
              <Download aria-hidden="true" />
              Export report
            </Button>
            <Button type="button">
              <Plus aria-hidden="true" />
              Add member
            </Button>
          </div>
        </div>
      </div>
    </header>
  );
}
