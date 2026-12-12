"use server";

import { refresh,revalidatePath } from "next/cache";
import { z } from "zod";

import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { announcementFields,announcementGroups,type AnnouncementState } from "@/lib/communications/announcements";

const outcome: Record<string, string> = {
  saved: "Draft saved.", published: "Publication confirmed.", archived: "Announcement archived.",
  stale: "This announcement changed. Refresh the page before trying again.",
  invalid_dates: "Choose future dates in the gym timezone, with expiry after publication and within one year.",
  invalid_audience: "Check that the plan or selected members belong to this gym and can receive announcements.",
  no_recipients: "No eligible recipients accept in-app service announcements.",
  audience_limit: "This audience exceeds 5,000 members. Select a smaller audience.",
  timezone_required: "Configure the gym timezone before saving.",
};

export async function changeAnnouncement(
  gymId: string, id: string, kind: "create" | "edit" | "publish" | "archive", revision: number | null,
  _previous: AnnouncementState, form: FormData,
): Promise<AnnouncementState> {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return { status: "error", message: "Gym Admin access is required." };
  if (!z.uuid().safeParse(id).success || !["create", "edit", "publish", "archive"].includes(kind)) {
    return { status: "error", message: "Invalid announcement request." };
  }
  let payload = {};
  if (kind === "create" || kind === "edit") {
    const numbers = form.get("numbers");
    const audience = form.get("audience");
    const group=form.get("group");
    let members=audience==="selected" && typeof numbers==="string" ? numbers.split(/\r?\n/).map(value=>value.trim()).filter(Boolean) : [];
    if(audience==="selected" && group) {
      if(form.getAll("group").length!==1 || !z.uuid().safeParse(group).success) return {status:"error",message:"Choose a valid saved group."};
      const {data,error}=await access.supabase.rpc("announcement_groups",{p_gym:access.membership.gymId,p_group:group});
      const selected=announcementGroups.safeParse(data);
      const groupRow=selected.success ? selected.data[0] : undefined;
      if(error || !groupRow || groupRow.id!==group || !groupRow.numbers.length) {
        return {status:"error",message:"This group is unavailable or has no active members."};
      }
      members=groupRow.numbers;
    }
    const parsed = announcementFields.safeParse({
      title: form.get("title"), message: form.get("message"), audience,
      plan: audience === "plan" ? form.get("plan") : "",
      numbers: members,
      starts: form.get("starts"), expires: form.get("expires"),
    });
    if (!parsed.success) return { status: "error", message: "Check the highlighted fields.", errors: parsed.error.flatten().fieldErrors };
    payload = parsed.data;
  } else if (form.get("confirm") !== "yes") {
    return { status: "error", message: "Confirm the action before continuing." };
  }
  try {
    const { data, error } = await access.supabase.rpc("announcement_write", {
      p_gym: access.membership.gymId, p_id: id, p_action: kind, p_revision: revision, p_data: payload,
    });
    if (error || typeof data !== "string") return { status: "error", message: "The announcement could not be saved. Try again shortly." };
    const success = ["saved","published","archived"].includes(data);
    if (success) {
      revalidatePath(gymPortalHref(gymId, "gym_admin") + "/announcements");
      revalidatePath(gymPortalHref(gymId, "member") + "/announcements");
    }
    return { status: success ? "success" : "error", message: outcome[data] ?? "The announcement could not be saved." };
  } catch {
    return { status: "error", message: "The announcement could not be saved. Try again shortly." };
  }
}

export async function saveAnnouncementGroup(gymId:string,id:string,revision:number|null,_state:AnnouncementState,form:FormData):Promise<AnnouncementState> {
  refresh();
  const access=await requireGymRole(gymId,"gym_admin");
  if(access.kind!=="authorized" || !z.uuid().safeParse(id).success) return {status:"error",message:"Gym Admin access is required."};
  const keys=["name","numbers","intent"] as const;
  if([...form.keys()].some(key=>!keys.some(field=>field===key) && !key.startsWith("$ACTION_"))
    || keys.some(key=>form.getAll(key).length>1)) return {status:"error",message:"Reopen the audience group and try again."};
  const archived=form.get("intent")==="archive";
  const name=z.string().trim().min(1).max(100).safeParse(form.get("name"));
  const raw=form.get("numbers");
  const numbers=typeof raw==="string" && raw.length<=3050 ? raw.split(/\r?\n/).map(value=>value.trim()).filter(Boolean) : [];
  if(!archived && (!name.success || !numbers.length || numbers.length>50 || numbers.some(value=>value.length>60)
    || new Set(numbers).size!==numbers.length)) return {status:"error",message:"Enter a group name and up to 50 unique member numbers."};
  try {
    const {data,error}=await access.supabase.rpc("save_announcement_group",{
      p_gym:access.membership.gymId,p_group:id,p_revision:revision,p_name:name.data??null,p_numbers:numbers,p_archive:archived,
    });
    if(!error && (data==="saved" || data==="archived")) {
      revalidatePath(gymPortalHref(access.membership.gymId,"gym_admin")+"/announcements");
      return {status:"success",message:data==="saved"?"Audience group saved.":"Audience group archived. Existing drafts and notices retain their selected members."};
    }
    if(data==="duplicate") return {status:"error",message:"An active group with this name already exists or the group was already saved."};
    if(data==="invalid_members") return {status:"error",message:"Each member number must match an active member of this gym."};
    if(data==="stale") return {status:"error",message:"The group changed. Reload before trying again."};
  } catch {
    return {status:"error",message:"The audience group could not be saved."};
  }
  return {status:"error",message:"The audience group could not be saved."};
}
