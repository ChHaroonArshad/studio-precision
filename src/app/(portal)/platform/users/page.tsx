import { UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { OperationHeader } from "@/components/operations/page-header";
import { AccountAccessForm,MfaForm } from "@/components/platform/forms";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readPlatformAccess } from "@/lib/platform/access";
import { platformAccountStatus, platformFieldClass, platformTenantRole, platformUsersSchema } from "@/lib/platform/model";
import { changeApplicationAccess,changeTenantAccountAccess,refreshAccountAccessMfa } from "../actions";

export const metadata: Metadata = { title: "Platform user directory", robots: { index: false, follow: false } };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const labels = { gym_admin: "Gym Admin", trainer: "Trainer", member: "Member" };

async function Users({ searchParams }: Props) {
  await connection();
  const user = await requireAuthenticatedUser();
  const access = user.kind === "authenticated" ? await readPlatformAccess(user) : null;
  if (access?.kind === "step_up") redirect("/platform");
  if (user.kind !== "authenticated" || access?.kind !== "ready" || !access.permissions.includes("identity_directory")) {
    return <Card className="mt-5 p-5"><p role="status">Platform user directory {user.kind === "unavailable" || access?.kind === "unavailable" ? "is temporarily unavailable." : "access denied."}</p></Card>;
  }

  const query = await searchParams;
  const search = typeof query.q === "string" ? Array.from(query.q.replaceAll("\0", "").trim()).slice(0, 100).join("") : "";
  const status = platformAccountStatus.safeParse(query.status).data ?? "all";
  const role = platformTenantRole.safeParse(query.role).data ?? "all";
  const gym = typeof query.gym === "string" ? query.gym.trim().toLowerCase() : "";
  const validGym = gym === "" || (gym.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(gym));
  const page = typeof query.page === "string" && /^[1-9]\d{0,2}$/.test(query.page) ? Math.min(101, Number(query.page)) : 1;
  let users;
  if (validGym) {
    try {
      const { data, error } = await user.supabase.rpc("platform_user_directory", {
        p_search: search, p_status: status, p_role: role, p_gym: gym, p_page: page,
      });
      if (!error) users = platformUsersSchema.safeParse(data).data;
    } catch { /* Show the same safe unavailable state for transport and response failures. */ }
  }
  const pageHref = (n: number) => "/platform/users?" + new URLSearchParams({ q: search, status, role, gym, page: String(n) });
  const manage=access.permissions.includes("account_access");
  const manageApplication=access.permissions.includes("identity_suspend");

  return <div className="mt-5 space-y-4">
    {manage||manageApplication ? <Card className="p-4 sm:p-5"><details>
      <summary className="cursor-pointer rounded-sm font-bold text-sage-deep focus-visible:outline-2">Refresh authenticator verification</summary>
      <p className="mb-3 mt-2 text-sm text-muted-foreground">Verify a security code within ten minutes of changing access.</p>
      <MfaForm action={refreshAccountAccessMfa}/>
    </details></Card> : null}
    <Card className="p-4 sm:p-5">
      <form action="/platform/users" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1.5 text-sm font-bold">Name or email<input name="q" type="search" maxLength={100} defaultValue={search} className={platformFieldClass} /></label>
        <label className="grid gap-1.5 text-sm font-bold">Account status<select name="status" defaultValue={status} className={platformFieldClass}>
          <option value="all">All statuses</option><option value="active">Active</option><option value="unverified">Unverified</option><option value="suspended">Suspended</option>
        </select></label>
        <label className="grid gap-1.5 text-sm font-bold">Tenant role<select name="role" defaultValue={role} className={platformFieldClass}>
          <option value="all">All roles</option>{Object.entries(labels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="grid gap-1.5 text-sm font-bold">Gym identifier<input name="gym" maxLength={80} defaultValue={gym.slice(0,80)} className={platformFieldClass} aria-invalid={!validGym} /></label>
        <Button className="w-fit" type="submit">Apply filters</Button>
      </form>
    </Card>
    {!validGym ? <p role="alert">Enter a gym identifier using letters, numbers and hyphens.</p> : !users
      ? <p role="status">The user directory could not be loaded. Try again shortly.</p>
      : <><p className="text-sm text-muted-foreground">This directory lists permanent accounts that have a tenant role record.</p>
        {users.length ? <ul aria-label="Platform accounts" className="grid gap-3">{users.slice(0,20).map(account =>
          <li key={account.id}><Card className="grid min-w-0 gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="min-w-0"><h2 className="font-extrabold [overflow-wrap:anywhere]">{account.full_name ?? "No display name"}</h2>
              <p className="break-all text-sm">{account.email ?? "No email on file"}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant={account.status === "active" ? "sage" : "gold"} className="capitalize">{account.application_suspended?"Application suspended":account.status}</Badge>
                <span className="text-xs">{account.email_verified ? "Email verified" : "Email unverified"}</span>
              </div>
              {manageApplication&&account.application_revision!=null&&account.id!==user.id ? <details className="my-2 rounded-lg border border-border p-3">
                <summary className="cursor-pointer text-sm font-semibold text-sage-deep">{account.application_suspended?"Restore application access":"Review application suspension"}</summary>
                <AccountAccessForm action={changeApplicationAccess.bind(null,account.id,account.application_revision,!account.application_suspended)}
                  restore={Boolean(account.application_suspended)} application />
              </details>:null}</div>
            <div><h3 className="text-xs font-bold text-muted-foreground">Tenant memberships ({account.membership_count})</h3>
              <ul className="mt-1 space-y-1 text-sm">{account.memberships.map(m => <li key={m.gym_id} className="[overflow-wrap:anywhere]">
                <Link href={`/platform/gyms/${m.gym_id}`} prefetch={false} className="rounded-sm font-bold text-sage-deep underline-offset-4 hover:underline focus-visible:outline-2">{m.gym_name}</Link>
                <span> · {labels[m.role]} · {m.suspension_revision ? "Gym access suspended" : m.status}{m.gym_status === "suspended" ? " · Gym suspended" : ""}</span>
                {manage && account.id!==user.id && (m.status==="active" || m.suspension_revision) ? <details className="my-2 rounded-lg border border-border p-3">
                  <summary className="cursor-pointer font-semibold text-sage-deep">{m.suspension_revision?"Review restoration":"Review suspension"}</summary>
                  <AccountAccessForm action={changeTenantAccountAccess.bind(null,m.gym_id,account.id,m.suspension_revision??null)}
                    restore={Boolean(m.suspension_revision)}/>
                </details> : null}
              </li>)}</ul>
              {account.membership_count > account.memberships.length && <p className="mt-1 text-xs">Showing the first {account.memberships.length} memberships.</p>}
            </div>
          </Card></li>)}</ul> : <p role="status">No accounts match these filters.</p>}
        {(page > 1 || users.length > 20) && <nav aria-label="User directory pages" className="flex flex-wrap items-center gap-3">
          {page > 1 && <Button asChild variant="secondary"><Link href={pageHref(page-1)} prefetch={false}>Previous</Link></Button>}
          <span className="text-sm">Page {page}</span>
          {page < 101 && users.length > 20 && <Button asChild variant="secondary"><Link href={pageHref(page+1)} prefetch={false}>Next</Link></Button>}
        </nav>}
      </>}
  </div>;
}

export default function Page(props: Props) {
  return <PortalShell backHref="/platform" backLabel="Platform workspace" operational>
    <OperationHeader compact gym="Platform administration" title="User directory" detail="Review account verification and tenant access." emblem={<UsersRound />} />
    <Suspense fallback={<p role="status" className="p-5 text-sm">Loading user directory…</p>}><Users {...props} /></Suspense>
  </PortalShell>;
}
