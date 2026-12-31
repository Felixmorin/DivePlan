import { z } from "zod";
import { context, type Sections } from "./contracts";
import { inside, overlap, type Week } from "./season";

const day = z.iso.date();
export const types = ["Absence", "Sans impact", "Blessure", "Camp / voyage", "Examens", "Congé", "Absence scolaire", "Installation indisponible",
  "Matériel indisponible", "Modification d’horaire", "Restriction individuelle", "Retour progressif", "Autre"] as const;
export const statuses = ["Normal", "Adaptation légère", "Repos"] as const;
export const rule = z.strictObject({
  type: z.enum(types),
  name: z.string().trim().min(1).max(120).refine(s => !s.includes("\0")).optional(),
  position: z.enum(["P1","P2"]).optional(),
  equipment: z.string().trim().min(1).max(100).refine(s => !s.includes("\0")).optional(),
  status: z.enum(statuses),
  start: day, end: day, review: day.nullable(),
  area: z.string().trim().max(120).regex(/^[^\0]*$/),
  instruction: z.string().trim().min(1).max(1000).regex(/^[^\0]+$/),
  reduction: z.int().min(0).max(100)
}).refine(r => r.start <= r.end && (!r.review || r.review >= r.start))
  .refine(r => r.type !== "Sans impact" || r.status === "Normal")
  .refine(r => r.status === "Repos" ? r.reduction === 100 :
    r.status === "Normal" ? r.reduction === 0 : r.reduction < 100);

export const constraintContext = context.extend({ athleteId: context.shape.groupId });
export const decision = constraintContext.extend({
  requestId: z.uuid().toLowerCase(), id: z.uuid().toLowerCase(),
  revision: z.int().positive(), sequence: z.int().nonnegative(),
  rule: rule.nullable()
});
export type Rule = z.infer<typeof rule>;
export type Decision = z.infer<typeof decision>;
export type Restriction = Rule & { id: string };
export type Event = {
  sequence: number; revision: number; createdAt: Date;
  decision: { id: string; rule: Rule | null; approved: string[] };
  impact: { weeks: Impact[] };
};
type Slot = Sections["slots"][number];
export type Schedule = {
  data: Sections; matches: { state: string; sessionId?: string; date?: string }[];
  weeks: Week[]; effectiveFrom: string;
};

export function activeRules(events: Pick<Event,"decision">[]) {
  const current = new Map<string, Restriction>();
  for (const { decision: { id, rule } } of events) {
    if (rule) current.set(id, { ...rule, id });
    else current.delete(id);
  }
  return Array.from(current.values()).sort((a, b) => a.start.localeCompare(b.start));
}

export function sessionResources(s: Slot) {
  const resources = new Set(s.equipment);
  if (s.content.includes("Piscine")) resources.add("Piscine");
  if (s.content.includes("À sec")) resources.add("Entraînement à sec");
  return resources;
}

export function concerns(s: Slot, r: Rule) {
  return inside(s.date, r) && (!r.position || s.position === r.position) &&
    (!r.equipment || sessionResources(s).has(r.equipment));
}

export function applicable({ data, matches }: Schedule) {
  return data.slots.filter((_, i) => !["CANCELLED", "NOT_APPLICABLE"].includes(matches[i].state));
}

// The coach approves specific slots. A later publication cannot silently
// extend a restriction to new or rescheduled training.
export function adjustment(events: Pick<Event,"decision">[]) {
  const latest = new Map<string, Event["decision"]>();
  for (const { decision } of events) latest.set(decision.id, decision);
  const reductions = new Map<string, number>();
  for (const { rule, approved } of latest.values()) {
    if (!rule) continue;
    for (const key of approved) reductions.set(key, Math.max(rule.reduction, reductions.get(key) ?? 0));
  }
  return reductions;
}

export function slotKey(s: Slot) {
  // Keep approvals for legacy slots stable until an intention actually changes.
  const key: unknown[] = [s.id, s.date, s.position, s.time, s.duration, s.content, s.volume,
    s.sessionId, s.planningEventId, ...(s.equipment ?? [])];
  if (s.dryland != null || s.intensity || s.sessionType || s.objectives?.length) {
    key.push([s.dryland,s.intensity,s.sessionType,s.objectives?.map(o => [o.title,o.priority])]);
  }
  return JSON.stringify(key);
}

export function adjusted(slots: Slot[], reductions: Map<string, number>) {
  return slots.flatMap(s => {
    const percent = reductions.get(slotKey(s)) ?? 0;
    if (percent === 100) return [];
    if (!percent || s.volume === null) return [s];
    return [{ ...s, volume: Math.round(s.volume * (100 - percent) / 100) }];
  });
}

export function staleRules(plan: Schedule, events: Pick<Event,"decision">[]) {
  const slots = applicable(plan);
  const keys = new Set(slots.map(slotKey));
  const latest = new Map(events.map(e => [e.decision.id, e.decision]));
  return activeRules(events).filter(r => {
    const approved = latest.get(r.id)!.approved;
    return approved.some(key => !keys.has(key)) ||
      slots.filter(s => concerns(s, r)).length !== approved.length;
  }).map(r => r.id);
}

export function scheduledLoad(rows: Slot[]) {
  return {
    sessions: rows.length,
    volume: rows.every(s => s.volume !== null) ? rows.reduce((sum, s) => sum + (s.volume ?? 0), 0) : null
  };
}

function load(slots: Slot[], week: Week) {
  return scheduledLoad(slots.filter(s => inside(s.date, week)));
}

export function aggregateWeeks(plan: Schedule, original: Schedule, events: Event[]) {
  const initial = applicable(original);
  const base = applicable(plan);
  const planned = adjusted(base, adjustment(events));
  const rules = activeRules(events);
  const targets = new Map(plan.data.volumes.map(item => [item.week, item.volume]));
  return plan.weeks.map(w => {
    const week = { ...w, start: w.start < plan.effectiveFrom ? plan.effectiveFrom : w.start };
    const matches = plan.matches.filter((m, i) => inside(m.date ?? plan.data.slots[i].date, week));
    const active = rules.filter(r => overlap(r, week));
    return {
      ...week, target: targets.get(w.start) ?? null, initial: load(initial, week), base: load(base, week), adjusted: load(planned, week),
      unknown: matches.filter(m => ["UNKNOWN", "SCHEDULED", "UNLINKED"].includes(m.state)).length,
      completed: new Set(matches.filter(m => m.state === "COMPLETED").map(m => m.sessionId)).size,
      absent: matches.filter(m => m.state === "ABSENT").length,
      unavailable: matches.filter(m => m.state === "UNAVAILABLE").length,
      status: active.some(r => r.status === "Repos") ? "Repos" :
        active.some(r => r.status === "Adaptation légère") ? "Adaptation légère" : "Normal",
      constraints: active.map(r => r.id)
    };
  });
}
export type ConstraintWeek = ReturnType<typeof aggregateWeeks>[number];
export type Impact = Pick<ConstraintWeek, "number" | "start" | "end"> & {
  before: ConstraintWeek["base"]; after: ConstraintWeek["base"]; overlaps: number; affected?: number; minuteDelta?: number;
};
