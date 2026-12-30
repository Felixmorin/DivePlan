import type { Goals, Sections } from "./contracts";

export type Target = NonNullable<Sections["dives"]>[number];
export type Dive = Target["dive"];
export type Axis = NonNullable<Sections["structure"]["axes"]>[number];
export const stages = ["Non évalué","Apprentissage","Acquisition","Consolidation","Prêt en compétition"];
export const compact = ["—","App.","Acq.","Cons.","Prêt"];
export const orientations = {
  physical:["Développer","Maintenir"],
  technical:["Acquérir","Consolider","Raffiner"]
} as const;

export function heightLabel(d:Dive) {
  return d.height === "ONE_METER" ? "1 m" : d.height === "THREE_METER" ? "3 m" : d.platform+" m";
}

export function progress(g:Goals[number], value?:number|null) {
  if (g.measureMode === "quality" || g.measureMode === "maintain" || value == null ||
    g.baseline == null || g.target === g.baseline) return null;
  const pct = 100 * (value-g.baseline)/(g.target-g.baseline);
  return Number.isFinite(pct) ? Math.round(pct) : null;
}

type Block = Pick<Sections["structure"]["blocks"][number],"id"|"start"|"end">;
export function compareStages(plan:Target, blocks:Block[], actual:number|undefined, today:string) {
  const dates = new Map(blocks.map(b => [b.id,b]));
  const checkpoints = plan.milestones.flatMap(m => {
    const block = dates.get(m.blockId);
    return block ? [{ date:block.end, start:block.start, stage:m.stage }] : [];
  });
  if (plan.deadline) checkpoints.push({ date:plan.deadline,start:plan.deadline,stage:plan.target });
  for (const m of plan.meets) checkpoints.push({ date:m.deadline,start:m.deadline,stage:m.stage });
  checkpoints.sort((a,b) => a.date.localeCompare(b.date) || a.stage-b.stage);
  const due = checkpoints.filter(c => c.date <= today).at(-1);
  const next = checkpoints.find(c => c.date > today);
  const active = checkpoints.find(c => c.start <= today && c.date > today);
  const gap = !checkpoints.length ? "Non planifié" : !actual ? "Non évalué" :
    due && actual < due.stage ? "En retard" :
    active && actual < active.stage ? "À surveiller" :
    !due ? "Non planifié" : actual > due.stage ? "En avance" : "Conforme";
  return { due,next,gap };
}

export function blockPriorities(data:Sections, id:string, personal:Goals = [], week?:string) {
  const objectives = [...data.commonGoals,...personal];
  const b = data.structure.blocks.find(b => b.id === id);
  const goals = new Set(objectives.filter(g => g.blockId === id || b?.goalIds?.includes(g.id)).map(g => g.id));
  const priorities = [...b?.priorities ?? []];
  if (week) for (const skill of b?.capabilities ?? []) {
    const rank = skill.levels.find(l => l.week === week)?.value;
    const name = skill.label || data.structure.axes?.find(a => a.id === skill.axisId)?.name;
    if (rank && name) priorities.push(name+" · priorité "+rank);
  }
  for (const a of data.structure.axes ?? []) {
    const cell = a.cells.find(c => c.id === id);
    if (cell) {
      priorities.push(a.name+" · "+cell.focus);
      a.goalIds.forEach(g => goals.add(g));
    }
  }
  for (const d of data.dives ?? []) {
    const step = d.milestones.find(m => m.blockId === id);
    if (step) priorities.push([d.dive.code+" · "+heightLabel(d.dive),stages[step.stage],step.criterion].filter(Boolean).join(" · "));
  }
  return [...new Set([...priorities,...objectives.filter(g => goals.has(g.id)).map(g => g.title)])];
}
