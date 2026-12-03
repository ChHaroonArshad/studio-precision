import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { ChartColumnIncreasing, ClipboardList, Ruler, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { saveProgress, type ProgressAction } from "@/app/(portal)/gyms/[gymId]/[portal]/progress/actions";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { categories, metricKeys, metrics, progressAmount, sources, statuses, units, type Goal, type Measurement, type ProgressBoard, type ProgressRole } from "@/lib/progress/model";
import { fieldStyle, ProgressDisclosure, ProgressField, ProgressForm } from "./form";

const panel = "min-w-0 space-y-4 rounded-2xl border border-border bg-surface-raised p-4 shadow-sm sm:p-6";
const card = "min-w-0 rounded-xl border border-border bg-background/60 p-4";
const note = "break-words text-sm leading-relaxed text-muted-foreground";
type Action = (kind: ProgressAction) => (state: Parameters<typeof saveProgress>[3], data: FormData) => ReturnType<typeof saveProgress>;

function path(href: string, params: Record<string, string | number | null>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, String(value));
  return query.size ? href + "?" + query : href;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border-strong p-4 text-sm text-muted-foreground">{children}</p>;
}

function Revision({ record }: { record?: Measurement | Goal }) {
  return <><input type="hidden" name="id" value={record?.id ?? ""} /><input type="hidden" name="version" value={record?.version ?? 0} /></>;
}

function Amount({ name, value, required = false }: { name: string; value?: string; required?: boolean }) {
  return <input name={name} inputMode="decimal" pattern="[0-9]{1,5}([.][0-9]{1,3})?" maxLength={9}
    className={fieldStyle} defaultValue={value} required={required} />;
}

