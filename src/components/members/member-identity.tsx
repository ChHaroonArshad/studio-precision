import { Archive } from "lucide-react";

import { Badge } from "@/components/ui/badge";

export function memberInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
}

export function MemberStatus({ active }: { active: boolean }) {
  return <Badge className="rounded-full px-2.5" variant={active ? "sage" : "gold"}>
    {active ? <span aria-hidden="true" className="size-1.5 rounded-full bg-sage-deep" /> : <Archive aria-hidden="true" className="size-3" />}
    {active ? "Active" : "Archived"}
  </Badge>;
}
