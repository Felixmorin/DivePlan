import { preparation, portrait } from "./preparation";
import { z } from "zod";
import { parseMontrealDateTimeInput, toMontrealDateTimeInputValue } from "../timezone";

const id = z.string().trim().min(1).max(128).regex(/^[\w.-]+$/);
const label = z.string().trim().min(1).max(200).regex(/^[^\0]+$/);
const day = z.iso.date().refine(value => value >= "0100-01-01");
const count = z.int().nonnegative();
const period = { id, name: label, start: day, end: day };
const trainingPeriod = {
  ...period, objective: z.string().max(200).optional(), priorities: z.array(label).max(200).optional()
};
const stage = z.int().min(1).max(4);
const diveIdentity = z.strictObject({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9.-]{1,12}$/),
  height: z.enum(["ONE_METER","THREE_METER","PLATFORM"]),
  platform: z.union([z.literal(5),z.literal(7.5),z.literal(10)]).nullable()
}).refine(d => (d.height === "PLATFORM") === (d.platform !== null), "Hauteur invalide.");
export const observation = z.discriminatedUnion("kind", [
  z.strictObject({ kind:z.literal("goal"), goalId:id, unit:label, value:z.number() }),
  z.strictObject({ kind:z.literal("dive"), dive:diveIdentity, stage, note:z.string().max(2000) })
]);
const dives = z.array(z.strictObject({
  dive:diveIdentity, target:stage, priority:z.enum(["A","B","C"]), criterion:z.string().max(500),
  notes:z.string().max(3000), deadline:day.optional(),
  milestones:z.array(z.strictObject({ blockId:id, stage, criterion:z.string().max(500) })).max(500),
  meets:z.array(z.strictObject({ eventId:id, listId:id.optional(), deadline:day, stage })).max(100)
})).max(500);
const axes = z.array(z.strictObject({
  id, name:label, kind:z.enum(["physical","technical"]), goalIds:z.array(id).max(250),
  cells:z.array(z.strictObject({ id, focus:z.enum(["Développer","Maintenir","Acquérir","Consolider","Raffiner"]) })).max(500)
})).max(150);
const capability = z.strictObject({
  id, axisId:id.optional(), label:label.optional(), area:z.enum(["technical","physical","mental","tactical"]),
  hidden:z.boolean().optional(),
  levels:z.array(z.strictObject({ week:day, value:z.int().min(0).max(3) })).max(1001)
}).refine(row => row.axisId || row.label, "Libellé requis.");
const blockFields = {
  objective:trainingPeriod.objective, indicator:z.string().max(200).optional(), priorities:trainingPeriod.priorities,
  capabilities:z.array(capability).max(200).optional(), goalIds:z.array(id).max(250).optional()
};
const block = z.strictObject({
  ...trainingPeriod, ...blockFields, type: label.optional(), phases: z.array(z.strictObject(trainingPeriod)).max(200)
});
const structure = z.strictObject({
  name: label, start: day, end: day, weekStartsOn: z.union([z.literal(0), z.literal(1)]),
  periods: z.array(z.strictObject(trainingPeriod)).max(500).optional(),
  axes: axes.optional(), draft: z.boolean().optional(), preparation: preparation.optional(), blocks: z.array(block).max(500)
});
const goal = z.strictObject({
  measureMode:z.enum(["quantity","maintain","quality"]).optional(),
  id, title: label, description: z.string().max(2000).optional(), indicator: z.string().max(200).optional(),
  measurementSource: label.optional(), frequency: label.optional(),
  priority: z.enum(["A", "B", "C"]).optional(), domain: label.optional(), category: z.enum(["TECHNICAL", "PHYSICAL", "TACTICAL", "MENTAL"]),
  baseline: z.number().nullable(), target: z.number(), unit: label, due: day,
  status: z.enum(["PLANNED", "IN_PROGRESS", "ACHIEVED", "CANCELLED"]),
  evidence: z.string().trim().min(1).max(2000).regex(/^[^\0]+$/).optional(),
  kind: z.enum(["OUTCOME", "PERFORMANCE", "PROCESS"]).optional(), competitionId: id.optional(),
  blockId: id.optional(), week: day.optional(), evaluationId: id.optional()
}).refine(g => g.status !== "ACHIEVED" || g.evidence || g.evaluationId, "Preuve requise.");
const goals = z.array(goal).max(250);
export const sessionTypes = ["Technique", "Acquisition", "Consolidation", "Perfectionnement", "Simulation",
  "Précompétition", "Récupération", "Activation", "Préparation physique", "Mixte"] as const;
