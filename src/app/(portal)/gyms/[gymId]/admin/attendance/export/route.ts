import { parseAttendanceFilters } from "@/lib/attendance/filters";
import { readAttendanceExport } from "@/lib/attendance/read";
import { requireGymRole } from "@/lib/auth/gym-access";
import { encodeCsvCell } from "@/lib/reports/csv";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request, { params }: { params: Promise<{ gymId: string }> }) {
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") {
    return Response.json({ error: "Export unavailable." }, { status: access.kind === "unavailable" ? 503 : 403, headers: privateHeaders });
  }
  const query = new URL(request.url).searchParams;
  const filters = parseAttendanceFilters({ date: query.get("date") ?? undefined, q: query.get("q") ?? undefined });
  if (!filters.date || query.getAll("date").length !== 1 || query.getAll("q").length > 1) {
    return Response.json({ error: "Choose one valid date or recent history." }, { status: 400, headers: privateHeaders });
  }
  const result = await readAttendanceExport(access.supabase, access.membership.gymId,
    filters.date === "recent" ? null : filters.date, filters.search);
  if (result.kind !== "ready") return Response.json({
    error: result.kind === "too-large" ? "Too many matching visits. Filter by date or member." : "Export unavailable. Try again later.",
  }, { status: result.kind === "too-large" ? 422 : 503, headers: privateHeaders });

  const rows = [["Member name", "Member number", "Gym-local date", "Check-in timestamp", "Recorded timezone",
    "Visit status", "Checkout timestamp", "Duration minutes"],
    ...result.rows.map(row => {
      const finished = row.checked_out_at;
      return [row.member.full_name, row.member.member_number, row.attendance_date, row.checked_in_at, row.timezone,
        finished ? "Completed" : row.session_tracked ? "Open" : "Daily check-in", finished ?? "",
        finished ? Math.round((Date.parse(finished) - Date.parse(row.checked_in_at)) / 600) / 100 : ""];
    })];
  const csv = "\ufeff" + rows.map(row => row.map(encodeCsvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: {
    ...privateHeaders,
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="attendance-${filters.date}.csv"`,
  } });
}
