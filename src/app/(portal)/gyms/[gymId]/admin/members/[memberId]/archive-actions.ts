"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";
import { memberProfileHref, membersDirectoryHref } from "@/lib/members/directory-filters";
import { readMemberProfile } from "@/lib/members/profile";

export type ArchiveMemberState = {status:"idle"} | {status:"error"|"success"; message:string; reason?:string};

export async function archiveMember(gymId:string,memberId:string,revision:string,_state:ArchiveMemberState,form:FormData):Promise<ArchiveMemberState> {
  refresh();
  const result=await readMemberProfile(gymId,memberId);
  if (result.kind!=="ready") return {status:"error",message:"This member is unavailable for archiving."};
  const {member,membership,supabase}=result;
  const raw=form.get("reason");
  const reason=typeof raw==="string" ? raw.trim().slice(0,500) : "";
  const checked=z.string().trim().min(1).max(500).safeParse(raw);
  if (!checked.success || form.getAll("reason").length!==1 || form.getAll("confirm").length!==1 || form.get("confirm")!=="yes"
    || [...form.keys()].some(key=>key!=="reason" && key!=="confirm" && !key.startsWith("$ACTION_"))) {
    return {status:"error",message:"Enter a reason and confirm the archive.",reason};
  }
  const stale={status:"error",message:"This profile changed. Review the member before archiving.",reason} as const;
  if (member.status!=="active" || member.updated_at!==revision) return stale;
  const gym=membership.gymId;
  try {
    const {data,error}=await supabase.rpc("archive_member",{p_gym:gym,p_member:member.id,p_expected:revision,p_reason:checked.data});
    if (data==="stale") return stale;
    if (error || data!=="archived") return {status:"error",message:"The archive could not be confirmed. Reload the member profile before retrying.",reason};
  } catch {
    return {status:"error",message:"The archive could not be confirmed. Reload the member profile before retrying.",reason};
  }
  revalidatePath(memberProfileHref(gym,member.id));
  revalidatePath(membersDirectoryHref(gym));
  revalidatePath(`/gyms/${gym}/admin`,"layout");
  return {status:"success",message:"Member archived. Their records and existing balance were preserved."};
}