function MeasurementForm({ action, today, record }: { action: Action; today: string; record?: Measurement }) {
  return <ProgressForm action={action("measurement")} label={record ? "Save corrected measurement" : "Save measurements"}>
    <Revision record={record} />
    <ProgressField label="Measurement date"><input name="day" type="date" max={today} defaultValue={record?.recorded_on ?? today} className={fieldStyle} required /></ProgressField>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProgressField label="Weight unit"><select name="weight_unit" className={fieldStyle}><option value="kg">Kilograms</option><option value="lb">Pounds</option></select></ProgressField>
      <ProgressField label="Length unit"><select name="length_unit" className={fieldStyle}><option value="cm">Centimeters</option><option value="in">Inches</option></select></ProgressField>
      {metricKeys.map(key => <ProgressField key={key} label={metrics[key][0] + (key === "body_fat" ? " (%)" : "")}>
        <Amount name={key} value={record?.value[key]} />
      </ProgressField>)}
      <ProgressField label="Body fat measurement method"><select name="method" className={fieldStyle} defaultValue={record?.value.method ?? ""}>
        <option value="">Select if applicable</option>{Object.entries(sources).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></ProgressField>
    </div>
    <ProgressField label="Private notes (optional)"><textarea name="notes" rows={2} maxLength={800}
      className={fieldStyle} defaultValue={record?.value.notes} /></ProgressField>
  </ProgressForm>;
}

function GoalForm({ action, record }: { action: Action; record?: Goal }) {
  return <ProgressForm action={action("goal")} label={record ? "Update goal" : "Save goal"}>
    <Revision record={record} />
    <ProgressField label="Goal name"><input name="title" className={fieldStyle} defaultValue={record?.value.title} required maxLength={100} /></ProgressField>
    <div className="grid gap-3 sm:grid-cols-2">
      <ProgressField label="Category"><select name="category" className={fieldStyle} defaultValue={record?.value.category}>
        {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></ProgressField>
      <ProgressField label="Unit"><select name="unit" className={fieldStyle} defaultValue={record?.value.unit}>
        {units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
      </select></ProgressField>
      <ProgressField label="Target"><Amount name="target" value={record?.value.target} required /></ProgressField>
      <ProgressField label="Current progress"><Amount name="current" value={record?.value.current} /></ProgressField>
      <ProgressField label="Target date (optional)"><input name="due" type="date" className={fieldStyle} defaultValue={record?.value.due ?? ""} /></ProgressField>
      <ProgressField label="Goal status"><select name="status" className={fieldStyle} defaultValue={record?.value.status ?? "active"}>
        {statuses.map(status => <option key={status} value={status}>{status === "complete" ? "Complete" : status === "paused" ? "Paused" : "Active"}</option>)}
      </select></ProgressField>
    </div>
  </ProgressForm>;
}

function TrainingSummary({ data }: { data: ProgressBoard }) {
  const { training, strength, nutrition_days } = data;
  if (!training) return null;
  const count = (key: "attendance" | "workouts") => training.reduce((sum, entry) => sum + entry[key], 0);
  const summaries = [
    { label: "Gym visits", count: count("attendance"), max: Math.max(1, ...training.map(day => day.attendance)), key: "attendance" },
    { label: "Workouts completed", count: count("workouts"), max: Math.max(1, ...training.map(day => day.workouts)), key: "workouts" },
  ] as const;
  const maximumByExercise = new Map<string, number>();
  for (const row of strength) maximumByExercise.set(row.exercise, Math.max(Number(row.kg), maximumByExercise.get(row.exercise) ?? 0));
  return <section className={panel}>
    <PanelHeading title="Training rhythm" icon={<ChartColumnIncreasing />} detail="Activity recorded over the last 28 gym-local days." />
    <div className="grid gap-3 sm:grid-cols-2">
      {summaries.map(({ key, label, count, max }) => <div className={card} key={key}>
        <h3 className="text-sm font-semibold text-muted-foreground">{label}</h3>
        <p className="mt-1 text-3xl font-bold tabular-nums">{count}</p>
        {count > 0 ? <div aria-hidden="true" className="mt-3 grid h-14 grid-cols-[repeat(28,minmax(0,1fr))] items-end gap-0.5">
          {training.map(day => <span key={day.day} className="rounded-t-sm bg-sage-deep"
            style={{ height: `${100 * day[key] / max}%` }} />)}
        </div> : <p className={note}>No activity recorded during this period.</p>}
      </div>)}
    </div>
    {training.some(day => day.attendance || day.workouts) && <ProgressDisclosure label="View daily activity">
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">{training.filter(day => day.attendance || day.workouts).map(day =>
        <div key={day.day} className={card}><dt className="text-sm font-bold">{day.day}</dt>
          <dd className={note}>{day.attendance} visits · {day.workouts} workouts</dd></div>)}</dl>
    </ProgressDisclosure>}
    {nutrition_days != null && <p className={note}>Nutrition logged on {nutrition_days} of these 28 days.</p>}
    <h3 className="font-bold">Recorded strength</h3>
    {strength.length > 0 ? <ul className="grid gap-2 sm:grid-cols-2">{strength.map(row => <li className={card} key={row.day + row.exercise}>
      <p className="break-words text-sm font-bold">{row.exercise}</p>
      <p className={note}>{row.day} · Highest logged set <strong className="text-foreground">{progressAmount(row.kg)} kg</strong></p>
      <div aria-hidden="true" className="mt-2 h-1.5 rounded-full bg-surface-muted"><div className="h-full rounded-full bg-sage-deep"
        style={{ width: `${100 * Number(row.kg) / Math.max(1, maximumByExercise.get(row.exercise) ?? 0)}%` }} /></div>
    </li>)}</ul> : <Empty>No completed workout with a logged weight in this period.</Empty>}
  </section>;
}

function MeasurementTrend({ records }: { records: Measurement[] }) {
  const metric = metricKeys.find(key => records.filter(record => record.value[key]).length >= 2);
  if (!metric) return null;
  const points = records.filter(record => record.value[metric]).slice().reverse();
  const values = points.map(record => Number(record.value[metric]));
  const max = Math.max(...values);
  return <section className={card}>
    <h3 className="font-bold">{metrics[metric][0]} trend</h3>
    <p className={note}>Recorded measurements on this page, in {metrics[metric][1]}. Bars start at zero.</p>
    <ol className="mt-3 space-y-2">{points.map((record, index) => <li key={record.id} className="grid grid-cols-[7rem_minmax(0,1fr)_4.5rem] items-center gap-2 text-xs tabular-nums sm:text-sm">
      <time dateTime={record.recorded_on}>{record.recorded_on}</time>
      <span aria-hidden="true" className="h-2 rounded-full bg-surface-muted"><span className="block h-full rounded-full bg-sage-deep"
        style={{ width: `${100 * values[index] / max}%` }} /></span>
      <span className="text-right font-semibold">{progressAmount(record.value[metric])}</span>
    </li>)}</ol>
  </section>;
}

function RecordControls({ action, record, today }: { action: Action; record: Goal | Measurement; today: string }) {
  return <ProgressDisclosure label={record.kind === "goal" ? "Edit goal" : "Correct measurement"}>
    <div className="space-y-3">
      {record.kind === "goal" ? <GoalForm action={action} record={record} /> : <MeasurementForm action={action} record={record} today={today} />}
      <div className="rounded-lg border border-border p-3">
        <ProgressForm action={action("hide")} label="Remove from progress view"><Revision record={record} />
          <p className={note}>This hides the record from your progress view and from trainer review.</p>
        </ProgressForm>
      </div>
    </div>
  </ProgressDisclosure>;
}

export function ProgressWorkspace({ gym, role, href, page, data }: {
  gym: string; role: ProgressRole; href: string; page: number; data: ProgressBoard;
}) {
  const self = role === "member";
  const action: Action = kind => saveProgress.bind(null, gym, randomUUID(), kind);
  const rows = data.records.slice(0, 12);
  const goals = rows.filter(record => record.kind === "goal");
  const measurements = rows.filter(record => record.kind === "measurement");
  const share = data.sharing;
  // MOTION: Bring in the progress workspace without delaying access to its forms or measurements.
  return <OperationReveal className="mt-5 space-y-5">
    {!self && <form action={href} className={panel + " flex flex-wrap items-end gap-3 space-y-0"}>
      <div className="min-w-44 flex-1"><ProgressField label="Assigned member"><select name="member" required className={fieldStyle} defaultValue={data.member ?? ""}>
        <option value="">Select a member</option>{data.roster.map(row => <option key={row.id} value={row.id}>{row.full_name} · {row.member_number}</option>)}
      </select></ProgressField></div>
      <Button variant="secondary" type="submit" className="min-h-11">Review progress</Button>
    </form>}
    {!data.member ? <Empty>{self ? "Your gym has not linked a member record to this account." : "Choose a currently assigned member to see what they have shared."}</Empty> : <>
      {self && <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={panel}>
          <PanelHeading title="Record measurements" icon={<Ruler />} detail="All measurements are optional. Add only what you want to track." />
          <ProgressDisclosure label="Add measurements"><MeasurementForm action={action} today={data.today} /></ProgressDisclosure>
          <p className={note}>Recorded values can help you track changes. They do not provide a medical assessment.</p>
        </section>
        <section className={panel}>
          <PanelHeading title="Your goals" icon={<ClipboardList />} detail="Choose a goal and decide how you want to track it." />
          <ProgressDisclosure label="Create a goal"><GoalForm action={action} /></ProgressDisclosure>
        </section>
      </div>}
      <TrainingSummary data={data} />
      {!self && !share?.training && !share?.measurements && <Empty>This member has not shared progress with the current trainer assignment.</Empty>}
      {(self || share?.measurements) && <section className={panel}>
        <PanelHeading title="Measurement history" icon={<Ruler />} detail="Measurements are shown in kilograms and centimeters." />
        <MeasurementTrend records={measurements} />
        {measurements.length ? <ul className="grid gap-3 lg:grid-cols-2">{measurements.map(record => <li className={card} key={record.id}>
          <h3 className="font-bold">{record.recorded_on}</h3>
          <dl className="my-2 grid grid-cols-2 gap-2">{metricKeys.filter(key => record.value[key]).map(key => <div key={key}>
            <dt className="text-xs text-muted-foreground">{metrics[key][0]}</dt>
            <dd className="font-bold tabular-nums">{progressAmount(record.value[key])} {metrics[key][1]}</dd>
          </div>)}</dl>
          {record.value.method && <p className={note}>{sources[record.value.method]}</p>}
          {self && record.value.notes && <p className={note + " whitespace-pre-line"}>{record.value.notes}</p>}
          {self && <RecordControls action={action} record={record} today={data.today} />}
        </li>)}</ul> : <Empty>No measurements on this page.</Empty>}
      </section>}
      {self && goals.length > 0 && <section className={panel}>
        <PanelHeading title="Goal history" icon={<ClipboardList />} detail="Review your recorded milestones and update your progress." />
        <ul className="grid gap-3 lg:grid-cols-2">{goals.map(goal => <li className={card} key={goal.id}>
          <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="break-words font-bold">{goal.value.title}</h3>
            <span className="rounded-full bg-sage-soft px-3 py-1 text-xs font-bold text-sage-deep capitalize">{goal.value.status}</span></div>
          <p className={note}>{categories[goal.value.category]}{goal.value.due && " · Target " + goal.value.due}</p>
          <meter className="mt-3 h-3 w-full" min={0} max={Number(goal.value.target)}
            value={Math.min(Number(goal.value.current), Number(goal.value.target))} aria-label={goal.value.title + " progress"} />
          <p className="text-sm font-bold tabular-nums">{progressAmount(goal.value.current)} / {progressAmount(goal.value.target)} {goal.value.unit}</p>
          <ProgressDisclosure label="View goal updates">
            <ol className="mt-2 space-y-1">{goal.history.map(event => <li key={event.version} className={note}>
              {event.recorded_on} · {progressAmount(event.current)} / {progressAmount(event.target)} {event.unit} · {event.status}</li>)}</ol>
          </ProgressDisclosure>
          <RecordControls action={action} record={goal} today={data.today} />
        </li>)}</ul>
      </section>}
      {(page > 1 || data.records.length > 12 || self) && <nav aria-label="Progress history" className="flex flex-wrap gap-2">
        {page > 1 && <Button asChild variant="secondary"><Link prefetch={false} href={path(href, { page: page - 1, member: self ? null : data.member })}>Previous page</Link></Button>}
        {data.records.length > 12 && page < 201 && <Button asChild variant="secondary"><Link prefetch={false} href={path(href, { page: page + 1, member: self ? null : data.member })}>Next page</Link></Button>}
        {self && <Button asChild variant="secondary"><a href={path(href + "/export", { page })}>Download this progress page</a></Button>}
      </nav>}
      {self && <section className={panel}>
        <PanelHeading title="Trainer sharing" icon={<ShieldCheck />} detail="Choose what your currently assigned trainer may see. Personal notes, goals, and nutrition logs stay private." />
        {share?.id ? <ProgressForm action={action("share")} label="Save sharing settings">
          <input type="hidden" name="id" value={share.id} /><input type="hidden" name="version" value={share.version} />
          <label className="flex items-start gap-3 text-sm font-semibold"><input type="checkbox" name="training" value="yes" className="mt-0.5 size-5 shrink-0 accent-sage-deep" defaultChecked={share.training} />
            Share visits, completed workouts, and logged strength</label>
          <label className="flex items-start gap-3 text-sm font-semibold"><input type="checkbox" name="measurements" value="yes" className="mt-0.5 size-5 shrink-0 accent-sage-deep" defaultChecked={share.measurements} />
            Share body measurements and measurement methods</label>
          <p className={note}>You can change either setting at any time. Sharing ends when your trainer assignment ends.</p>
        </ProgressForm> : <Empty>No current trainer assignment.</Empty>}
      </section>}
    </>}
  </OperationReveal>;
}
