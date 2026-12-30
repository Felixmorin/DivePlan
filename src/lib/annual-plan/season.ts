import type { CompetitionType } from "../competition-types";
import type { Goals, Sections } from "./contracts";

export type Period = { start: string; end: string };
export type Week = Period & { number: number };
export type Meet = { id?: string; end?: string; type?: string; competitionType?: CompetitionType | null; priority?: string; date: string; title: string; location: string | null };
export type Session = { sourceId?: string; date: string; pool: boolean; dryland: boolean; unknown?: boolean; volume?: number | null };
export type Schedule = { sessions: Session[]; meets: Meet[] };
export type Metrics = ReturnType<typeof totals>;
export type Season = {
  development?: import("./development-data").Development;
  history: ReturnType<typeof import("./weekly-volume").summarizeHistory>;
  weekly: import("./weekly-volume").VolumeWeek[];
  affected: number;
  strength: Sections["strength"];
  sessions: Pick<Sections["slots"][number],"date"|"time"|"content"|"duration"|"volume">[];
  volumeTargets: Sections["volumes"];
  locked: boolean;
  archived: boolean;
  publications: { revision: number; publishedAt: string; author: string }[];
  competitionIds: string[];
  volumes: Sections["volumes"];
  structure: Sections["structure"];
  plannedWeeks: string[];
  personalGoals: Goals;
  revision: number;
  checkedAt: string;
  initial: Metrics;
  planned: Summary;
  completed: Metrics;
  missing: number;
  blocks: SeasonBlock[];
  goals: Goals;
  meets: Meet[];
  absences: string[];
  results: { date: string; score: number | null; difficulty: number | null }[];
  inherited: string[];
};

export function inside(date: string, period: Period) {
  return date >= period.start && date <= period.end;
}

export function overlap(a: Period, b: Period) {
  return a.start <= b.end && a.end >= b.start;
}

// Source-free slots are distinct planned occurrences, even on the same day.
function deduplicate<T>(items: T[], key: (item: T) => string | undefined) {
  const seen = new Set<string>();
  return items.filter(item => {
    const id = key(item);
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function totals({ sessions, meets }: Schedule, period: Period) {
  const rows = deduplicate(sessions.filter(s => inside(s.date, period)), s => s.sourceId);
  return {
    unknown: rows.filter(s => s.unknown).length,
    days: new Set(rows.map(s => s.date)).size,
    pool: rows.filter(s => s.pool).length,
    dryland: rows.filter(s => s.dryland).length,
    competitions: deduplicate(meets.filter(e => inside(e.date, period)), e => e.id).length
  };
}

export function plannedVolume(schedule: Schedule, period: Period) {
  const slots = deduplicate(schedule.sessions.filter(s => inside(s.date,period)), s => s.sourceId);
  if (!slots.length || slots.some(s => s.volume == null)) return null;
  return slots.reduce((sum,s) => sum + (s.volume ?? 0),0);
}

export function breakdown(data: Sections, schedule: Schedule, weeks: Week[], from: string) {
  function summarize(period: Period) {
    const start = period.start < from ? from : period.start;
    const range = { start, end: period.end };
    return {
      ...range, ...totals(schedule, range),
      weeks: weeks.filter(w => overlap(w, range)).map(w => w.number),
      meets: deduplicate(schedule.meets.filter(e => inside(e.date, range)), e => e.id),
      dives: plannedVolume(schedule,range)
    };
  }
  function visible<T extends Period>(items: T[]) {
    return items.filter(item => item.end >= from).sort((a, b) => a.start.localeCompare(b.start));
  }
  const blocks = visible(data.structure.blocks).map(block => ({
    ...block, ...summarize(block),
    phases: visible(block.phases).map(p => ({ ...p, ...summarize(p) }))
  }));
  return { annual: summarize(data.structure), blocks };
}
export type Summary = ReturnType<typeof breakdown>["annual"];
export type SeasonBlock = ReturnType<typeof breakdown>["blocks"][number];
