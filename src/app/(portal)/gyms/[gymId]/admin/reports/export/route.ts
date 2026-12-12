import { requireGymRole } from "@/lib/auth/gym-access";
import { buildFrequencyCsv,buildReportCsv,buildTrainerWorkloadCsv } from "@/lib/reports/csv";
import { attendanceFrequencyPage,attendanceFrequencyPageSize,parseReportSelection } from "@/lib/reports/model";
import { readAttendanceFrequency,readGymReport } from "@/lib/reports/read";
import { readTrainerWorkload } from "@/lib/trainers/read";
import { parseTrainerWorkload } from "@/lib/trainers/workload";

const privateHeaders = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};

export async function GET(request: Request,{params}: {params: Promise<{gymId: string}>}) {
  const {gymId} = await params;
  const access = await requireGymRole(gymId,"gym_admin");
  if (access.kind !== "authorized") {
    return Response.json({error:"Export unavailable."},{status: access.kind === "unavailable" ? 503 : 403,headers: privateHeaders});
  }
  const query = new URL(request.url).searchParams;
  if (query.get("view") === "trainer-workload") {
    const selection = !query.has("plan") && ["view", "from", "to", "trainer", "page"].every(key => query.getAll(key).length <= 1)
      ? parseTrainerWorkload(query.get("from"), query.get("to"), query.get("trainer"), query.get("page")) : null;
    if (!selection) return Response.json({ error: "Choose a valid reporting period and trainer." }, { status: 400, headers: privateHeaders });
    const result = await readTrainerWorkload(access.supabase, access.membership.gymId, selection);
    if (result.kind === "limited") return Response.json({ error: "Report request limit reached." },
      { status: 429, headers: { ...privateHeaders, "Retry-After": "60" } });
    if (result.kind !== "ready") return Response.json({ error: "Trainer workload export is unavailable." },
      { status: result.kind === "invalid" || result.kind === "trainer_unavailable" ? 400 : result.kind === "denied" ? 403 : 503, headers: privateHeaders });
    return new Response(buildTrainerWorkloadCsv(result), { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="trainer-workload-${result.from}-${result.to}-page-${selection.page}.csv"` } });
  }
  const range = ["from","to","plan","view","page"].every(key=>query.getAll(key).length<=1) ?
    parseReportSelection(query.get("from"),query.get("to"),query.get("plan")) : null;
  if (!range) return Response.json({error:"Choose a valid reporting period."},{status:400,headers:privateHeaders});
  if(query.get("view")==="attendance") {
    if (!range.from||!range.to) return Response.json({error:"Choose a reporting period."},{status:400,headers:privateHeaders});
    const page=attendanceFrequencyPage(query.get("page"));
    const result=await readAttendanceFrequency(access.supabase,access.membership.gymId,range.from,range.to,range.plan??null,page);
    if(result.kind==="limited") return Response.json({error:"Report request limit reached."},
      {status:429,headers:{...privateHeaders,"Retry-After":"60"}});
    if(result.kind!=="ready") return Response.json({error:"Attendance export unavailable."},{
      status:result.kind==="invalid"||result.kind==="plan_unavailable"?400:503,headers:privateHeaders,
    });
    return new Response(buildFrequencyCsv(result.rows.slice(0,attendanceFrequencyPageSize),result.totals),{
      headers:{...privateHeaders,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":`attachment; filename="attendance-frequency-page-${page}.csv"`},
    });
  }
  const report = await readGymReport(access.supabase,access.membership.gymId,range);
  if (report.kind === "limited") return Response.json({error:"Report request limit reached. Try again in a minute."},
    {status:429,headers:{...privateHeaders,"Retry-After":"60"}});
  if (report.kind !== "ready") {
    return Response.json({error:"Export unavailable for this period."},{
      status:report.kind === "invalid" || report.kind === "plan_unavailable" ? 400 : report.kind === "denied" ? 403 : 503,
      headers:privateHeaders,
    });
  }
  return new Response(buildReportCsv(report),{
    headers:{...privateHeaders,"Content-Type":"text/csv; charset=utf-8",
      "Content-Disposition":`attachment; filename="studio-precision-${report.from}-${report.to}.csv"`},
  });
}
