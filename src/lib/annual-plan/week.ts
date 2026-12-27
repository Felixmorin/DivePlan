import { z } from "zod";
import { context, sections, type Goals, type Sections } from "./contracts";
import { inside, type Week } from "./season";

export type Slot = Sections["slots"][number];
const slot = sections.shape.slots.element;
const goal = sections.shape.commonGoals.element;
export const weekCommand = context.extend({
  requestId: z.uuid().toLowerCase(), expected: z.int().positive(), week: z.int().positive(),
  change: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("save"), slot }),
    z.strictObject({ kind: z.literal("remove"), id: z.string() }),
    z.strictObject({ kind: z.literal("schedule"), id: z.string() }),
    z.strictObject({ kind: z.literal("copy"), destination: z.int().positive() }),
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

export function copyPreview(slots: Slot[], source: Week, destination: Week, from: string, schedules: Set<string>) {
  const dates = daysOf(destination, from);
  const occupied = [...slots];
  return slots.filter(s => s.date >= from && inside(s.date, source)).map(s => {
    const date = dates.find(d => new Date(d).getUTCDay() === new Date(s.date).getUTCDay());
    const { position, time, duration, equipment, content, volume } = s;
    const next = { id: s.id, date: date ?? s.date, position, time, duration, equipment, content, volume };
    const conflict = occupied.find(other => collision(next, other));
    const reason = !date ? "Jour hors période" : conflict ? "Conflit avec " + conflict.position + " à " + conflict.time :
      schedules.has(date + "T" + time) ? "Horaire ou séance déjà présent à cette heure" :
      !slot.safeParse(next).success ? "Heure locale invalide" : null;
    if (!reason) occupied.push(next);
    return { next, reason, date };
  });
}

export function updateSchedule(data: Sections, goals: Goals, change: Change, week: Week, copies: ReturnType<typeof copyPreview>,
  from: string, requestId: string, individual: boolean) {
  const inWeek = (s: Slot) => inside(s.date, week) && s.date >= from;
  const slots = data.slots;
  if (change.kind === "goal" || change.kind === "removeGoal") {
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
    if (individual) return updated;
    data.commonGoals = updated;
  } else if (change.kind === "copy") {
    data.slots = [...slots, ...copies.flatMap(({ next, reason }, i) =>
      reason ? [] : [{ ...next, id: requestId + "." + i }])];
  } else if (change.kind === "save") {
    const next = change.slot;
    const current = slots.find(s => s.id === next.id);
    if (!inWeek(next) || (current && !inWeek(current))) throw new Error("Créneau hors semaine.");
    if (slots.some(s => s.id !== next.id && collision(s, next))) throw new Error("Conflit avec un autre créneau.");
    data.slots = [...slots.filter(s => s.id !== next.id), next];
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