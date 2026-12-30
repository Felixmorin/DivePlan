import type { Block, Metrics, Skill } from "./annual-block";

export type Cell = { id:string; number:number };
type Column = Pick<Metrics["columns"][number],"number"|"weekStart">;
export const sameCell = (a:Cell,b:Cell) => a.id === b.id && a.number === b.number;

export function rectangle(anchor:Cell, end:Cell, rows:Skill[], columns:Column[]) {
  const first = rows.findIndex(r => r.id === anchor.id);
  const last = rows.findIndex(r => r.id === end.id);
  if (first < 0 || last < 0) return [];
  const span = columns.filter(c => c.number >= Math.min(anchor.number,end.number) && c.number <= Math.max(anchor.number,end.number));
  return rows.slice(Math.min(first,last),Math.max(first,last)+1).flatMap(r => span.map(c => ({id:r.id,number:c.number})));
}

export type Edit = Cell & { value?:number };
export function patchLevels(rows:Skill[], columns:Column[], edits:Edit[]) {
  const weeks = new Map(columns.map(c => [c.number,c.weekStart]));
  const changes = new Map<string,Map<string,number|undefined>>();
  for (const {id,number,value} of edits) {
    const week = weeks.get(number);
    if (!week) throw Error("Semaine hors sélection.");
    if (!changes.has(id)) changes.set(id,new Map());
    changes.get(id)!.set(week,value);
  }
  return rows.map(row => {
    const updates = changes.get(row.id);
    if (!updates) return row;
    const levels = new Map(row.levels.map(l => [l.week,l.value]));
    for (const [week,value] of updates) {
      if (value == null) levels.delete(week);
      else levels.set(week,value);
    }
    return {...row,levels:Array.from(levels,([week,value]) => ({week,value})).sort((a,b) => a.week.localeCompare(b.week))};
  });
}

export function startingSkills(data:Pick<Metrics,"axes">, block:Block):Skill[] {
  // An explicit list (including an empty one) is a local override.
  if (block.capabilities) return block.capabilities;
  const links = new Set(block.goalIds);
  return data.axes.filter(a => a.cells.some(c => c.id === block.id) || a.goalIds.some(id => links.has(id))).map(a => ({
    id:a.id, axisId:a.id, area:a.kind, levels:[]
  } satisfies Skill));
}

export const library:Record<Skill["area"],string[]> = {
  technical:["Pas d’appel","Impulsion","Position en vol","Rotation","Ouverture","Entrées à l’eau","Acquisition de plongeons","Consolidation","Listes de compétition"],
  physical:["Force","Puissance","Réactivité","Vitesse","Contrôle","Stabilité","Coordination","Mobilité","Endurance"],
  mental:["Concentration","Confiance","Routine pré-plongeon","Gestion de la pression","Visualisation","Gestion des erreurs"],
  tactical:["Stratégie de compétition"]
};

export function importRows(rows:Skill[], source:Skill[], from:string[], to:string[], overwrite:boolean) {
  const next = rows.slice();
  let added = 0;
  let conflicts = 0;
  let changed = 0;
  const mapping = new Map(from.map((week,i) => [week,to[i]]));
  // Keep row identity, visibility and names in the receiving block.
  for (const r of source) {
    const index = next.findIndex(other => other.id === r.id || (r.axisId ? r.axisId === other.axisId :
      other.area === r.area && !!r.label && r.label.trim().toLocaleLowerCase() === other.label?.trim().toLocaleLowerCase()));
    const current = next[index] ?? {...r,levels:[]};
    if (index < 0) added++;
    const levels = new Map(current.levels.map(l => [l.week,l.value]));
    for (const l of r.levels) {
      const week = mapping.get(l.week);
      if (!week || levels.get(week) === l.value) continue;
      if (levels.has(week)) {
        conflicts++;
        if (!overwrite) continue;
      }
      levels.set(week,l.value);
      changed++;
    }
    if (index === -1 || levels.size !== current.levels.length || overwrite) {
      next[index < 0 ? next.length : index] = {...current,levels:Array.from(levels,([week,value]) => ({week,value})).sort((a,b) => a.week.localeCompare(b.week))};
    }
  }
  return {next,added,conflicts,changed};
}

export function weekRange(today:string, firstDay:number) {
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay()+7-firstDay)%7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate()+6);
  return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)};
}
