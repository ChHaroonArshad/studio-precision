"use client";

import { useActionState, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { changeArchive, ArchiveState } from "@/app/(portal)/gyms/[gymId]/[portal]/workouts/library/[exerciseId]/actions";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { workoutField, WorkoutField } from "./forms";

export function ExerciseMediaUpload({ href }: { href: string }) {
  const router = useRouter();
  const active = useRef(false);
  const previous = useRef<{ file: File; payload: string; request: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<ArchiveState>({ status: "idle" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) {
      setFeedback({ status: "error", message: "Choose a PNG or MP4 no larger than 4 MB." });
      return;
    }
    const metadata = { filename: file.name, kind: data.get("kind"), description: data.get("description"), provenance: data.get("provenance") };
    const payload = JSON.stringify(metadata);
    const prior = previous.current;
    const request = prior?.file === file && prior.payload === payload ? prior.request : crypto.randomUUID();
    previous.current = { file, payload, request };
    active.current = true;
    setPending(true);
    setFeedback({ status: "idle" });
    try {
      const result = await fetch(href, { method: "POST", body: file, headers: { "content-type": "application/octet-stream",
        "X-Studio-Media": encodeURIComponent(JSON.stringify({ ...metadata, request })) } });
      const parsed: unknown = await result.json();
      const message = parsed && typeof parsed === "object" && "message" in parsed && typeof parsed.message === "string"
        ? parsed.message : "The upload could not be confirmed.";
      setFeedback({ status: result.ok ? "success" : "error", message });
      if (result.ok) {
        form.reset();
        previous.current = null;
        router.refresh();
      }
    } catch {
      setFeedback({ status: "error", message: "The upload could not be confirmed. Retry with the same file." });
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  return <form onSubmit={submit} aria-busy={pending} className="space-y-4">
    <fieldset disabled={pending} className="min-w-0 space-y-4">
      <WorkoutField label="Media slot"><select name="kind" className={workoutField}>
        <option value="photo">Exercise photo</option><option value="thumbnail">Thumbnail</option><option value="clip">Demonstration clip</option>
      </select></WorkoutField>
      <WorkoutField label="Media file"><input type="file" name="file" accept=".png,.mp4" required className={workoutField} /></WorkoutField>
      <WorkoutField label="Written description"><textarea name="description" maxLength={500} rows={3} required className={workoutField}
        placeholder="Describe the setup and movement shown." /></WorkoutField>
      <WorkoutField label="Source and usage rights"><input name="provenance" maxLength={300} required className={workoutField}
        placeholder="e.g. Filmed by the gym with permission." /></WorkoutField>
    </fieldset>
    <OperationSubmit pending={pending}>Upload and verify media</OperationSubmit>
    {feedback.status !== "idle" && <OperationNotice tone={feedback.status}>{feedback.message}</OperationNotice>}
  </form>;
}

export function ExerciseMediaArchive({ action, label }: {
  action: (state: ArchiveState) => ReturnType<typeof changeArchive>; label: string;
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  return <form action={submit} className="space-y-2">
    <OperationSubmit pending={pending}>{label}</OperationSubmit>
    {state.status !== "idle" && <OperationNotice tone={state.status}>{state.message}</OperationNotice>}
  </form>;
}
