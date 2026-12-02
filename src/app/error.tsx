"use client";

import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function WorkspaceError({ retry }: { retry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4 sm:p-8">
      <Card className="w-full max-w-lg space-y-5 rounded-2xl p-5 sm:p-8">
        <BrandMark />
        <div role="alert" className="space-y-2.5">
          <span className="grid size-10 place-items-center rounded-lg bg-sage-soft text-sage-deep">
            <AlertCircle aria-hidden="true" className="size-5" />
          </span>
          <h1 ref={heading} tabIndex={-1} className="rounded-sm text-xl font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sage-deep sm:text-2xl">
            This page couldn’t load
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Try loading the page again. If this happened after a save, check the record before resubmitting.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={retry}>Try again</Button>
          <Button variant="secondary" asChild><Link href="/account">Back to your account</Link></Button>
        </div>
      </Card>
    </main>
  );
}
