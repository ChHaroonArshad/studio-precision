import "server-only";

import { createHash } from "node:crypto";
import { Pool } from "pg";
import { z } from "zod";

export const exerciseMediaBucket = "studio-exercise-media";

export const mediaAsset = z.object({
  id: z.uuid(), mime: z.enum(["image/png", "video/mp4"]), description: z.string(),
  path: z.string().regex(/^([a-f0-9-]{36}\/){2}[a-f0-9-]{36}\.(png|mp4)$/),
  bytes: z.number().int().positive().max(4 * 1024 * 1024), hash: z.string().regex(/^[a-f0-9]{64}$/),
});
export const reservedMedia = mediaAsset.pick({ id: true, path: true }).extend({
  state: z.enum(["reserved", "ready", "archived"]),
});
export const exerciseMediaList = z.array(z.object({
  id: z.uuid(), kind: z.enum(["photo", "thumbnail", "clip"]), description: z.string(),
  provenance: z.string(), state: reservedMedia.shape.state, created_at: z.iso.datetime({ offset: true }), editable: z.boolean(),
}));

let pool: Pool | undefined;

function verifierTarget() {
  if (process.env.STUDIO_EXERCISE_MEDIA !== "1") return null;
  try {
    const target = new URL(process.env.STUDIO_EXERCISE_MEDIA_DATABASE_URL ?? "");
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname);
    if (target.protocol !== "postgresql:" || !target.username || target.hash
      || [...target.searchParams.keys()].some(key => key !== "sslmode")
      || (local ? process.env.NODE_ENV === "production" : !target.password || target.searchParams.get("sslmode") !== "verify-full")) return null;
    return { target, local };
  } catch {
    return null;
  }
}

export function mediaEnabled() {
  return Boolean(verifierTarget());
}

function verifierPool() {
  const config = verifierTarget();
  if (!config) return null;
  // The connection is scoped to EXECUTE on the verifier. It carries no Storage admin key.
  if (!pool) {
    config.target.searchParams.delete("sslmode");
    pool = new Pool({ connectionString: config.target.href, max: 2, connectionTimeoutMillis: 2000,
      statement_timeout: 4000, ssl: config.local ? false : { rejectUnauthorized: true } });
    pool.on("error", () => {
      // pg discards failed idle connections. Keep provider details out of logs.
    });
  }
  return pool;
}

export async function confirmStoredMedia(gym: string, asset: string, author: string, buffer: Buffer, hash: string) {
  const verifier = verifierPool();
  const observed = createHash("sha256").update(buffer).digest("hex");
  if (!verifier || observed !== hash) return false;
  const result = await verifier.query("select studio_private.exercise_media_verify($1,$2,$3,$4,$5) as verified",
    [gym, asset, author, observed, buffer.length]);
  return result.rows[0]?.verified === true;
}

export async function confirmStoredIdentityImage(asset: string, author: string, buffer: Buffer, hash: string) {
  const verifier = verifierPool();
  const observed = createHash("sha256").update(buffer).digest("hex");
  if (!verifier || observed !== hash) return false;
  const result = await verifier.query("select studio_private.identity_image_verify($1,$2,$3,$4) as verified",
    [asset, author, observed, buffer.length]);
  return result.rows[0]?.verified === true;
}