export const intensities = ["Faible", "Modérée", "Élevée"] as const;
const slot = z.strictObject({
  intensity: z.enum(intensities).optional(), sessionType: z.enum(sessionTypes).optional(),
  dryland: count.max(1440).optional(),
  objectives: z.array(z.strictObject({ title: label, priority: z.enum(["A","B","C"]) })).max(250).optional(),
  id, date: day, position: z.enum(["P1", "P2"]), time: z.iso.time({ precision: -1 }),
  duration: z.int().positive().max(1440), equipment: z.array(label).max(12).optional(), content: label, volume: count.nullable(),
  sessionId: id.optional(), planningEventId: id.optional()
}).refine(s => (s.dryland ?? 0) <= s.duration, "Durée à sec invalide.").refine(s => !(s.sessionId && s.planningEventId), "Une seule source par créneau.")
  .refine(s => {
    const local = s.date + "T" + s.time;
    return toMontrealDateTimeInputValue(parseMontrealDateTimeInput(local)) === local;
  }, "Heure locale inexistante.");

export const sections = z.strictObject({
  structure,
  competitions: z.array(id).max(500),
  volumes: z.array(z.strictObject({ week: day, volume: count.nullable(),
    objective: label.optional(), sessions: count.optional(), notes: z.string().max(2000).optional()
  })).max(1000),
  strength: z.array(z.strictObject({ week: day, focus: label })).max(1000),
  slots: z.array(slot).max(2000),
  dives: dives.optional(), commonGoals: goals, portrait: portrait.optional()
});
export function diveKey(d: z.infer<typeof diveIdentity>) {
  return [d.code,d.height,d.platform].join("/");
}
export type Sections = z.infer<typeof sections>;
export type Goals = z.infer<typeof goals>;
export type Section = Exclude<keyof Sections, "portrait" | "dives">;
export const keys = Object.keys(sections.shape).filter(k => k !== "portrait" && k !== "dives") as Section[];

function change<T extends z.ZodType>(schema: T) {
  return z.discriminatedUnion("mode", [
    z.strictObject({ mode: z.literal("INHERITED") }),
    z.strictObject({ mode: z.literal("CUSTOM"), value: schema })
  ]).optional();
}
const changes = z.strictObject({
  dives: z.strictObject({ mode:z.literal("CUSTOM"), value:dives }).optional(), structure: change(structure), competitions: change(sections.shape.competitions),
  volumes: change(sections.shape.volumes), strength: change(sections.shape.strength),
  slots: change(sections.shape.slots)
});

const uuid = z.uuid().toLowerCase();
const version = z.int().positive().max(2147483646);
export const context = z.strictObject({ planId: uuid, groupId: id });
export const readInput = context.extend({ revision: version.optional() });
const base = { ...context.shape, requestId: uuid };
export const seasonUpdate = context.extend({
  applyScheduleFrom: day.optional(),
  blockPlan:z.strictObject({ id, copy:z.boolean().optional(), ...blockFields }).optional(),
  dives: dives.optional(), requestId: uuid, expected: version, expectedPublication: version.nullable().optional(), structure: structure.optional(), goals: goals.optional(), competitions: sections.shape.competitions.optional(),
  volumes: sections.shape.volumes.optional(), strength: sections.shape.strength.optional()
}).refine(c => c.blockPlan || c.dives || c.structure || c.goals || c.competitions || c.volumes || c.strength, "Modification vide.");
export type SeasonUpdate = z.infer<typeof seasonUpdate>;
export const publication = z.strictObject({
  ...base, action: z.literal("publish"), expected: version.or(z.literal(0)), sections,
  add: z.array(z.strictObject({ athleteId: id, planId: uuid, effectiveFrom: day })).max(250)
});
export const command = z.discriminatedUnion("action", [
  publication.extend({ confirmation: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ ...base, action: z.literal("create"), athleteId: id, sections, goals }),
  z.strictObject({ ...base, action: z.literal("copy"), athleteId: id, source: readInput.extend({ revision: version }) }),
  z.strictObject({ ...base, action: z.literal("edit"), expected: version, changes, goals: goals.optional() })
    .refine(c => c.goals !== undefined || Object.values(c.changes).some(Boolean), "Modification vide."),
  z.strictObject({ ...base, action: z.literal("detach"), expected: version })
]);
export type Command = z.infer<typeof command>;
export type Publication = z.infer<typeof publication>;

