import { requireGymRole } from "@/lib/auth/gym-access";
import { buildReportCsv } from "@/lib/reports/csv";
import { parseReportRange } from "@/lib/reports/model";
import { readGymReport } from "@/lib/reports/read";

const privateHeaders = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};

export async function GET(request: Request,{params}: {params: Promise<{gymId: string}>}) {
  const {gymId} = await params;
  const access = await requireGymRole(gymId,"gym_admin");
  if (access.kind !== "authorized") {
    return Response.json({error:"Export unavailable."},{status: access.kind === "unavailable" ? 503 : 403,headers: privateHeaders});
  }
  const query = new URL(request.url).searchParams;
  const range = query.getAll("from").length <= 1 && query.getAll("to").length <= 1 ?
    parseReportRange(query.get("from"),query.get("to")) : null;
  if (!range) return Response.json({error:"Choose a valid reporting period."},{status:400,headers:privateHeaders});
  const report = await readGymReport(access.supabase,access.membership.gymId,range);
  if (report.kind === "limited") return Response.json({error:"Report request limit reached. Try again in a minute."},
    {status:429,headers:{...privateHeaders,"Retry-After":"60"}});
  if (report.kind !== "ready") {
    return Response.json({error:"Export unavailable for this period."},{
      status:report.kind === "invalid" ? 400 : report.kind === "denied" ? 403 : 503,
      headers:privateHeaders,
    });
  }
  return new Response(buildReportCsv(report),{
    headers:{...privateHeaders,"Content-Type":"text/csv; charset=utf-8",
      "Content-Disposition":`attachment; filename="studio-precision-${report.from}-${report.to}.csv"`},
  });
}
