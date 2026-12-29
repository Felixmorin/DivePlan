import { z } from "zod";
import type { Configuration, Sections } from "./contracts";

const date = z.iso.date();
const text = z.string().max(1000).regex(/^[^\0]*$/);
const minutes = z.int().min(0).max(360);
const durations = z.strictObject({ dry: minutes, water: minutes });
const time = z.iso.time({ precision: -1 });
const material = z.string().max(200).regex(/^[^\0]*$/);
const day = durations.extend({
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
  week: z.array(day).length(7),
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

// The wizard stores a single Monday–Sunday pattern. Prefer the most frequent
// pattern, then the latest occurrence when multiple patterns are tied.
export function typicalWeek(schedule: CalendarTraining[]) {
  const weeks = new Map<string, Preparation["week"]>();
  for (const entry of schedule) {
    if (!entry.duration || entry.duration < 1) continue;
    const date = new Date(entry.date);
    const index = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - index);
    const monday = date.toISOString().slice(0, 10);
    const week = weeks.get(monday) ?? emptyWeek();
    const dry = /\bsec\b|muscu|trampo|dryland|à sec|au sol|préparation physique/i.test(entry.title);
    const start = dry ? "dryStart" : "waterStart";
    const current = week[index][start];
    if (!current || entry.time < current) week[index][start] = entry.time;
    week[index][dry ? "dry" : "water"] += entry.duration;
    weeks.set(monday, week);
  }
  const patterns = new Map<string, number>();
  let best;
  let count = 0;
  for (const [monday, week] of weeks) {
    const key = JSON.stringify(week);
    const occurrences = (patterns.get(key) ?? 0) + 1;
    patterns.set(key, occurrences);
    if (occurrences > count || (occurrences === count && (!best || monday > best.monday))) {
      best = { monday, week };
      count = occurrences;
    }
  }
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

export function totals(week: Preparation["week"]) {
  const dry = week.reduce((sum, d) => sum + d.dry, 0);
  const water = week.reduce((sum, d) => sum + d.water, 0);
  return { dry, water, minutes: dry + water, days: week.filter(d => d.water || d.dry).length };
}

export function startTime(p: Preparation, day: Preparation["week"][number], kind: "dry" | "water") {
  return kind === "dry" ? day.dryStart ?? p.dryStart ?? "06:00" : day.waterStart ?? p.waterStart ?? "08:00";
}

export function equipmentList(value = "") {
  return value.split(",").map(item => item.trim()).filter(Boolean);
}

export function available(p: Preparation, date: string) {
  const regular = p.week[(new Date(date).getUTCDay() + 6) % 7];
  return p.breaks.reduce((day, b) => date < b.start || date > b.end ? day : ({
    ...day, dry: Math.min(day.dry, b.reduced?.dry ?? 0), water: Math.min(day.water, b.reduced?.water ?? 0)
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
    const pattern = available(p, date);
    const { dry, water } = pattern;
    const dryTime = startTime(p, pattern, "dry");
    const waterTime = startTime(p, pattern, "water");
    if (minutes(dryTime) + dry > 1440 || minutes(waterTime) + water > 1440 ||
        (dry && water && minutes(dryTime) + dry > minutes(waterTime) && minutes(waterTime) + water > minutes(dryTime)))
      throw new Error("Créneau en conflit le " + date + ". Ajustez les heures de début.");
    const sessions = [
      { id: "dry-" + date, time: dryTime, duration: dry, content: "À sec", material: pattern.dryEquipment },
      { id: "pool-" + date, time: waterTime, duration: water, content: "Piscine", material: pattern.waterEquipment }
    ].filter(s => s.duration).sort((a, b) => a.time.localeCompare(b.time));
    for (const [index, { material, ...session }] of sessions.entries()) {
      const equipment = equipmentList(material);
      if (equipment.length > 12) throw new Error("Limitez le matériel à 12 éléments par entraînement le " + date + ".");
      slots.push({ ...session, date, position: index ? "P2" : "P1", volume: null,
        ...(equipment.length ? { equipment } : {}) });
    }
    if (slots.length > 2000) throw new Error("Créneau en excès, réduisez la période.");
  }
  return slots;
}

export function checkSelection(c: Configuration) {
  const ids = new Set(c.participants.map(a => a.athleteId));
  for (const meet of c.structure.preparation?.meets ?? []) {
    const members = meet.entries.map(e => e.athleteId);
    if (new Set(members).size !== members.length || members.some(id => !ids.has(id)))
      throw new Error("Sélection de compétition invalide.");
  }
}
