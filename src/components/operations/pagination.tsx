import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function OperationPagination({ href, page, more }: { href: (page: number) => string; page: number; more: boolean }) {
  if (!more && page <= 1) return null;
  return <nav aria-label="Result pages" className="flex flex-wrap items-center gap-3">
    {page > 1 && <Button asChild variant="secondary"><Link href={href(page - 1)} prefetch={false}><ArrowLeft aria-hidden="true" /> Previous</Link></Button>}
    <span className="text-sm font-semibold tabular-nums">Page {page}</span>
    {more && page < 1001 && <Button asChild variant="secondary"><Link href={href(page + 1)} prefetch={false}>Next <ArrowRight aria-hidden="true" /></Link></Button>}
  </nav>;
}
