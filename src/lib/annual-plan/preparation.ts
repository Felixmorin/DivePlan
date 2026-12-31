import { z } from "zod";
import type { Configuration, Sections } from "./contracts";

const date = z.iso.date();
const text = z.string().max(1000).regex(/^[^\0]*$/);
const minutes = z.int().min(0).max(360);
const durations = z.strictObject({ dry: minutes, water: minutes });
const time = z.iso.time({ precision: -1 });
const material = z.string().max(200).regex(/^[^\0]*$/);
const session = durations.extend({
  start: time, equipment: material.optional(),
  custom: z.array(z.string().trim().min(1).max(100).regex(/^[^,\0]+$/)).max(40).optional()
});
export type Training = z.infer<typeof session>;

// Days created before the shared start time recorded one start per activity.
const day = session.extend({
  start: time.optional(), second: session.optional(), rest: z.literal(true).optional(),
  dryStart: time.optional(), waterStart: time.optional(),
  dryEquipment: material.optional(), waterEquipment: material.optional()
});
const priority = z.enum(["A", "B", "C"]);
const key = z.string().regex(/^[\w.-]{1,128}$/);
export const portrait = z.strictObject({
  category: text, technical: text, physical: text, dives: text, strengths: text,
  needs: text, limits: text, objectives: text
});
export const preparation = z.strictObject({
  reference: date.optional(),
  dryStart: time.optional(),
  waterStart: time.optional(),
  week: z.array(day
    .refine(d => !d.second || !!d.start, "Début du premier entraînement requis.")
    .refine(d => !d.rest || (!d.dry && !d.water && !d.start && !d.second && !d.dryStart && !d.waterStart),
      "Un jour de repos ne peut pas contenir d’entraînement.")).length(7),
  facilities: z.array(z.string().min(1).max(100)).max(40),
  breaks: z.array(z.strictObject({ name: text, start: date, end: date, reduced: durations.optional() })).max(100),
  excludedMeetIds: z.array(key).max(500).optional(),
  meets: z.array(z.strictObject({
    name: text, start: date, end: date, priority, eventId: key.optional(),
    entries: z.array(z.strictObject({ athleteId: key, priority })).max(250)
  })).max(500)
});
export type Preparation = z.infer<typeof preparation>;
export const emptyWeek = (): Preparation["week"] => Array.from({ length: 7 }, () => ({ dry: 0, water: 0 }));
export const emptyPreparation = (): Preparation => ({ week: emptyWeek(), breaks: [], facilities: [], meets: [] });

type CalendarTraining = { date: string; time: string; title: string; duration: number | null };

type TypicalWeek = { monday: string; week: Preparation["week"] };

// The wizard stores a single Monday–Sunday pattern. Prefer the most frequent
// pattern, then the latest occurrence when multiple patterns are tied.
export function typicalWeek(schedule: CalendarTraining[]): TypicalWeek | undefined {
  const weeks = new Map<string, Preparation["week"]>();
  const overflow = new Map<string, string>();
  for (const entry of [...schedule].sort((a, b) => a.time.localeCompare(b.time))) {
    if (!entry.duration || entry.duration < 1) continue;
    const date = new Date(entry.date);
    const index = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - index);
    const monday = date.toISOString().slice(0, 10);
    const week = weeks.get(monday) ?? emptyWeek();
    const dry = /\bsec\b|muscu|trampo|dryland|à sec|au sol|préparation physique/i.test(entry.title);
    const row = { start: entry.time, dry: dry ? entry.duration : 0, water: dry ? 0 : entry.duration };
    const first = week[index];
    if (!first.start) week[index] = row;
    else if (!first.second) first.second = row;
    else overflow.set(monday, entry.date);
    weeks.set(monday, week);
  }
  const patterns = new Map<string, number>();
  let best: TypicalWeek | undefined;
  let count = 0;
  for (const [monday, week] of weeks) {
    const key = JSON.stringify([week, overflow.has(monday)]);
    const occurrences = (patterns.get(key) ?? 0) + 1;
    patterns.set(key, occurrences);
    if (occurrences > count || (occurrences === count && (!best || monday > best.monday))) {
      best = { monday, week };
      count = occurrences;
    }
  }
  if (best && overflow.has(best.monday))
    throw new Error("Plus de deux entraînements le " + overflow.get(best.monday) + ". Saisissez la semaine manuellement.");
  return best;
}

type CalendarMeet = { id: string; title: string; date: string; end: string };

export function importCompetitions(prep: Preparation, calendar: CalendarMeet[]) {
  const remaining = new Map(calendar.map(event => [event.id, event]));
  const meets: Preparation["meets"] = [];
  for (const meet of prep.meets) {
    if (!meet.eventId) {
      meets.push(meet);
      continue;
    }
    const event = remaining.get(meet.eventId);
    if (!event) continue;
    remaining.delete(event.id);
    meets.push(meet.start === event.date && meet.end === event.end
      ? meet : { ...meet, start: event.date, end: event.end });
  }
  for (const id of prep.excludedMeetIds ?? []) remaining.delete(id);
  for (const event of remaining.values()) {
    meets.push({ eventId: event.id, name: event.title, start: event.date, end: event.end, priority: "B", entries: [] });
  }
  if (meets.length === prep.meets.length && meets.every((m, i) => m === prep.meets[i])) return prep;
  return { ...prep, meets };
}

export function dayTotals(d: Preparation["week"][number]) {
  return { dry: d.dry + (d.second?.dry ?? 0), water: d.water + (d.second?.water ?? 0) };
}

