import { days, gaps, iso, type Phase, type Structure } from "@/app/coach/planification/configuration/periods";
import { inside, overlap, type Period } from "./season";

export type Level = "period" | "phase" | "block";
export type Item = Phase & { phases?: Phase[]; type?: string };
export type Lane = { level:Level; parent?:string };
export const labels = { period:"Période", phase:"Phase", block:"Bloc" };
export const lengthOf = (p:Period) => days(p.start,p.end);
export const adjacent = (a:Period,b:Period) => iso(a.end,1) === b.start;
export const chronological = (a:Period,b:Period) => a.start.localeCompare(b.start);

export function periodsOf(s:Structure): Phase[] {
  if (s.periods) return s.periods;
  const periods:Phase[] = [];
  for (const b of [...s.blocks].sort(chronological)) {
    const type = b.type || b.name;
    const name = /^(transition|récupération|tp\b)/i.test(type) ? "Transition" :
      /^(compétition|réalisation|[rm]?cp\b)/i.test(type) ? "Compétition" :
      /^(prépa|précomp|[gs]pp\b|pcp\b)/i.test(type) ? "Préparation" : b.type;
    if (!name) continue;
    const previous = periods.at(-1);
    if (previous?.name === name && adjacent(previous,b)) previous.end = b.end;
    else periods.push({ start:b.start,end:b.end,name,id:"period-"+b.id.slice(0,108)+"-"+periods.length });
  }
  return periods;
}

export function items(s:Structure, lane:Lane):Item[] {
  if (lane.level === "period") return periodsOf(s);
  if (lane.level === "phase") return s.blocks.find(b => b.id === lane.parent)?.phases ?? [];
  return s.blocks;
}

export function replace(s:Structure,lane:Lane,rows:Item[]):Structure {
  const ordered = [...rows].sort(chronological);
  if (lane.level === "period") return { ...s,periods:ordered };
  if (lane.level === "phase") {
    if (!s.blocks.some(b => b.id === lane.parent)) throw Error("Choisissez un bloc parent.");
    return { ...s,blocks:s.blocks.map(b => b.id === lane.parent ? { ...b,phases:ordered } : b) };
  }
  return { ...s,blocks:ordered.map(b => ({ ...b,phases:b.phases ?? [] })) };
}

export function freeRanges(s:Structure,lane:Lane,visible:Period) {
  const parent = lane.level === "phase" ? s.blocks.find(b => b.id === lane.parent) : s;
  if (!parent || !overlap(parent,visible)) return [];
  const start = parent.start < visible.start ? visible.start : parent.start;
  const ranges = gaps({start,end:parent.end},items(s,lane));
  const periods = s.periods;
  if (lane.level !== "block" || !periods?.length) return ranges;
  // A suggested gap must stop at the first explicit period boundary.
  return ranges.flatMap(r => [
    ...periods.filter(p => overlap(p,r)).map(p => ({
      start:p.start > r.start ? p.start : r.start,
      end:p.end < r.end ? p.end : r.end
    })),
    ...gaps(r,periods)
  ]).sort(chronological);
}

export function move<T extends Item>(item:T,offset:number):T {
  return { ...item,start:iso(item.start,offset),end:iso(item.end,offset),
    ...(item.phases && { phases:item.phases.map(p => move(p,offset)) }) };
}

export function relocate(s:Structure,lane:Lane,item:Item,offset:number):Structure {
  const rows = items(s,lane).map(p => p.id === item.id ? move(p,offset) : p);
  const result = replace(s,lane,rows);
  if (lane.level !== "period") return result;
  const blocks = s.blocks.map(b => inside(b.start,item) && inside(b.end,item) ? move(b,offset) : b);
  return replace(result,{level:"block"},blocks);
}

export function divide(item:Item,cut:string,left:string,right:string,resolve=false):Item[] {
  if (!inside(cut,item) || cut === item.start) throw Error("Choisissez une date après le début.");
  const end = iso(cut,-1);
  const crossing = item.phases?.find(p => p.start < cut && p.end >= cut);
  if (crossing && !resolve) throw Error("La phase « "+crossing.name+" » traverse la séparation.");
  const before = { ...item,name:left,end };
  const after = { ...item,name:right,start:cut,id:crypto.randomUUID() };
  if (item.phases) {
    before.phases = item.phases.filter(p => p.start < cut).map(p => p.end > end ? {...p,end} : p);
    after.phases = item.phases.filter(p => p.end >= cut).map(p => p.start < cut ? {...p,id:crypto.randomUUID(),start:cut} : p);
  }
  return [before,after];
}

export function merge(a:Item,b:Item,name:string,orientation?:string):Item {
  if (!adjacent(a,b)) throw Error("Sélectionnez deux voisins contigus.");
  if (a.type !== b.type && !orientation?.trim()) throw Error("Précisez l’orientation du bloc fusionné.");
  return { ...a,name,end:b.end,...(orientation && {type:orientation}),
    ...(a.phases && { phases:[...a.phases,...(b.phases ?? [])] }),
    objective:[...new Set([a.objective,b.objective].filter(Boolean))].join(" · ") || undefined,
    priorities:[...new Set([...a.priorities ?? [],...b.priorities ?? []])] };
}

export function copy(s:Structure,level:Level,item:Item,start:string,children:boolean) {
  const offset = days(item.start,start)-1;
  const clone = (p:Item):Item => ({
    ...move(p,offset),id:crypto.randomUUID(),
    ...(p.phases && { phases:children ? p.phases.map(clone) : [] })
  });
  const duplicate = clone(item);
  if (level === "period" && children) {
    const blocks = s.blocks.filter(b => inside(b.start,item) && inside(b.end,item)).map(clone);
    s = replace(s,{level:"block"},[...s.blocks,...blocks]);
  }
  return { structure:s,duplicate };
}

export function distribute(start:string,total:number,count:number) {
  if (total < count || !count) throw Error("Prévoyez au moins un jour par élément.");
  let cursor = start;
  return Array.from({length:count},(_,i) => {
    const size = Math.floor(total/count) + Number(i < total%count);
    const period = {start:cursor,end:iso(cursor,size-1)};
    cursor = iso(cursor,size);
    return period;
  });
}

export type Strategy = "neighbor" | "shift" | "spread" | "manual";
export function adjust(rows:Item[],target:Item,dates:Period,strategy:Strategy):Item[] {
  const ordered = [...rows].sort(chronological);
  const i = ordered.findIndex(p => p.id === target.id);
  if (i < 0) throw Error("Sélection obsolète. Actualisez le plan.");
  const next = ordered[i+1];
  const previous = ordered[i-1];
  const delta = days(target.end,dates.end)-1;
  const tail = ordered.slice(i+1);
  ordered[i] = { ...target,start:dates.start,end:dates.end };
  if (strategy === "neighbor") {
    if (previous && adjacent(previous,target)) ordered[i-1] = { ...previous,end:iso(dates.start,-1) };
    if (next && adjacent(target,next)) ordered[i+1] = { ...next,start:iso(dates.end,1) };
  }
  if (strategy === "shift") tail.forEach((p,j) => { ordered[i+j+1] = move(p,delta); });
  if (strategy === "spread" && tail.length) {
    let offset = delta;
    tail.forEach((p,j) => {
      const variation = Math.round(offset/(tail.length-j));
      ordered[i+j+1] = { ...p,start:iso(p.start,offset),end:iso(p.end,offset-variation) };
      offset -= variation;
    });
  }
  return ordered;
}
