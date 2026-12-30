import { z } from "zod";
import { context, sections, type Goals, type Sections } from "./contracts";
import { inside, type Week } from "./season";

export type Slot = Sections["slots"][number];
const slot = sections.shape.slots.element;
const goal = sections.shape.commonGoals.element;
export const weekCommand = context.extend({
  requestId: z.uuid().toLowerCase(), expected: z.int().positive(), week: z.int().positive(),
  change: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("assign"), sourcePlan: z.uuid(), sourceRevision:z.int().positive(), id:z.string() }),
    z.strictObject({ kind: z.literal("notes"), notes: z.string().max(2000) }),
    z.strictObject({ kind: z.literal("batch"), ids: z.array(z.string()).min(1).max(14),
      intensity: slot.shape.intensity, sessionType: slot.shape.sessionType,
      content: slot.shape.content.optional(), objective: slot.shape.objectives.unwrap().element.optional(),
      distribute: z.boolean().optional() }),
    z.strictObject({ kind: z.literal("save"), slot }),
    z.strictObject({ kind: z.literal("remove"), id: z.string() }),
    z.strictObject({ kind: z.literal("schedule"), id: z.string() }),
    z.strictObject({ kind: z.literal("copy"), destination: z.int().positive(),
      source: z.int().positive().optional(), focus: z.boolean().optional(), types: z.boolean().optional(),
      intensity: z.boolean().optional(), volume: z.boolean().optional(), objectives: z.boolean().optional(),
      drafts: z.boolean().optional(), adaptations: z.boolean().optional(), schedule: z.boolean().optional() }),
    z.strictObject({ kind: z.literal("prepare"), items: z.array(z.strictObject({
      id: z.string(), title: z.string().trim().min(1).max(200), volume: z.int().nonnegative().nullable()
    })).min(1).max(14) }),
    z.strictObject({ kind: z.literal("goal"), goal }),
    z.strictObject({ kind: z.literal("removeGoal"), id: z.string() })
  ])
});
export type WeekCommand = z.infer<typeof weekCommand>;
export type Change = WeekCommand["change"];

