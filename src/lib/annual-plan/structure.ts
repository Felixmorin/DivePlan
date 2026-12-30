import { days, iso, structureError, type Block, type Structure } from "@/app/coach/planification/configuration/periods";
import { inside, overlap, type Period, type Season, type Week } from "./season";

export type Edge = "start" | "end" | "move";

export function resize(structure: Structure, block: Block, dates: Period) {
  const blocks = structure.blocks.map(item => {
    if (item.id === block.id) return { ...item, ...dates };
    if (dates.start !== block.start && item.end < structure.end && iso(item.end,1) === block.start)
      return { ...item, end:iso(dates.start,-1) };
    if (dates.end !== block.end && item.start > structure.start && iso(item.start,-1) === block.end)
      return { ...item, start:iso(dates.end,1) };
    return item;
  });
  return { ...structure, blocks };
}

export function shift(structure: Structure, block: Block, edge: Edge, steps: number, weeks: Week[]) {
  if (!steps) return structure;
  const first = weeks.findIndex(w => inside(block.start,w));
  const last = weeks.findIndex(w => inside(block.end,w));
  const left = weeks[first + steps];
  const right = weeks[last + steps];
  if (edge === "move") {
    if (!left || !right || first < 0) throw new Error("Déplacement hors de la saison.");
    const offset = days(block.start,left.start) - 1;
    const phases = block.phases.map(p => ({ ...p, start:iso(p.start,offset), end:iso(p.end,offset) }));
    const capabilities = block.capabilities?.map(c => ({
      ...c, levels:c.levels.map(l => {
        const target = weeks[weeks.findIndex(w => w.start === l.week)+steps];
        if (!target) throw new Error("Priorité hors de la saison.");
        return { ...l, week:target.start };
      })
    }));
    const moved = { ...block, start:left.start, end:right.end, phases, ...(capabilities && { capabilities }) };
    return { ...structure, blocks:structure.blocks.map(b => b.id === block.id ? moved : b) };
  }
  if (edge === "start" ? !left || first < 0 : !right) throw new Error("Limite de la saison.");
  return resize(structure,block,edge === "start"
    ? { start:left.start, end:block.end }
    : { start:block.start, end:right.end });
}

export function split(structure: Structure, block: Block, start: string, id: string) {
  if (start <= block.start || start > block.end) throw new Error("Choisissez une frontière entre deux semaines du bloc.");
  if (block.phases.some(p => p.start < start && p.end >= start))
    throw new Error("Une sous-phase traverse cette date. Ajustez-la avant de scinder le bloc.");
  const partition = (before:boolean) => block.capabilities ? {
    capabilities:block.capabilities.map(c => ({...c,levels:c.levels.filter(l => (l.week < start) === before)}))
  } : {};
  const left = { ...block, ...partition(true), end:iso(start,-1), phases:block.phases.filter(p => p.end < start) };
  const right = { ...block, ...partition(false), id, start, name:(block.name.slice(0,192) + " (suite)"), phases:block.phases.filter(p => p.start >= start) };
  return { ...structure, blocks:structure.blocks.flatMap(b => b.id === block.id ? [left,right] : [b]) };
}

export function checkStructure(season: Season, next: Structure, weeks: Week[]) {
  const error = structureError(next);
  const affected = new Set<number>();
  const planned = new Set(season.plannedWeeks);
  const previous = new Map(season.structure.blocks.map(b => [b.id,b]));
  const updated = new Map(next.blocks.map(b => [b.id,b]));
  // Les activités restent aux dates prévues. Comparer les jours couverts,
  // y compris lorsqu’une frontière partage une semaine déjà planifiée.
  for (const id of new Set([...previous.keys(), ...updated.keys()])) {
    const old = previous.get(id);
    const block = updated.get(id);
    if (old && block && block.start === old.start && block.end === old.end) continue;
    if (block && (block.start > block.end || block.end < season.planned.start))
      throw new Error("Le bloc doit couvrir au moins un jour de la période visible.");
    if (block?.phases.some(p => p.start < block.start || p.end > block.end))
      throw new Error("Une sous-phase dépasserait les dates du bloc.");
    for (const w of weeks) {
      if (!planned.has(w.start)) continue;
      const before = old && overlap(w,old) ? old : undefined;
      const after = block && overlap(w,block) ? block : undefined;
      if (!before && !after) continue;
      if (!before || !after || (before.start !== after.start && (before.start > w.start || after.start > w.start))
        || (before.end !== after.end && (before.end < w.end || after.end < w.end))) {
        affected.add(w.number);
      }
    }
  }
  if (error) throw new Error(error);
  for (const goal of season.goals) {
    if (!goal.blockId) continue;
    const block = next.blocks.find(b => b.id === goal.blockId);
    const week = weeks.find(w => w.start === goal.week);
    if (!block || (week && !overlap(week,block))) throw new Error("Vérifiez l’objectif lié au bloc · " + goal.title);
  }
  return [...affected].sort((a,b) => a-b);
}