const localSections = sections.partial();
export function resolve(local: Partial<Sections>, model?: Sections) {
  // The template was parsed once on input. Only validate the sparse delta
  // for each participant of a collective publication.
  if (model?.dives) throw new Error("Plongeons individuels uniquement.");
  const data = model ? { ...model, ...localSections.parse(local) } : sections.parse(local);
  const modes = Object.fromEntries(keys.map(key => [key, key in local ? "CUSTOM" : "INHERITED"]));
  return { data, modes };
}

export function applyChanges(local: Partial<Sections>, patch: z.infer<typeof changes>, linked: boolean) {
  const result = { ...local };
  for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
    const op = patch[key];
    if (!op) continue;
    if (op.mode === "INHERITED") {
      if (!linked) throw new Error("Aucun modèle lié.");
      delete result[key];
    } else {
      Object.assign(result, { [key]: op.value });
    }
  }
  return result;
}

// Calendar arithmetic on civil dates, independent of DST and process timezone.
function plus(date: string, days: number) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function seasonWeeks({ start, end, weekStartsOn }: Pick<Sections["structure"], "start" | "end" | "weekStartsOn">) {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (days < 0 || days > 6998) throw new Error("Bornes de saison invalides.");
  const weeks = [];
  let cursor = start;
  while (cursor <= end) {
    const remaining = 6 - (new Date(cursor).getUTCDay() + 7 - weekStartsOn) % 7;
    const last = (Date.parse(end) - Date.parse(cursor)) / 86400000 <= remaining ? end : plus(cursor, remaining);
    weeks.push({ number: weeks.length + 1, start: cursor, end: last });
    if (last === end) break;
    cursor = plus(last, 1);
  }
  return weeks;
}

// A detached plan and a copy must not materialize a hidden part of the model.
// Competition dates come from PlanningEvent and are filtered by sources().
export function effectiveSections(data: Sections, from: string): Sections {
  return {
    ...data,
    slots: data.slots.filter(s => s.date >= from),
    volumes: data.volumes.filter(v => v.week >= from),
    strength: data.strength.filter(v => v.week >= from),
    commonGoals: data.commonGoals.filter(g => g.due >= from)
  };
}

export function unique(values: (string | undefined)[]) {
  const defined = values.filter(v => v !== undefined);
  if (new Set(defined).size !== defined.length) throw new Error("Doublon dans le plan.");
}

type Range = { start: string; end: string };
function checkPeriods(parent: Range, items: Range[]) {
  let previous = "";
  for (const item of [...items].sort((a, b) => a.start.localeCompare(b.start))) {
    if (item.start < parent.start || item.end > parent.end || item.start > item.end || item.start <= previous)
      throw new Error("Période hors limites ou chevauchement.");
    previous = item.end;
  }
}

