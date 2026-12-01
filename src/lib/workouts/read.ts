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
    if (error) return {kind:["PGRST205","42P01"].includes(error.code??"")?"pending":"unavailable"};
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

export function readTemplates(supabase:Supabase,gymId:string,page?:number) {
  return catalogue(templateRow,(start,end)=>supabase.from("workout_templates").select("id,author_id,name,notes,revision")
    .eq("gym_id",gymId).order("name").order("id").range(start,end),page);
}

export function readTemplate(supabase:Supabase,gymId:string,id:string) {
  return readRows(templateRow,supabase.from("workout_templates").select("id,author_id,name,notes,revision").eq("gym_id",gymId).eq("id",id).limit(1));
}

export function readTemplateItems(supabase:Supabase,gymId:string,template:string) {
  return readRows(templateItemRow,supabase.from("workout_template_items").select("position,exercise_id,sets,target,weight_kg,rest_seconds,notes")
    .eq("gym_id",gymId).eq("template_id",template).order("position"));
}

export function readWorkouts(supabase:Supabase,gymId:string,options:{page?:number;member?:string;id?:string}={}) {
  const offset=((options.page??1)-1)*workoutPageSize;
  let query=supabase.from("workout_assignments").select("id,member_id,scheduled_on,timezone,title,notes,prescription,ended_at,completed_at").eq("gym_id",gymId);
  if (options.member) query=query.eq("member_id",options.member);
  if (options.id) query=query.eq("id",options.id);
  return readRows(workoutRow,query.order("scheduled_on",{ascending:false}).order("id").range(offset,offset+workoutPageSize));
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
