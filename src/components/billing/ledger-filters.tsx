import { billingInput,type LedgerFilters as Filters } from "@/lib/billing/model";

export function LedgerFilters({filters}:{filters:Filters}) {
  return <>
    <label className="grid min-w-0 gap-1 text-sm font-bold">Payment method
      <select className={billingInput} name="method" defaultValue={filters.method}>
        <option value="all">All methods</option><option value="cash">Cash</option>
        <option value="bank_transfer">Bank transfer</option><option value="external_card">External card</option><option value="online">Online payment</option>
      </select>
    </label>
    <label className="grid min-w-0 gap-1 text-sm font-bold">Entry status
      <select className={billingInput} name="status" defaultValue={filters.status}>
        <option value="all">All entries</option><option value="recorded">Unreversed payments</option>
        <option value="reversed">Reversed payments</option><option value="partially_reversed">Partially reversed</option><option value="reversal">Reversals and refunds</option>
      </select>
    </label>
    <label className="grid min-w-0 gap-1 text-sm font-bold">Sort by
      <select className={billingInput} name="sort" defaultValue={filters.sort}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
      </select>
    </label>
  </>;
}