export function validate(data: Sections, personal: Goals, effectiveFrom: string) {
  const { structure: season, commonGoals, slots, volumes, strength } = data;
  const weeks = new Map(seasonWeeks(season).map(w => [w.start, w]));
  if (effectiveFrom < season.start || effectiveFrom > season.end) throw new Error("Rattachement hors saison.");
  checkPeriods(season, season.blocks);
  const periods = season.periods ?? [];
  checkPeriods(season,periods);
  unique([...periods.map(p => p.id),...season.blocks.flatMap(b => [b.id,...b.phases.map(p => p.id)])]);
  for (const block of season.blocks) {
    for (const p of periods) {
      if (block.start <= p.end && block.end >= p.start && (block.start < p.start || block.end > p.end))
        throw new Error("Le bloc « "+block.name+" » traverse la limite de la période « "+p.name+" ».");
    }
  }
  for (const b of season.blocks) {
    checkPeriods(b, b.phases);
    unique(b.goalIds ?? []);
    if (b.goalIds?.some(id => !commonGoals.some(g => g.id === id))) throw new Error("Objectif annuel inconnu.");
    unique(b.capabilities?.map(c => c.id) ?? []);
    unique(b.capabilities?.map(c => c.axisId) ?? []);
    for (const c of b.capabilities ?? []) {
      if (c.axisId && !season.axes?.some(a => a.id === c.axisId)) throw new Error("Axe de développement inconnu.");
      unique(c.levels.map(l => l.week));
      if (c.levels.some(l => !weeks.has(l.week))) throw new Error("Semaine inconnue.");
    }
  }
  unique(data.competitions);
  unique(volumes.map(v => v.week));
  unique(strength.map(v => v.week));
  if ([...volumes, ...strength].some(item => !weeks.has(item.week))) throw new Error("Semaine inconnue.");
  if (commonGoals.some(g => g.evaluationId)) throw new Error("Évaluation réservée à un athlète.");
  if (personal.some(g => g.due < effectiveFrom)) throw new Error("Objectif antérieur au rattachement.");
  const all = [...personal, ...commonGoals];
  unique(all.map(g => g.id));
  for (const g of all) {
    const b = season.blocks.find(b => b.id === g.blockId);
    const w = weeks.get(g.week ?? "");
    if (g.due < season.start || g.due > season.end || (g.blockId && !b) || (g.week && !w)
      || (b && w && (w.end < b.start || w.start > b.end))) throw new Error("Objectif hors contexte.");
  }
  const blocks = new Map(season.blocks.map(b => [b.id,b]));
  unique(data.dives?.map(d => diveKey(d.dive)) ?? []);
  for (const d of data.dives ?? []) {
    unique(d.milestones.map(m => m.blockId));
    unique(d.meets.map(m => m.eventId));
    if (d.milestones.some(m => !blocks.has(m.blockId))) throw new Error("Bloc inconnu.");
    if (d.milestones.some(m => blocks.get(m.blockId)!.end < effectiveFrom)) throw new Error("Bloc associé à un plongeon.");
    if ([d.deadline,...d.meets.map(m => m.deadline)].some(date => date && (date < effectiveFrom || date > season.end)))
      throw new Error("Date de validation hors saison.");
  }
  unique(season.axes?.map(a => a.id) ?? []);
  for (const axis of season.axes ?? []) {
    unique(axis.cells.map(c => c.id));
    if (axis.cells.some(c => !blocks.has(c.id) || (axis.kind === "physical") !== ["Développer","Maintenir"].includes(c.focus)))
      throw new Error("Bloc ou orientation incompatible.");
    unique(axis.goalIds);
    if (axis.goalIds.some(id => !all.some(g => g.id === id))) throw new Error("Objectif associé à un axe.");
  }
  unique(slots.map(s => s.id));
  unique(slots.map(s => s.date + s.position));
  unique(slots.map(s => s.sessionId));
  unique(slots.map(s => s.planningEventId));
  if (slots.some(s => s.date < season.start || s.date > season.end)) throw new Error("Créneau hors saison.");
}

export const overrides = z.enum(["structure", "competitions", "volumes", "strength", "slots"]);
export type Override = z.infer<typeof overrides>;
export const configuration = z.strictObject({
  ...base,
  group: z.boolean(),
  source: z.enum(["blank", "previous", "athlete", "template", "link"]),
  origin: z.strictObject({ planId: uuid, revision: version }).nullable(),
  structure,
  objectives: goals.optional(), importSchedule: z.boolean().optional(),
  participants: z.array(z.strictObject({
    athleteId: id, planId: uuid, effectiveFrom: day,
    portrait: portrait.optional(), objectives: goals.optional(), custom: z.array(overrides).max(5)
  })).max(250)
});
export type Configuration = z.infer<typeof configuration>;

// Rebase planned work on civil dates. Weekly targets follow the ordinal week,
// including partial weeks. A shorter season must never silently drop work.
export function duplicateSchedule(data: Sections, target: Sections["structure"]): Sections {
  const original = data.structure;
  const offset = (Date.parse(target.start) - Date.parse(original.start)) / 86400000;
  const weeks = seasonWeeks(target);
  const byStart = new Map(seasonWeeks(original).map(w => [w.start, weeks[w.number - 1]?.start]));
  function week(date: string) {
    const value = byStart.get(date);
    if (!value) throw new Error("Saison trop courte pour les semaines copiées.");
    return value;
  }
  return {
    structure: { ...target, blocks:target.blocks.map(b => ({
      ...b, goalIds:undefined, capabilities:b.capabilities?.map(c => ({
        ...c, levels:c.levels.map(l => ({ ...l, week:week(l.week) }))
      }))
    })) }, commonGoals: [], competitions: [],
    volumes: data.volumes.map(v => ({ ...v, week: week(v.week) })),
    strength: data.strength.map(s => ({ ...s, week: week(s.week) })),
    slots: data.slots.map(({ id, date, time, position, duration, equipment, content, volume }) =>
      ({ id, date: plus(date, offset), time, position, duration, equipment, content, volume }))
  };
}

export function moveBlocks(blocks: Sections["structure"]["blocks"], start: string, next: string) {
  const days = (Date.parse(next) - Date.parse(start)) / 86400000;
  function shift<T extends { start: string; end: string }>(p: T) {
    return { ...p, start: plus(p.start, days), end: plus(p.end, days) };
  }
  return blocks.map(b => ({ ...shift(b), phases: b.phases.map(shift) }));
}
