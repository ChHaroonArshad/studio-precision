import { readAccountUser } from "@/lib/auth/require-user";
import { identityImagesEnabled, imageUnavailable, serveIdentityImage, uploadIdentityImage } from "@/lib/exercise-media/identity-images";

async function access() {
  if (!identityImagesEnabled()) return null;
  const user = await readAccountUser();
  return user.kind === "authenticated" ? { kind: "profile" as const, gym: null, actor: user.id, supabase: user.supabase } : null;
}

export async function GET() {
  const session = await access();
  return session ? serveIdentityImage(session) : imageUnavailable();
}

export async function POST(request: Request) {
  const session = await access();
  return session ? uploadIdentityImage(request, session) : imageUnavailable();
}
