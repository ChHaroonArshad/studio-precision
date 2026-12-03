import { z } from "zod";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { confirmStoredMedia, exerciseMediaBucket, mediaEnabled, reservedMedia } from "@/lib/exercise-media/storage";
import { readMediaBody, validateMedia } from "@/lib/exercise-media/validate";
import { configuredOrigin } from "@/lib/supabase/env";

const metadata = z.object({
  request: z.uuid(), filename: z.string().max(100), kind: z.enum(["photo", "thumbnail", "clip"]),
  description: z.string().trim().min(1).max(500), provenance: z.string().trim().min(1).max(300),
});
const headers = { "Cache-Control": "private, no-store" };
const reply = (message: string, status: number) => Response.json({ message }, { status, headers });

export async function POST(request: Request, { params }: { params: Promise<{ gymId: string; portal: string; exerciseId: string }> }) {
  const { gymId, portal, exerciseId } = await params;
  const role = roleForPortal(portal);
  if (!mediaEnabled() || (role !== "gym_admin" && role !== "trainer") || !z.uuid().safeParse(exerciseId).success)
    return reply("Upload is unavailable.", 404);
  if (request.headers.get("origin") !== configuredOrigin(process.env.APP_ORIGIN, "APP_ORIGIN"))
    return reply("Upload access is unavailable.", 403);
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return reply("Upload access is unavailable.", 403);

  let input: z.infer<typeof metadata>;
  let source: Buffer;
  let details: ReturnType<typeof validateMedia>;
  try {
    const encoded = request.headers.get("X-Studio-Media");
    if (!encoded || encoded.length > 8000 || request.headers.get("content-type") !== "application/octet-stream") throw new Error();
    input = metadata.parse(JSON.parse(decodeURIComponent(encoded)));
    source = await readMediaBody(request);
    details = validateMedia(input.filename, source);
    if ((input.kind === "clip") !== (details.contentType === "video/mp4")) throw new Error();
  } catch {
    return reply("Choose a supported PNG or a fast-start H.264 MP4 up to 30 seconds. Check the file size and the required description and source.", 400);
  }

  try {
    const gym = access.membership.gymId;
    const reservation = await access.supabase.rpc("exercise_media_reserve", {
      p_gym: gym, p_role: role, p_exercise: exerciseId, p_request: input.request,
      p: { kind: input.kind, description: input.description, provenance: input.provenance, mime: details.contentType,
        bytes: details.size, sha256: details.hash, width: details.width, height: details.height, seconds: details.seconds },
    });
    if (reservation.error?.code === "23514") return reply("The media library has reached its storage limit.", 409);
    if (reservation.error?.code === "23505" || reservation.error?.code === "40001")
      return reply("This upload conflicts with an existing reservation or media record.", 409);
    if (reservation.error?.code === "42501") return reply("You cannot change this exercise’s media.", 403);
    const decoded = reservedMedia.safeParse(reservation.data);
    if (!decoded.success || !decoded.data.path.startsWith(`${gym}/${exerciseId}/`)) return reply("Upload is unavailable.", 503);
    const asset = decoded.data;
    if (asset.state === "archived") return reply("This media version is archived.", 409);
    if (asset.state === "reserved") {
      const bucket = access.supabase.storage.from(exerciseMediaBucket);
      // A prior attempt may have stored the immutable bytes before its database acknowledgement.
      await bucket.upload(asset.path, new Uint8Array(source), { upsert: false, contentType: details.contentType, cacheControl: "0" });
      const stored = await bucket.download(asset.path);
      if (stored.error || !stored.data || stored.data.size !== details.size
        || !await confirmStoredMedia(gym, asset.id, access.userId, Buffer.from(await stored.data.arrayBuffer()), details.hash))
        return reply("The uploaded media could not be verified. It is unavailable to Members.", 503);
    }
    return reply("Exercise media saved.", 200);
  } catch {
    return reply("The uploaded media could not be verified. It is unavailable to Members.", 503);
  }
}
