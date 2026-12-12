import { Building2 } from "lucide-react";
import { z } from "zod";
import { saveReceiptProfile } from "@/app/(portal)/gyms/[gymId]/admin/settings/receipt-actions";
import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { ReceiptProfileForm } from "./receipt-profile-form";

const details=z.object({issuer_name:z.string(),premises:z.string(),updated_at:z.iso.datetime({offset:true})}).nullable();
export async function ReceiptProfile({supabase,gymId}:{supabase:AuthenticatedUser["supabase"];gymId:string}) {
  const {data,error}=await supabase.from("gym_receipt_profiles").select("issuer_name,premises,updated_at").eq("gym_id",gymId).maybeSingle();
  const profile=details.safeParse(data);
  if(error && ["PGRST205","42P01"].includes(error.code)) return null;
  return <Card className="mt-5 rounded-2xl p-4 sm:p-6">
    <PanelHeading title="Premises and receipts" icon={<Building2 aria-hidden="true"/>}
      detail="Use public business details. Newly recorded receipts keep a copy of these details." />
    {profile.success && !error ? <ReceiptProfileForm action={saveReceiptProfile.bind(null,gymId,profile.data?.updated_at??null)}
      issuer={profile.data?.issuer_name??""} premises={profile.data?.premises??""} permalink={gymSettingsHref(gymId)} />
      : <p className="mt-3 text-sm text-muted-foreground" role="status">Receipt issuer details could not be loaded.</p>}
  </Card>;
}
