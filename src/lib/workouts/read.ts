import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { exerciseRow, setRow, templateItemRow, templateRow, workoutPageSize, workoutRow } from "./model";

type Supabase = AuthenticatedUser["supabase"];
type Query = PromiseLike<{ data: unknown; error: { code?: string } | null }>;
type ReadResult<T> = { kind:"ready"; rows:T[] } | { kind:"pending" | "unavailable" };

async function readRows<T>(schema:z.ZodType<T>,query:Query):Promise<ReadResult<T>> {
  try {
    const {data,error}=await query;
    if (error) return {kind:["PGRST205","PGRST204","42P01","42703"].includes(error.code??"")?"pending":"unavailable"};
    return {kind:"ready",rows:z.array(schema).parse(data)};
  } catch {
    return {kind:"unavailable"};
  }
}

async function catalogue<T>(schema:z.ZodType<T>,query:(start:number,end:number)=>Query,page?:number):Promise<ReadResult<T>> {
  if (page) return readRows(schema,query((page-1)*workoutPageSize,page*workoutPageSize));
  const rows:T[]=[];
  for (let start=0;;start+=100) {
    const result=await readRows(schema,query(start,start+99));
    if (result.kind!=="ready") return result;
    rows.push(...result.rows);
    if (result.rows.length<100) return {kind:"ready",rows};
  }
}

export function readExercises(supabase:Supabase,gymId:string,page?:number) {
  return catalogue(exerciseRow,(start,end)=>supabase.from("exercises").select("id,name,instructions,muscle_group,equipment,kind,image_ref,video_id")
    .eq("gym_id",gymId).order("name").order("id").range(start,end),page);
}

const templateFields="id,author_id,name,notes,revision";
const workoutFields="id,member_id,scheduled_on,timezone,title,notes,prescription,ended_at,completed_at";
const planningFields=",training_goal,plan_weeks,schedule_notes";

export async function readTemplates(supabase:Supabase,gymId:string,page?:number) {
  const load=(fields:string)=>catalogue(templateRow,(start,end)=>supabase.from("workout_templates").select(fields)
    .eq("gym_id",gymId).order("name").order("id").range(start,end),page);
  const result=await load(templateFields+planningFields);
  return result.kind==="pending"?load(templateFields):result;
}

export function readRecentTrainerTemplates(supabase:Supabase,gymId:string,userId:string) {
  const row = z.object({ id:z.uuid(),name:z.string(),updated_at:z.iso.datetime({offset:true}) });
  return readRows(row,supabase.from("workout_templates").select("id,name,updated_at")
    .eq("gym_id",gymId).eq("author_id",userId).not("updated_at","is",null)
    .order("updated_at",{ascending:false}).order("id").limit(3));
}

export function readTrainerTemplateActivity(supabase: Supabase, gymId: string, trainerId: string) {
  const row = z.object({
    id: z.uuid(), title: z.string(), assigned_at: z.iso.datetime({ offset: true }),
    ended_at: z.iso.datetime({ offset: true }).nullable(), completed_at: z.iso.datetime({ offset: true }).nullable(),
  });
  return readRows(row, supabase.from("workout_assignments")
    .select("id,title,assigned_at,ended_at,completed_at,workout_templates!inner()")
    .eq("gym_id", gymId).eq("workout_templates.author_id", trainerId)
    .order("assigned_at", { ascending: false }).order("id").limit(5));
}

export async function readTemplate(supabase:Supabase,gymId:string,id:string) {
  const load=(fields:string)=>readRows(templateRow,supabase.from("workout_templates").select(fields).eq("gym_id",gymId).eq("id",id).limit(1));
  const result=await load(templateFields+planningFields);
  return result.kind==="pending"?load(templateFields):result;
}

export function readTemplateItems(supabase:Supabase,gymId:string,template:string) {
  return readRows(templateItemRow,supabase.from("workout_template_items").select("position,exercise_id,sets,target,weight_kg,rest_seconds,notes")
    .eq("gym_id",gymId).eq("template_id",template).order("position"));
}

export async function readWorkouts(supabase:Supabase,gymId:string,options:{page?:number;member?:string;id?:string}={}) {
  const offset=((options.page??1)-1)*workoutPageSize;
  const load=(fields:string)=>{
    let query=supabase.from("workout_assignments").select(fields).eq("gym_id",gymId);
    if (options.member) query=query.eq("member_id",options.member);
    if (options.id) query=query.eq("id",options.id);
    return readRows(workoutRow,query.order("scheduled_on",{ascending:false}).order("id").range(offset,offset+workoutPageSize));
  };
  const result=await load(workoutFields+",ends_on"+planningFields);
  return result.kind==="pending"?load(workoutFields):result;
}

export function readWorkoutSets(supabase:Supabase,gymId:string,workoutId:string) {
  return readRows(setRow,supabase.from("workout_set_logs").select("position,set_number,performed,weight_kg")
    .eq("gym_id",gymId).eq("workout_id",workoutId).order("position").order("set_number").limit(400));
}

export function readNextWorkouts(supabase: Supabase,gymId: string) {
  return readRows(workoutRow,supabase.from("workout_assignments")
    .select("id,member_id,scheduled_on,timezone,title,notes,prescription,ended_at,completed_at").eq("gym_id",gymId)
    .is("completed_at",null).is("ended_at",null).order("scheduled_on").order("id").limit(2));
}
