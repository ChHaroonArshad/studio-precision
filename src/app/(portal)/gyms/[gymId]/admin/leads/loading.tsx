import { PortalShell } from "@/components/portal/portal-shell";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return <PortalShell operational><div className="mt-5 space-y-4" role="status" aria-busy="true">
    <p className="text-sm font-semibold text-sage-deep">Loading leads & referrals</p>
    <Skeleton className="h-28 rounded-2xl motion-reduce:animate-none" />
    <div className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-36 rounded-2xl motion-reduce:animate-none" />
      <Skeleton className="h-36 rounded-2xl motion-reduce:animate-none" /></div>
  </div></PortalShell>;
}
