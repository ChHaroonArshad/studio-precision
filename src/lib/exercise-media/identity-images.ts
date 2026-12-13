import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { configuredOrigin } from "@/lib/supabase/env";
import { confirmStoredIdentityImage, mediaEnabled } from "./storage";
import { maxIdentityImageBytes, readMediaBody, validateIdentityPng } from "./validate";

type ImageAccess = { supabase: AuthenticatedUser["supabase"]; actor: string } & (
  { kind: "profile"; gym: null } | { kind: "logo"; gym: string }
);
const bucket = "studio-identity-images";
const maxBytes = maxIdentityImageBytes;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
const reply = (message: string, status: number) => Response.json({ message }, { status, headers });
const asset = z.object({ id: z.uuid(), path: z.string(), hash: z.hash("sha256"), bytes: z.number().int().positive().max(maxBytes) });
const reservation = asset.pick({ id: true, path: true }).extend({ state: z.enum(["reserved", "ready"]) });
const desired = z.object({ request: z.uuid(), expected: z.union([z.uuid(), z.literal("none")]) });

export const identityImagesEnabled = () => process.env.STUDIO_IDENTITY_IMAGES === "1" && mediaEnabled();
export const gymLogoHref = (gym: string) => `/gyms/${gym}/brand-image`;
export const profileImageHref = "/profile/image";
export const imageUnavailable = () => new Response(null, { status: 404, headers });

export async function readIdentityImage(access: ImageAccess) {
  try {
    const { data, error } = await access.supabase.rpc("identity_image_current", { p_gym: access.gym, p_kind: access.kind });
    if (error) return { kind: "unavailable" } as const;
    if (data === null) return { kind: "ready", image: null } as const;
    const parsed = asset.safeParse(data);
    if (parsed.success && parsed.data.path === pathFor(access, parsed.data.id)) return { kind: "ready", image: parsed.data } as const;
  } catch {
    // Preserve the existing initials and marks while optional media is unavailable.
  }
  return { kind: "unavailable" } as const;
}

const pathFor = (access: ImageAccess, id: string) => `${access.kind}/${access.gym ?? access.actor}/${id}.png`;

export async function serveIdentityImage(access: ImageAccess) {
  const result = await readIdentityImage(access);
  if (result.kind !== "ready" || !result.image) return imageUnavailable();
  const image = result.image;
  try {
    const { data, error } = await access.supabase.storage.from(bucket).download(image.path);
    if (error || !data || data.size !== image.bytes) return imageUnavailable();
    const bytes = Buffer.from(await data.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== image.hash) return imageUnavailable();
    return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "image/png",
      "Content-Length": String(image.bytes), "Content-Security-Policy": "default-src 'none'" } });
  } catch {
    return imageUnavailable();
  }
}

export async function uploadIdentityImage(request: Request, access: ImageAccess) {
  try {
    if (request.headers.get("origin") !== configuredOrigin(process.env.APP_ORIGIN, "APP_ORIGIN"))
      return reply("Upload access is unavailable.", 403);
  } catch {
    return reply("Image upload is unavailable.", 503);
  }
  const values = desired.safeParse({ request: request.headers.get("X-Studio-Upload"), expected: request.headers.get("X-Studio-Image") });
  if (!values.success || request.headers.get("content-type") !== "application/octet-stream") return reply("Invalid image request.", 400);
  let bytes: Buffer;
  let details: ReturnType<typeof validateIdentityPng>;
  try {
    bytes = await readMediaBody(request, maxBytes);
    details = validateIdentityPng(bytes);
  } catch {
    return reply("Choose a valid RGB or RGBA PNG no larger than 1 MiB.", 400);
  }
  try {
    const { data, error } = await access.supabase.rpc("identity_image_reserve", {
      p_kind: access.kind, p_gym: access.gym, p_request: values.data.request,
      p_expected: values.data.expected === "none" ? null : values.data.expected, p_hash: details.hash, p_bytes: details.size,
    });
    if (error?.code === "42501") return reply("Upload access is unavailable.", 403);
    if (error?.code === "23505" || data?.state === "stale") return reply("This image changed. Refresh the page before replacing it.", 409);
    if (data?.state === "limit") return reply("This image has reached its upload limit.", 409);
    const decoded = reservation.safeParse(data);
    if (error || !decoded.success || decoded.data.path !== pathFor(access, decoded.data.id)) return reply("Image upload is unavailable.", 503);

    const item = decoded.data;
    if (item.state === "reserved") {
      const storage = access.supabase.storage.from(bucket);
      // Retry after an interrupted response without overwriting bytes already stored for this ticket.
      await storage.upload(item.path, new Uint8Array(bytes), { upsert: false, contentType: "image/png", cacheControl: "0" });
      const stored = await storage.download(item.path);
      if (stored.error || !stored.data || stored.data.size !== details.size
        || !await confirmStoredIdentityImage(item.id, access.actor, Buffer.from(await stored.data.arrayBuffer()), details.hash))
        return reply("The image could not be verified. The previous image is still active unless another save replaced it.", 409);
    }
    return reply("Image saved.", 200);
  } catch {
    return reply("Image upload could not be confirmed. Try again with the same file.", 503);
  }
}
