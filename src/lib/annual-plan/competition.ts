import { z } from "zod";
import { context } from "./contracts";

export const stages = ["Préliminaire", "Demi-finale", "Finale"] as const;
export const states = {
  OK: "Résultat", DNS: "Non partant", DNF: "Abandon", INVALID: "Invalide", CANCELLED: "Annulée"
};
const label = z.string().trim().min(1).max(100).refine(s => !s.includes("\0"));
const note = z.string().trim().max(1000).refine(s => !s.includes("\0"));
const number = z.number().nonnegative().max(100000);
const dive = z.strictObject({
  position: z.int().min(1).max(100),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9.-]{1,16}$/),
  dd: number.positive().nullable(),
  mark: number.max(10).nullable(),
  points: number.nullable(),
  retained: number.nullable().default(null),
  focus: note.optional()
});
const passages = z.array(dive).max(100).transform(rows => rows.sort((a,b) => a.position - b.position))
  .refine(rows => new Set(rows.map(r => r.position)).size === rows.length, "Ordre en double.");
const goal = z.strictObject({
  kind: z.literal("goal"), potential: number.nullable(), total: number.nullable(),
  factor: number.positive().nullable(), reference: label,
  dives: passages
}).refine(g => !g.dives.some(d => d.retained != null))
  .refine(g => g.total !== null || g.potential !== null || g.dives.length > 0);
const result = z.strictObject({
  kind: z.literal("result"), reference: label,
  status: z.enum(["OK","DNS","DNF","INVALID","CANCELLED"]),
  total: number.nullable(), dives: passages,
  replay: z.string().regex(/^[a-f0-9]{64}$/).optional()
}).refine(r => {
  if (r.dives.some(d => d.focus != null)) return false;
  if (r.replay) return r.reference === "Replay" && r.status === "OK" && !r.dives.length && r.total === null;
  if (r.status !== "OK") return r.total === null && (r.status === "DNF" || !r.dives.length);
  return r.total !== null || r.dives.length > 0;
});
const review = z.strictObject({
  kind: z.literal("review"), mental: note, tactics: note,
  goalVersion: z.int().nonnegative(), resultVersion: z.int().positive(),
  dives: z.array(z.strictObject({
    position: z.int().positive(), focus: note, achieved: z.boolean().nullable()
  })).max(100).transform(rows => rows.sort((a,b) => a.position - b.position))
});
export const competitionCommand = context.extend({
  athleteId: label, revision: z.int().positive(), eventId: label,
  discipline: label.transform(s => s.replace(/\s+/g, " ").toLocaleLowerCase("fr")),
  apparatus: z.enum(["Tremplin","Plateforme"]), height: number.positive().max(30),
  stage: z.enum(stages), expected: z.int().nonnegative(), confirmed: z.literal(true),
  change: z.union([goal, result, review])
});
export type CompetitionCommand = z.infer<typeof competitionCommand>;
export type Dive = z.infer<typeof dive> & { focus?: string; achieved?: boolean | null };
export type Round = {
  entryId: string; stage: typeof stages[number]; kind: CompetitionCommand["change"]["kind"];
  version: number; source: string; reference: string; createdAt: string; coachId: string;
  status: keyof typeof states | null; total: number | null; potential: number | null;
  factor: number | null; mental: string | null; tactics: string | null;
  goalVersion: number | null; resultVersion: number | null; dives: Dive[];
};

export function sumPoints(values: (number | null)[]) {
  if (!values.length || values.includes(null)) return null;
  return Number(values.reduce<number>((sum, n) => sum + (n ?? 0), 0).toFixed(9));
}

// No inference from simulation judges. Factor converts the target average mark
// to the retained aggregate, only if supplied by the coach from the meet rules.
// The retained sum must already include all eliminations and weighting from
// the sheet. Keep imported points, including zero, ahead of any reconstruction.
export function awarded(d: Dive) {
  return d.points ?? (d.retained != null && d.dd != null
    ? Number((d.dd * d.retained).toFixed(9)) : null);
}

export function targetPoints(d: Dive, factor: number | null) {
  return d.points ?? (d.dd != null && d.mark != null && factor != null
    ? Number((d.dd * d.mark * factor).toFixed(9)) : null);
}
export function roundTotal(r?: Round) {
  if (!r || (r.kind === "result" && r.status !== "OK")) return null;
  return r.total ?? sumPoints(r.dives.map(d => r.kind === "goal" ? targetPoints(d, r.factor) : awarded(d)));
}
export function reached(actual?: number | null, target?: number | null) {
  return actual == null || target == null ? null : actual >= target;
}

// Only an identical ordered list can be compared passage by passage.
export function sameList(a: Dive[], b: Dive[]) {
  return a.length === b.length && a.every((d,i) => d.position === b[i].position &&
    d.code === b[i].code && d.dd === b[i].dd);
}

export function parseSheet(value: string) {
  const rows = value.trim() ? value.trim().split(/\r?\n/).map(line => {
    const fields = line.split(";").map(s => s.trim().replace(",", "."));
    if (fields.length < 5 || fields.length > 6) throw new Error("Cinq ou six colonnes par ligne.");
    const [position, code, dd, mark, points, retained = ""] = fields;
    const decimal = (v: string) => v === "" ? null : /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
    return { position: decimal(position), code, dd: decimal(dd), mark: decimal(mark), points: decimal(points), retained: decimal(retained) };
  }) : [];
  return passages.parse(rows);
}
export function sheet(rows: Dive[]) {
  return rows.map(d => [d.position,d.code,d.dd,d.mark,d.points].join(";") + (d.retained == null ? "" : ";" + d.retained)).join("\n");
}
