import { requireGymRole } from "@/lib/auth/gym-access";
import { progressBoard, progressPage } from "@/lib/progress/model";

export async function GET(request: Request, { params }: { params: Promise<{ gymId: string; portal: string }> }) {
  const { gymId, portal } = await params;
  const headers = { "Cache-Control": "private, no-store" };
  if (portal !== "member") return new Response("Not found", { status: 404, headers });
  const access = await requireGymRole(gymId, "member");
  if (access.kind !== "authorized") return new Response("Access unavailable", { status: 403, headers });
  const page = progressPage(new URL(request.url).searchParams.get("page"));
  const { data, error } = await access.supabase.rpc("member_progress_board", {
    p_gym: access.membership.gymId, p_role: "member", p_member: null, p_offset: (page - 1) * 12,
  });
  const decoded = progressBoard.safeParse(data);
  if (error || !decoded.success) return new Response("Progress is unavailable", { status: 503, headers });
  if (!decoded.data.member) return new Response("No linked member", { status: 404, headers });
  const { today, records, training, strength, nutrition_days } = decoded.data;
  return Response.json({ date: today, page, nextPage: records.length > 12 && page < 201 ? page + 1 : null,
    records: records.slice(0, 12), training, strength, nutritionDays: nutrition_days }, {
    headers: { ...headers, "Content-Disposition": 'attachment; filename="studio-progress.json"' },
  });
}
