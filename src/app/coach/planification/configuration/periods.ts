import { moveBlocks, validate, type Configuration } from "@/lib/annual-plan/contracts";

export type Structure = Configuration["structure"];
export type Block = Structure["blocks"][number];
export type Phase = Block["phases"][number];
type Period = Pick<Phase, "start" | "end">;

export function days(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
}

export function iso(date: string, offset: number) {
  return new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
}

export function months(start: string, end: string) {
  const cursor = new Date(start.slice(0, 7) + "-01");
  const result = [];
  while (cursor.getTime() <= Date.parse(end)) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return result;
}

export function gaps(parent: Period, items: Period[]) {
  const result: Period[] = [];
  let next = parent.start;
  for (const item of [...items].sort((a, b) => a.start.localeCompare(b.start))) {
    if (item.end < next || item.end < item.start || item.start > parent.end) continue;
    if (next < item.start) result.push({ start: next, end: iso(item.start, -1) });
    if (item.end >= parent.end) return result;
    next = iso(item.end, 1);
  }
  if (next <= parent.end) result.push({ start: next, end: parent.end });
  return result;
}

export function copyBlocks(source: Structure, start: string) {
  return moveBlocks(source.blocks, source.start, start).map(block => ({
    ...block, id: crypto.randomUUID(),
    phases: block.phases.map(phase => ({ ...phase, id: crypto.randomUUID() }))
  }));
}

export function structureError(structure: Structure) {
  if (structure.blocks.some(b => !b.name.trim() || b.phases.some(p => !p.name.trim()))) return "Nommez chaque bloc et chaque phase.";
  try {
    validate({ structure, competitions: [], volumes: [], strength: [], slots: [], commonGoals: [] }, [], structure.start);
  } catch (error) {
    return error instanceof Error ? error.message : "Vérifiez les dates des blocs et des phases.";
  }
}
