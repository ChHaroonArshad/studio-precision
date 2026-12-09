"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";

export function PrintReceiptButton() {
  return <Button type="button" variant="secondary" className="print:hidden" onClick={() => window.print()}>
    <Printer aria-hidden="true" />Print or save as PDF
  </Button>;
}