export function totals(week: Preparation["week"]) {
  const days = week.map(dayTotals);
  const dry = days.reduce((sum, d) => sum + d.dry, 0);
  const water = days.reduce((sum, d) => sum + d.water, 0);
  return { dry, water, minutes: dry + water, days: days.filter(d => d.water || d.dry).length };
}

export function trainingRows(p: Preparation, day: Preparation["week"][number]): Training[] {
  if (day.start) {
    const { start, dry, water, equipment, custom, second } = day;
    const first = { start, dry, water, equipment, custom };
    return second ? [first, second] : [first];
  }
  const rows: Training[] = [];
  if (day.dry) rows.push({ dry: day.dry, water: 0, start: day.dryStart ?? p.dryStart ?? "06:00", equipment: day.dryEquipment });
  if (day.water) rows.push({ dry: 0, water: day.water, start: day.waterStart ?? p.waterStart ?? "08:00", equipment: day.waterEquipment });
  return rows.sort((a, b) => a.start.localeCompare(b.start));
}

export function equipmentList(value = "") {
  return value.split(",").map(item => item.trim()).filter(Boolean);
}

export function available(p: Preparation, date: string) {
  const regular = dayTotals(p.week[(new Date(date).getUTCDay() + 6) % 7]);
  return p.breaks.reduce((day, b) => date < b.start || date > b.end ? day : ({
    dry: Math.min(day.dry, b.reduced?.dry ?? 0), water: Math.min(day.water, b.reduced?.water ?? 0)
  }), regular);
}

export function preparationError(p: Preparation, { start, end }: Sections["structure"]) {
  if (p.reference && (p.reference < start || p.reference > end)) return "Vérifiez la date de référence.";
  for (const item of [...p.breaks, ...p.meets]) {
    if (!item.name.trim() || item.name.length > 200 || item.start > item.end || item.start < start || item.end > end)
      return "Vérifiez les noms et périodes des interruptions et des compétitions.";
  }
}

// Sessions are planned time only. No repetition counts or training sources are inferred.
export function trainingSlots(p: Preparation, season: Sections["structure"]): Sections["slots"] {
  const slots: Sections["slots"] = [];
  const minutes = (value: string) => Number(value.slice(0,2)) * 60 + Number(value.slice(3));
  for (let day = Date.parse(season.start); day <= Date.parse(season.end); day += 86400000) {
    const date = new Date(day).toISOString().slice(0, 10);
    const pattern = p.week[(new Date(day).getUTCDay() + 6) % 7];
    const remaining = available(p, date);
    let previousEnd = 0;
    let position: "P1" | "P2" = "P1";
    for (const row of trainingRows(p, pattern).sort((a, b) => a.start.localeCompare(b.start))) {
      // Reduced schedules cap each activity over the whole day, earliest session first.
      const dry = Math.min(row.dry, remaining.dry);
      const water = Math.min(row.water, remaining.water);
      const duration = dry + water;
      if (!duration) continue;
      remaining.dry -= dry;
      remaining.water -= water;
      const start = minutes(row.start);
      if (start < previousEnd || start + duration > 1440)
        throw new Error("Créneau en conflit le " + date + ". Ajustez les heures de début.");
      previousEnd = start + duration;
      const equipment = equipmentList(row.equipment);
      if (equipment.length > 12) throw new Error("Limitez le matériel à 12 éléments par entraînement le " + date + ".");
      const content = dry && water ? "À sec (" + dry + " min) · Piscine (" + water + " min)" : dry ? "À sec" : "Piscine";
      const id = (row.dry ? "dry-" : "pool-") + date;
      slots.push({ id: slots.at(-1)?.id === id ? id + "-2" : id, time: row.start, duration, content,
        date, position, volume: null, ...(equipment.length ? { equipment } : {}) });
      position = "P2";
    }
    if (slots.length > 2000) throw new Error("Créneau en excès, réduisez la période.");
  }
  return slots;
}

// A date with any linked or personalized session belongs to the weekly editor.
// Replace only whole days that still match the previous generated pattern.
export function schedulePreview(data: Pick<Sections,"structure"|"slots">, next: Preparation, from: string) {
  const { structure, slots } = data;
  const old = structure.preparation ? trainingSlots(structure.preparation, structure) : [];
  const proposed = trainingSlots(next, structure);
  const byDay = (rows: Sections["slots"]) => Map.groupBy(rows, s => s.date);
  const before = byDay(old);
  const after = byDay(proposed);
  const actual = byDay(slots);
  const result: Sections["slots"] = [];
  const changed: string[] = [];
  const preserved: string[] = [];
  // Compare fields, independently of JSONB key ordering.
  const signature = (rows: Sections["slots"]) => JSON.stringify(rows.map(s => Object.entries(s)
    .filter(([,v]) => v !== undefined).sort(([a],[b]) => a.localeCompare(b))));
  for (const date of [...new Set([...before.keys(),...after.keys(),...actual.keys()])].sort()) {
    const current = actual.get(date) ?? [];
    const previous = signature(before.get(date) ?? []);
    const replacement = after.get(date) ?? [];
    if (date < from || previous === signature(replacement)) result.push(...current);
    else if (previous !== signature(current)) {
      preserved.push(date);
      result.push(...current);
    } else {
      changed.push(date);
      result.push(...replacement);
    }
  }
  return { slots: result, changed, preserved };
}

export function checkSelection(c: Configuration) {
  const ids = new Set(c.participants.map(a => a.athleteId));
  for (const meet of c.structure.preparation?.meets ?? []) {
    const members = meet.entries.map(e => e.athleteId);
    if (new Set(members).size !== members.length || members.some(id => !ids.has(id)))
      throw new Error("Sélection de compétition invalide.");
  }
}
