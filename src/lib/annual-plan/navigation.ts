import { seasonWeeks, type Sections } from "./contracts";

export const seasonSections = ["annual","development","load","logistics","reports"];

export const tabs = {
  season: "Saison",
  block: "Bloc",
  week: "Semaine",
  competitions: "Compétitions",
};
export type Tab = keyof typeof tabs;
export type Params = Record<string, string | string[] | undefined>;
export type PlanOption = {
  planId: string;
  groupId: string;
  athleteId: string | null;
  templateId?: string | null;
  label: string;
  name: string;
  start: string;
  end: string;
  weekStartsOn?: 0 | 1;
};
export const route = "/coach/planification";

export function selectPlan(options: PlanOption[], params: Params, today: string) {
  const { group, athlete, season } = params;
  if (group !== undefined && athlete !== undefined) return;
  if (group === undefined && athlete === undefined && season === undefined) {
    return options.find(plan => plan.start <= today && today <= plan.end) ?? options[0];
  }
  const matches = options.filter(plan =>
    (season === undefined || plan.planId === season) &&
    (athlete === undefined || plan.athleteId === athlete) &&
    (group === undefined || (!plan.athleteId && plan.groupId === group))
  );
  return matches.find(plan => plan.start <= today && today <= plan.end) ?? matches[0];
}

export function planHref(plan: PlanOption, tab: Tab, week?: number, block?: string) {
  const query = new URLSearchParams();
  if (plan.athleteId) query.set("athlete", plan.athleteId);
  else query.set("group", plan.groupId);
  query.set("season", plan.planId);
  query.set("tab", tab);
  if (block) query.set("block", block);
  if (week) query.set("week", String(week));
  return route + "?" + query;
}

type Structure = Sections["structure"];
export type ShellStructure = Omit<Structure, "blocks"> & {
  blocks: Omit<Structure["blocks"][number], "phases">[];
};

export function navigation(structure: ShellStructure, from: string, params: Params) {
  const weeks = seasonWeeks(structure).filter(w => w.end >= from);
  const blocks = structure.blocks.filter(b => b.end >= from);
  const tab = typeof params.tab === "string" && Object.hasOwn(tabs, params.tab)
    ? params.tab as Tab : "season";
  const requested = blocks.find(b => b.id === params.block);
  const number = typeof params.week === "string" && /^[1-9]\d*$/.test(params.week) ? Number(params.week) : null;
  const week = weeks.find(w => w.number === number)
    ?? weeks.find(w => requested && w.end >= requested.start && w.start <= requested.end)
    ?? weeks[0];
  // At a midweek boundary either adjacent block can own the same week.
  function blockFor(n: number) {
    const current = weeks[n - weeks[0].number];
    const overlaps = (b: typeof blocks[number]) => b.start <= current.end && b.end >= current.start;
    return requested && overlaps(requested) ? requested : blocks.find(overlaps);
  }
  return { tab, weeks, blocks, week, block: blockFor(week.number), blockFor };
}
export type Navigation = ReturnType<typeof navigation>;

export function planTabHref(plan: PlanOption, tab: Tab, state: Navigation) {
  // Let readAnnualWeek resolve today's week when entering the weekly view.
  if (tab === "week" && state.tab !== "week") return planHref(plan, tab);
  return planHref(plan, tab, state.week.number, state.block?.id);
}
