"use client";

import { AlertCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <EmptyState
      action={
        <Button onClick={reset} type="button">
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
      }
      className="min-h-[28rem] bg-surface"
      description="The dashboard could not be prepared. No information was changed."
      icon={<AlertCircle aria-hidden="true" className="size-5" />}
      title="We could not load this view"
    />
  );
}
