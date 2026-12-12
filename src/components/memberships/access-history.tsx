import Link from "next/link";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

const history=z.array(z.object({
  revision:z.number().int().positive(),
  action:z.enum(["suspend","resume","cancel"]),
  previous_state:z.enum(["current","upcoming","suspended"]),
  resulting_state:z.enum(["available","suspended","cancelled"]),
  reason:z.string().max(500),effective_at:z.iso.datetime({offset:true}),changed_by_you:z.boolean(),
})).max(21);
const labels={suspend:"Suspended",resume:"Resumed",cancel:"Cancelled"};

export async function MembershipAccessHistory({supabase,gym,term,page,href,timezone}:{
  supabase:AuthenticatedUser["supabase"]; gym:string; term:string; page:number; href:string; timezone:string;
}){
  const {data,error}=await supabase.rpc("read_membership_access_events",{p_gym:gym,p_term:term,p_page:page},{get:true});
  const rows=error?undefined:history.safeParse(data).data;
  const format=new Intl.DateTimeFormat("en",{dateStyle:"medium",timeStyle:"short",timeZone:timezone});
  const link=(number:number)=>href+(href.includes("?")?"&":"?")+"accessPage="+number+"#access-history";
  return <Card id="access-history" className="mt-4 scroll-mt-5 space-y-3 p-4 sm:p-5">
    <h2 className="text-lg font-extrabold">Access history</h2>
    {rows===undefined?<p role="status" className="text-sm text-muted-foreground">Access history could not be loaded.</p>:
      rows.length?<ol className="divide-y divide-border">
        {rows.slice(0,20).map(row=><li key={row.revision} className="space-y-1 py-3 first:pt-0">
          <p className="text-sm font-bold">{labels[row.action]}</p>
          <p className="text-xs text-muted-foreground"><time dateTime={row.effective_at}>{format.format(new Date(row.effective_at))}</time> · {row.changed_by_you?"You":"Gym Admin"}</p>
          <p className="text-sm [overflow-wrap:anywhere]">{row.reason}</p>
        </li>)}
      </ol>:<p className="text-sm text-muted-foreground">No access changes on this page.</p>}
    {rows&&(page>1||rows.length>20)?<nav className="flex flex-wrap gap-2" aria-label="Access history pages">
      {page>1?<Button asChild variant="secondary"><Link href={link(page-1)} prefetch={false}>Newer changes</Link></Button>:null}
      {page<10000&&rows.length>20?<Button asChild variant="secondary"><Link href={link(page+1)} prefetch={false}>Older changes</Link></Button>:null}
    </nav>:null}
  </Card>;
}
