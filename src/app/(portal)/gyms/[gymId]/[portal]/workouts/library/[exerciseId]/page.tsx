import { Clapperboard, ImagePlus } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ExerciseMediaArchive, ExerciseMediaUpload } from "@/components/workouts/media-forms";
import { PrivateExerciseMedia } from "@/components/workouts/private-media";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { exerciseMediaList, mediaEnabled } from "@/lib/exercise-media/storage";
import { workoutsHref } from "@/lib/workouts/model";
import { changeArchive } from "./actions";

export const metadata = { title: "Exercise media", robots: { index: false } };
type Props = { params: Promise<{ gymId: string; portal: string; exerciseId: string }> };
const panel = "min-w-0 space-y-4 rounded-2xl border border-border bg-surface-raised p-4 shadow-sm sm:p-6";

async function Content({ params }: Props) {
  await connection();
  const { gymId, portal, exerciseId } = await params;
  const role = roleForPortal(portal);
  if ((role !== "gym_admin" && role !== "trainer") || !z.uuid().safeParse(exerciseId).success) notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const gym = access.membership.gymId;
  const root = gymPortalHref(gym, role) + "/workouts";
  const [exercise, listing] = await Promise.all([
    access.supabase.from("exercises").select("id,name").eq("gym_id", gym).eq("id", exerciseId).maybeSingle(),
    access.supabase.rpc("exercise_media_listing", { p_gym: gym, p_role: role, p_exercise: exerciseId }),
  ]);
  const entries = exerciseMediaList.safeParse(listing.data);
  const available = mediaEnabled();
  const name = typeof exercise.data?.name === "string" ? exercise.data.name : "Exercise media";
  return <PortalShell gymId={gym} operational backHref={workoutsHref(gym, role, { view: "library" })} backLabel="Back to exercise library">
    <OperationHeader title={name} gym={access.membership.gymName} emblem={<Clapperboard aria-hidden="true" />}
      detail="Manage photos, thumbnails, and instructional clips for this exercise." />
    {!exercise.error && !exercise.data ? <p className={"mt-5 " + panel}>This exercise is unavailable.</p>
      // MOTION: Reveal the two media panels together with the shared reduced-motion preference.
      : <OperationReveal className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <section className={panel}>
          <PanelHeading title="Exercise media" icon={<Clapperboard aria-hidden="true" />} detail="Archived versions stay with workouts that already reference them." />
          {!entries.success ? <p role="status" className="text-sm text-muted-foreground">The media catalogue is unavailable in this environment.</p>
            : entries.data.length === 0 ? <p className="rounded-lg border border-dashed border-border-strong p-4 text-sm text-muted-foreground">No exercise media yet.</p>
              : <ul className="space-y-3">{entries.data.map(entry => <li key={entry.id} className="min-w-0 space-y-3 rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold capitalize">{entry.kind}</h3>
                  <Badge variant={entry.state === "ready" ? "sage" : "gold"}>{entry.state === "ready" ? "Active" : entry.state === "reserved" ? "Awaiting verification" : "Archived"}</Badge></div>
                {available && entry.state !== "reserved" ? <PrivateExerciseMedia src={root + "/media/" + entry.id} kind={entry.kind} description={entry.description} />
                  : <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{entry.description}</p>}
                <p className="break-words text-sm text-muted-foreground">Source: {entry.provenance}</p>
                {available && entry.state !== "reserved" && entry.editable && <ExerciseMediaArchive
                  action={changeArchive.bind(null, gym, role, exerciseId, entry.id, entry.state === "ready")}
                  label={entry.state === "ready" ? "Archive for future workouts" : "Restore media"} />}
              </li>)}</ul>}
        </section>
        <section className={panel}>
          <PanelHeading title="Add exercise media" icon={<ImagePlus aria-hidden="true" />}
            detail="Use media you created or have permission to share. Describe the movement in writing." />
          {!available || !exercise.data || !entries.success ? <p role="status" className="rounded-lg border border-border bg-surface-muted p-4 text-sm text-muted-foreground">
            Media upload is awaiting private Storage and verifier configuration.
          </p> : <>
            <p className="text-sm text-muted-foreground">PNG up to 2 MB. Fast-start H.264 MP4 up to 4 MB and 30 seconds. A verified upload replaces the active version in its slot for new workouts.</p>
            <ExerciseMediaUpload href={root + "/library/" + exerciseId + "/upload"} />
          </>}
        </section>
      </OperationReveal>}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalShell operational><div className="space-y-2" role="status">
    <p>Loading exercise media</p><Skeleton className="h-28 motion-reduce:animate-none" />
  </div></PortalShell>}><Content {...props} /></Suspense>;
}
