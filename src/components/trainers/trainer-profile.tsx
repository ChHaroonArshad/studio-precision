import { ContactRound } from "lucide-react";
import { saveTrainerProfile } from "@/app/(portal)/gyms/[gymId]/admin/trainers/profile-actions";
import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { readTrainerProfile } from "@/lib/trainers/profile";
import { trainerDetailsHref } from "@/lib/trainers/routes";
import { TrainerProfileForm } from "./trainer-profile-form";

export async function TrainerProfessionalProfile({ supabase,gymId,trainerId,editable }: {
  supabase:AuthenticatedUser["supabase"];gymId:string;trainerId:string;editable:boolean;
}) {
  const result=await readTrainerProfile(supabase,gymId,trainerId);
  if (result.kind==="pending") return null;
  const profile=result.kind==="ready" ? result.profile : null;
  const fields={
    contactEmail:profile?.contact_email??"",contactPhone:profile?.contact_phone??"",
    specialty:profile?.specialty??"",qualifications:profile?.qualifications??"",
    experience:profile?.experience_years==null ? "" : String(profile.experience_years),
  };
  return <Card className="mt-5 rounded-2xl p-4 sm:p-6">
    <PanelHeading icon={<ContactRound aria-hidden="true" />} title="Professional profile"
      detail="Optional staff details for this gym. Operational contacts are separate from sign-in." />
    {result.kind!=="ready" ? <p role="status" className="mt-3 text-sm text-muted-foreground">Profile details could not be loaded.</p>
      : editable ? <TrainerProfileForm action={saveTrainerProfile.bind(null,gymId,trainerId,profile?.updated_at??null)}
        initial={fields} permalink={trainerDetailsHref(gymId,trainerId)} />
        : <dl className="mt-4 grid gap-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-2">
          {[[ "Specialty",fields.specialty ],[ "Years of experience",fields.experience ],[ "Operational email",fields.contactEmail ],
            ["Operational phone",fields.contactPhone],["Qualifications",fields.qualifications]].map(([label,value])=>
            <div key={label}><dt className="font-semibold text-muted-foreground">{label}</dt><dd className="whitespace-pre-line">{value||"Not provided"}</dd></div>)}
        </dl>}
  </Card>;
}
