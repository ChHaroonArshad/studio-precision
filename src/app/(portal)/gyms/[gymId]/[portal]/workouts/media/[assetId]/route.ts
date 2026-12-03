import { createHash } from "node:crypto";
import { z } from "zod";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { exerciseMediaBucket, mediaAsset, mediaEnabled } from "@/lib/exercise-media/storage";
import { mediaRange } from "@/lib/exercise-media/validate";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const unavailable = () => new Response("Media unavailable", { status: 404, headers });

export async function GET(request: Request, { params }: { params: Promise<{ gymId: string; portal: string; assetId: string }> }) {
  const { gymId, portal, assetId } = await params;
  const role = roleForPortal(portal);
  if (!mediaEnabled() || !role || !z.uuid().safeParse(assetId).success) return unavailable();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return unavailable();
  const workout = z.uuid().safeParse(new URL(request.url).searchParams.get("workout")).data ?? null;
  const gym = access.membership.gymId;
  const { data, error } = await access.supabase.rpc("exercise_media_asset", {
    p_gym: gym, p_role: role, p_asset: assetId, p_workout: workout,
  });
  const decoded = mediaAsset.safeParse(data);
  if (error || !decoded.success || !decoded.data.path.startsWith(gym + "/")) return unavailable();
  const asset = decoded.data;
  const range = mediaRange(request.headers.get("range"), asset.bytes);
  if (!range) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": "bytes */" + asset.bytes } });
  const stored = await access.supabase.storage.from(exerciseMediaBucket).download(asset.path);
  if (stored.error || !stored.data || stored.data.size !== asset.bytes) return unavailable();
  const full = Buffer.from(await stored.data.arrayBuffer());
  if (createHash("sha256").update(full).digest("hex") !== asset.hash) return unavailable();
  const bytes = full.subarray(range.start, range.end + 1);
  return new Response(new Uint8Array(bytes), { status: range.partial ? 206 : 200, headers: {
    ...headers, "Content-Type": asset.mime, "Content-Length": String(bytes.length), "Accept-Ranges": "bytes",
    "Content-Security-Policy": "default-src 'none'",
    ...(range.partial ? { "Content-Range": `bytes ${range.start}-${range.end}/${asset.bytes}` } : {}),
  } });
}
