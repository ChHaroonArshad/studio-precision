import { requireGymAccess, requireGymRole } from "@/lib/auth/gym-access";
import { identityImagesEnabled, imageUnavailable, serveIdentityImage, uploadIdentityImage } from "@/lib/exercise-media/identity-images";

type Context = { params: Promise<{ gymId: string }> };

export async function GET(_request: Request, { params }: Context) {
  if (!identityImagesEnabled()) return imageUnavailable();
  const session = await requireGymAccess((await params).gymId);
  return session.kind === "authorized" ? serveIdentityImage({ kind: "logo", gym: session.membership.gymId,
    actor: session.userId, supabase: session.supabase }) : imageUnavailable();
}

export async function POST(request: Request, { params }: Context) {
  if (!identityImagesEnabled()) return imageUnavailable();
  const session = await requireGymRole((await params).gymId, "gym_admin");
  return session.kind === "authorized" ? uploadIdentityImage(request, { kind: "logo", gym: session.membership.gymId,
    actor: session.userId, supabase: session.supabase }) : imageUnavailable();
}
