"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { OperationNotice, OperationSubmit } from "./form-feedback";

export function IdentityImageForm({ href, current, label }: { href: string; current: string | null; label: string }) {
  const router = useRouter();
  const attempt = useRef<{ file: File; id: string } | null>(null);
  const uploading = useRef(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading.current) return;
    const form = event.currentTarget;
    const field = form.elements.namedItem("image");
    const file = field instanceof HTMLInputElement ? field.files?.[0] : undefined;
    if (!file?.size || file.size > 1024 * 1024) {
      setFeedback({ tone: "error", message: "Choose a PNG no larger than 1 MiB." });
      return;
    }
    const id = attempt.current?.file === file ? attempt.current.id : crypto.randomUUID();
    attempt.current = { file, id };
    uploading.current = true;
    setPending(true);
    setFeedback(null);
    try {
      const result = await fetch(href, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream",
        "X-Studio-Upload": id, "X-Studio-Image": current ?? "none" } });
      const body: unknown = await result.json();
      const message = body && typeof body === "object" && "message" in body && typeof body.message === "string"
        ? body.message : "The upload could not be confirmed.";
      setFeedback({ tone: result.ok ? "success" : "error", message });
      if (result.ok) {
        attempt.current = null;
        form.reset();
        router.refresh();
      }
    } catch {
      setFeedback({ tone: "error", message: "The upload could not be confirmed. Try again with the same file." });
    } finally {
      uploading.current = false;
      setPending(false);
    }
  }

  return <section className="space-y-3" aria-label={label}>
    <h2 className="text-base font-bold">{label}</h2>
    {current && <Image src={`${href}?v=${current}`} width={72} height={72} unoptimized alt={`Current ${label.toLowerCase()}`}
      className="size-[72px] rounded-xl border border-border bg-background object-contain" />}
    <form action={href} method="post" onSubmit={upload} aria-busy={pending} className="space-y-3">
      <label className="grid min-w-0 gap-1.5 text-sm font-bold">
        {current ? "Choose replacement image" : "Choose image"}
        <input className="min-h-11 w-full min-w-0 rounded-lg border border-border-strong p-2 focus-visible:outline-2 focus-visible:outline-sage-deep"
          name="image" type="file" accept="image/png,.png" disabled={pending} required />
      </label>
      <p className="text-xs text-muted-foreground">Use a PNG you have permission to share, up to 1 MiB.</p>
      <OperationSubmit pending={pending}>{current ? "Replace image" : "Upload image"}</OperationSubmit>
      {feedback && <OperationNotice tone={feedback.tone}>{feedback.message}</OperationNotice>}
      <noscript><p className="text-sm text-muted-foreground">Enable JavaScript to upload an image.</p></noscript>
    </form>
  </section>;
}
