import { ContactRound } from "lucide-react";

import { MemberContactForm } from "@/components/members/member-contact-form";
import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { EditMemberContactState } from "@/app/(portal)/gyms/[gymId]/admin/members/[memberId]/actions";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { readMemberContact } from "@/lib/members/profile";

export async function MemberContactPanel({ supabase, gymId, memberId, editor }: {
  supabase: AuthenticatedUser["supabase"];
  gymId: string;
  memberId: string;
  editor?: {
    action: (state: EditMemberContactState, data: FormData) => Promise<EditMemberContactState>;
    permalink: string;
  };
}) {
  const contact = await readMemberContact(supabase, gymId, memberId);
  if (contact.kind === "pending") return null;

  return <Card className="rounded-2xl p-4 sm:p-6" id="member-contact">
    <PanelHeading title="Operational contact" icon={<ContactRound aria-hidden="true" />} />
    <p className="mt-2 text-xs text-muted-foreground">Optional contact details for this gym. Sign-in details are managed separately.</p>
    {contact.kind === "unavailable" ? <p className="mt-3 text-sm text-muted-foreground" role="status">Contact details could not be loaded.</p>
      : editor ? <MemberContactForm action={editor.action} values={contact.values} permalink={editor.permalink} />
      : <dl className="mt-3 space-y-3 text-sm [overflow-wrap:anywhere]">
        <div><dt className="font-semibold text-muted-foreground">Email address</dt><dd>{contact.values.contactEmail || "Not provided"}</dd></div>
        <div><dt className="font-semibold text-muted-foreground">Phone number</dt><dd className="tabular-nums">{contact.values.contactPhone || "Not provided"}</dd></div>
      </dl>}
  </Card>;
}
