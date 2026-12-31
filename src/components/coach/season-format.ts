import type { PlanOption } from "@/lib/annual-plan/navigation";
import type { Season, Summary, Period, Meet, Week } from "@/lib/annual-plan/season";

type Props = { plan: PlanOption; season: Season };
export const number = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 3 });
const civil = new Intl.DateTimeFormat("fr-CA",{ timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export function date(day: string, year = true) {
  const text = civil.format(new Date(day)).replace(/^1 /,"1er ");
  return year ? text : text.replace(/ \d{4}$/,"");
}
export function range({ start, end }: Period, years = true) {
  return start === end ? date(start, years) : date(start, years) + " → " + date(end, years);
}
export const metrics = { days: "Jours d’entraînement", pool: "Séances eau", dryland: "Séances S&C", competitions: "Compétitions" };
export const labels = { PLANNED: "Prévu", IN_PROGRESS: "En cours", ACHIEVED: "Atteint", CANCELLED: "Annulé" };
export const disciplines = { TECHNICAL: "Technique", PHYSICAL: "Physique", TACTICAL: "Tactique", MENTAL: "Mental" };
export const sectionNames = { structure: "Dates et blocs", slots: "Créneaux", volumes: "Volumes", strength: "S&C",
  competitions: "Compétitions", commonGoals: "Objectifs communs" };
export const peak = (name: string) => /^pic (?:de (?:forme|performance)|planifié)(?:$|\s|[.:–-])/i.test(name);
export const full = (period: Period & { name: string }) => period.name + " · " + range(period);
export const values = (s: Season["initial"]) => [
  s.days, s.unknown && !s.pool ? "—" : s.pool, s.unknown && !s.dryland ? "—" : s.dryland, s.competitions
];

export function download({ plan, season }: Props) {
  const row = (name: string, p: Summary) => [name, p.start, p.end, p.weeks.length, ...values(p), p.dives];
  const rows = [
    [plan.label, plan.name, "Version " + season.revision, season.checkedAt],
    ["Période", "Début", "Fin", "Semaines", ...Object.values(metrics), "Plongeons prévus"],
    row("Saison", season.planned),
    ...season.blocks.flatMap(b => [row(b.name, b), ...b.phases.map(p => row(b.name + " / " + p.name, p))]),
    [], ["Compétition", "Date", "Lieu"], ...season.meets.map(e => [e.title, e.date, e.location]),
    [], ["Objectif", "Base", "Cible", "Unité", "Échéance", "Statut", "Type", "Bloc", "Compétition"],
    ...season.goals.map(g => [g.title, g.baseline, g.target, g.unit, g.due, labels[g.status], g.kind ? goalKinds[g.kind] : null,
      season.blocks.find(b => b.id === g.blockId)?.name ?? null, season.meets.find(e => e.id === g.competitionId)?.title ?? null])
  ];
  saveCSV(rows,"DivePlan-" + season.planned.start + "-v" + season.revision + ".csv");
}

export function saveCSV(rows:(string|number|null)[][],filename:string) {
  function cell(value: string | number | null) {
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(value) ? "'" + value : String(value ?? "");
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const csv = rows.map(r => r.map(cell).join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const goalKinds = { OUTCOME: "Résultat", PERFORMANCE: "Performance", PROCESS: "Processus" };
export const weekSpan = (p: Summary) => "S" + p.weeks[0] + (p.weeks.length > 1 ? "–" + p.weeks.at(-1) : "");
export function weekOf(weeks: Week[], day: string) {
  let left = 0, right = weeks.length - 1;
  while (left < right) {
    const mid = (left + right) >> 1;
    if (weeks[mid].end < day) left = mid + 1;
    else right = mid;
  }
  return left;
}

export function meetDescription(e: Meet) {
  return [e.title, range({ start: e.date, end: e.end || e.date }), e.location || "Lieu à préciser",
    "Priorité " + (e.priority ?? "non renseignée"), e.type === "CAMP" ? "Camp" : "Compétition"].join(" · ");
}
export function phaseTone(name: string) {
  const key = name.toLocaleLowerCase("fr-CA").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  if (/^(acc|prep.*general)/.test(key)) return "build";
  if (/^(?:transf|convert).*(?:2|ii)\b/.test(key)) return "intense";
  if (/^(?:transf|specifi)/.test(key)) return "specific";
  if (/^(?:real|pic|affut)/.test(key)) return "peak";
  if (/^(?:transi|recup)/.test(key)) return "recover";
  return "unset";
}