export function daysOf(week: Week, from: string) {
  const dates: string[] = [];
  const cursor = new Date(week.start < from ? from : week.start);
  while (cursor.toISOString().slice(0, 10) <= week.end) {
    dates.push(cursor.toISOString().slice(0, 10));
    if (dates.at(-1) === week.end) break;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function minutes(s: Slot) {
  return Date.parse(s.date + "T" + s.time + "Z") / 60000;
}

function collision(a: Slot, b: Slot) {
  return a.date === b.date && a.position === b.position ||
    minutes(a) < minutes(b) + b.duration && minutes(b) < minutes(a) + a.duration;
}

export function copyPreview(slots: Slot[], source: Week, destination: Week, from: string, schedules: Set<string>, options?: Extract<Change,{kind:"copy"}>, model?: Slot[]) {
  const dates = daysOf(destination, from);
  const occupied = [...slots];
  return slots.filter(s => s.date >= from && inside(s.date, source)).map(s => {
    const date = dates.find(d => new Date(d).getUTCDay() === new Date(s.date).getUTCDay());
    const original = options?.adaptations === false && model ? model.find(item => item.id === s.id) : s;
    const sourceSlot = original ?? s;
    const existing = slots.find(v => v.date === date && v.position === s.position);
    const keep = options?.schedule === false;
    const next: Slot = { ...sourceSlot, id:s.id, date: date ?? s.date };
    if (keep && existing) {
      next.time = existing.time;
      next.duration = existing.duration;
      next.dryland = existing.dryland;
    }
    if (options?.focus === false) next.content = existing?.content ?? next.position;
    if (options?.types === false) next.sessionType = existing?.sessionType;
    if (options?.intensity === false) next.intensity = existing?.intensity;
    if (options?.volume === false) next.volume = existing?.volume ?? null;
    if (!options?.objectives) next.objectives = existing?.objectives;
    if (keep && existing) next.equipment = existing.equipment;
    delete next.sessionId;
    delete next.planningEventId;
    const { time } = next;
    const conflict = occupied.find(other => !(keep && existing === other) && collision(next, other));
    const reason = !original ? "Créneau uniquement individuel" :
      keep && !existing ? "Aucun horaire de destination" :
      keep && (existing?.sessionId || existing?.planningEventId) ? "Séance déjà liée" : !date ? "Jour hors période" : conflict ? "Conflit avec " + conflict.position + " à " + conflict.time :
      schedules.has(date + "T" + time) ? "Horaire ou séance déjà présent à cette heure" :
      !slot.safeParse(next).success ? "Heure locale invalide" : null;
    if (!reason) occupied.push(next);
    return { next, reason, date, replaceId: keep ? existing?.id : undefined };
  });
}

export function updateSchedule(data: Sections, goals: Goals, change: Change, week: Week, copies: ReturnType<typeof copyPreview>,
  from: string, requestId: string, individual: boolean) {
  const inWeek = (s: Slot) => inside(s.date, week) && s.date >= from;
  const slots = data.slots;
  if (change.kind === "notes") {
    const target = data.volumes.find(v => v.week === week.start);
    data.volumes = target ? data.volumes.map(v => v === target ? {...v,notes:change.notes} : v) :
      [...data.volumes,{ week:week.start, volume:null, notes:change.notes }];
  } else if (change.kind === "batch") {
    const ids = new Set(change.ids);
    const selected = slots.filter(s => inWeek(s) && ids.has(s.id));
    if (ids.size !== change.ids.length || selected.length !== ids.size) throw new Error("Créneau inaccessible.");
    data.slots = slots.map(original => {
      if (!ids.has(original.id)) return original;
      const s = {...original};
      if (change.content) s.content = change.content;
      if (change.intensity) s.intensity = change.intensity;
      if (change.sessionType) s.sessionType = change.sessionType;
      if (change.objective && !s.objectives?.some(o => o.title === change.objective?.title))
        s.objectives = [...s.objectives ?? [], change.objective];
      return s;
    });
  } else if (change.kind === "goal" || change.kind === "removeGoal") {
    const list = individual ? goals : data.commonGoals;
    const id = change.kind === "goal" ? change.goal.id : change.id;
    const previous = list.find(g => g.id === id);
    if (previous ? previous.week !== week.start : change.kind === "removeGoal") throw new Error("Objectif inaccessible.");
    if (previous?.evaluationId !== (change.kind === "goal" ? change.goal.evaluationId : previous?.evaluationId)) throw new Error("Évaluation inaccessible.");
    const updated = list.filter(g => g.id !== id);
    if (change.kind === "goal") {
      if (change.goal.week !== week.start || !inside(change.goal.due, week) || change.goal.due < from)
        throw new Error("Échéance hors semaine.");
      updated.push(change.goal);
    }
    if (previous && (!individual || data.slots.some(s => s.objectives?.some(o => o.title === previous.title)))) {
      const replacement = change.kind === "goal" ? change.goal : undefined;
      for (const s of data.slots.filter(inWeek)) {
        if (!s.objectives?.some(o => o.title === previous.title)) continue;
        s.objectives = s.objectives.flatMap(o => o.title !== previous.title ? [o] : replacement ?
          [{title:replacement.title, priority:replacement.priority ?? o.priority}] : []);
      }
    }
    if (individual) return updated;
    data.commonGoals = updated;
  } else if (change.kind === "assign") {
    throw new Error("Créneau source non résolu.");
  } else if (change.kind === "prepare") {
    const selected = new Set(change.items.map(item => item.id));
    if (selected.size !== change.items.length || slots.filter(s => inWeek(s) && selected.has(s.id) && !s.sessionId).length !== selected.size)
      throw new Error("Créneau inaccessible ou déjà préparé.");
  } else if (change.kind === "copy") {
    const edited = new Set(copies.flatMap(c => c.replaceId && !c.reason ? [c.replaceId] : []));
    data.slots = [...slots.filter(s => !edited.has(s.id)), ...copies.flatMap(({ next, reason, replaceId }, i) =>
      reason ? [] : [{ ...next, id: replaceId ?? requestId + "." + i }])];
  } else if (change.kind === "save") {
    const next = change.slot;
    const current = slots.find(s => s.id === next.id);
    if (!inWeek(next) || (current && !inWeek(current))) throw new Error("Créneau hors semaine.");
    if (slots.some(s => s.id !== next.id && collision(s, next))) throw new Error("Conflit avec un autre créneau.");
    if (current) data.slots = slots.map(s => s.id === next.id ? next : s);
    else data.slots = [...slots,next];
  } else {
    const current = slots.find(s => s.id === change.id && inWeek(s));
    if (!current) throw new Error("Créneau inaccessible.");
    if (change.kind === "remove") data.slots = slots.filter(s => s !== current);
    else {
      if (current.sessionId || current.planningEventId) throw new Error("Créneau déjà lié.");
      data.slots = slots.map(s => s === current ? { ...s, planningEventId: requestId } : s);
    }
  }
  return goals;
}

export function classifyVolume(s: Slot, reference?: Slot) {
  if (s.volume == null || !reference?.volume) return "—";
  const pool = s.duration - (s.dryland ?? 0);
  const base = reference.duration - (reference.dryland ?? 0);
  if (!pool || !base) return "—";
  const difference = s.volume * base - reference.volume * pool;
  return difference === 0 ? "modéré" : difference > 0 ? "élevé" : "faible";
}

export function suggestedVolumes(slots: Slot[], target?: number | null) {
  const remaining = slots.filter(s => s.volume == null);
  let minutes = remaining.reduce((n,s) => n + s.duration - (s.dryland ?? 0), 0);
  let available = Math.max(0, (target ?? 0) - slots.reduce((n,s) => n + (s.volume ?? 0), 0));
  return slots.map(s => {
    if (s.volume != null || target == null || !minutes) return s.volume;
    const duration = s.duration - (s.dryland ?? 0);
    const volume = Math.round(available * duration / minutes);
    minutes -= duration;
    available -= volume;
    return volume;
  });
}
