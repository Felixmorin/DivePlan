import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { iso, type Structure } from "@/app/coach/planification/configuration/periods";
import { adjacent, adjust, chronological, copy, distribute, divide, freeRanges, items, labels, lengthOf, periodsOf, merge, replace, type Item, type Lane, type Level, type Strategy } from "@/lib/annual-plan/timeline";
import { checkStructure } from "@/lib/annual-plan/structure";
import { inside, type Period } from "@/lib/annual-plan/season";
import { range } from "./season-format";
import type { View } from "./season-timeline";
import css from "./timeline-editor.module.css";

export type Action = "select"|"edit"|"add"|"bulk"|"split"|"merge"|"copy"|"delete"|"dates"|"before"|"after";
export type Choice = Lane & { item?:Item; action:Action; dates:Period; x?:number; y?:number };
export function duration(p:Period) {
  const n = lengthOf(p);
  return [n >= 7 && Math.floor(n/7)+" sem.",n%7 && n%7+" j"].filter(Boolean).join(" ");
}
const strategies = {
  neighbor:"Ajuster l’élément voisin",shift:"Décaler les suivants",spread:"Redistribuer la durée",manual:"Ajuster manuellement"
};
const titles = { edit:"Modifier", add:"Créer", bulk:"Créer les éléments", split:"Diviser", merge:"Fusionner", copy:"Dupliquer", delete:"Supprimer", dates:"Appliquer",before:"Insérer avant",after:"Insérer après",select:"Modifier" };

export function TimelinePanel({view,choice,open,close,apply,details}:{
  view:View; choice:Choice; open:(c:Choice)=>void; close:()=>void; apply:(next:Structure,id?:string)=>void; details:(b:string,p?:string)=>void
}) {
  const { season,state } = view;
  const s = season.structure;
  const { item,level,action } = choice;
  const [parent,setParent] = useState(choice.parent);
  const lane = {level,parent};
  const rows = [...items(s,lane)].sort(chronological);
  const i = rows.findIndex(p => p.id === item?.id);
  const neighbors = rows.filter((p,j) => item && (j === i+1 && adjacent(item,p) || j === i-1 && adjacent(p,item)));
  const [partner,setPartner] = useState(neighbors[0]?.id);
  const other = neighbors.find(p => p.id === partner);
  const [dates,setDates] = useState<Period>({start:choice.dates.start,end:choice.dates.end});
  const [name,setName] = useState(action === "add" || action === "before" || action === "after" ? "" : item?.name ?? "");
  const [orientation,setOrientation] = useState(action === "merge" && neighbors.some(p => p.type !== item?.type) ? "" : item?.type ?? "");
  const [objective,setObjective] = useState(item?.objective ?? "");
  const [second,setSecond] = useState((item?.name ?? "").slice(0,190)+" (suite)");
  const [children,setChildren] = useState(false);
  const [strategy,setStrategy] = useState<Strategy>("neighbor");
  const [manual,setManual] = useState(() => action === "dates" && item ? adjust(rows,item,choice.dates,"neighbor") : rows);
  const [lines,setLines] = useState([{name:"",type:"",size:1},{name:"",type:"",size:1}]);
  const [confirmed,setConfirmed] = useState(false);
  const [resolution,setResolution] = useState(false);
  const block = s.blocks.find(b => b.id === (parent ?? item?.id));
  const goals = season.goals.filter(g => {
    if (g.blockId) return level === "period" ? s.blocks.some(b => b.id === g.blockId && inside(b.start,dates)) : g.blockId === block?.id;
    return g.week ? state.weeks.some(w => w.start === g.week && w.end >= dates.start && w.start <= dates.end) : inside(g.due,dates);
  });
  const fixedLength = action === "copy" && item;
  const total = fixedLength ? lengthOf(item) : dates.start && dates.end ? lengthOf(dates) : 0;
  const used = lines.reduce((sum,l) => sum+l.size,0);
  const batch = lines.map((line,i) => {
    const offset = lines.slice(0,i).reduce((sum,l) => sum+Math.max(0,Math.min(7000,Math.trunc(l.size))),0);
    const start = dates.start ? iso(dates.start,offset) : "";
    return {...line,start,end:start ? iso(start,Math.max(0,Math.min(7000,Math.trunc(line.size))-1)) : ""};
  });
  const cut = action === "before" && dates.end ? iso(dates.end,1) : dates.start;
  const crossing = item && ["split","before","after"].includes(action) && (level === "period" ? s.blocks : item.phases)?.find(p => p.start < cut && p.end >= cut);
  const showDates = !["merge","select","delete"].includes(action);
  const isBulk = action === "bulk";
  const anchored = !isBulk && action !== "dates" && action !== "select" && choice.x != null;
  const parentName = level === "phase" ? block?.name : level === "block" ? periodsOf(s).find(p => inside(dates.start,p))?.name : undefined;

  function resolveCrossing(next:Structure) {
    if (level !== "period" || !crossing) return next;
    if (!resolution) throw Error("Confirmez la division du bloc traversé.");
    const parts = divide(crossing,cut,crossing.name,crossing.name.slice(0,190)+" (suite)",true);
    return replace(next,{level:"block"},[...s.blocks.filter(b => b.id !== crossing.id),...parts]);
  }

  function proposal() {
    if (action === "select") return s;
    if (item && item.start < season.planned.start && !["copy","bulk","dates"].includes(action))
      throw Error("Cet élément commence avant le rattachement de l’athlète.");
    if (action === "dates" && strategy === "manual" && manual.some(p => !p.start || !p.end)) throw Error("Complétez les dates des éléments concernés.");
    if (showDates && (!dates.start || !dates.end || total < 1)) throw Error("Vérifiez les dates.");
    if (showDates && dates.start < season.planned.start && dates.start !== item?.start) throw Error("Date antérieure au rattachement.");
    if (action === "merge" && other?.type !== item?.type && !orientation.trim()) throw Error("Choisissez une orientation commune.");
    if (level === "phase" && !block) throw Error("Sélectionnez un bloc parent.");
    if ((action === "edit" || action === "add" || action === "copy") && !name.trim()) throw Error("Saisissez un nom.");
    if (action === "delete" && level === "block" && season.goals.some(g => g.blockId === item?.id)) throw Error("Réaffectez les objectifs de ce bloc avant sa suppression.");
    const keep = rows.filter(p => p.id !== item?.id);
    const patch = (changes:Item[]) => replace(s,lane,[...keep,...changes]);
    if (isBulk) {
      if (lines.some(l => !l.name.trim())) throw Error("Nommez chaque élément.");
      if (!lines.length || used > total || lines.some(l => !Number.isInteger(l.size) || l.size < 1)) throw Error("Vérifiez les durées disponibles.");
      return replace(s,lane,[...rows,...batch.map(l => ({
        id:crypto.randomUUID(),name:l.name,start:l.start,end:l.end,...(l.type && (level === "block" ? {type:l.type} : {objective:l.type}))
      }))]);
    }
    if (action === "add") return patch([{ name,...dates,id:crypto.randomUUID(),...(objective.trim() && {objective:objective.trim()}),...(level === "block" && orientation && {type:orientation}) }]);
    if (!item) throw Error("Sélectionnez un élément.");
    switch (action) {
      case "edit": return patch([{...item,...dates,name,objective:objective.trim() || undefined,...(level === "block" && {type:orientation || undefined})}]);
      case "delete":
        if (item.phases?.length) throw Error("Réaffectez ou supprimez les phases avant ce bloc.");
        return patch([]);
      case "merge": {
        if (!other) throw Error("Choisissez un voisin.");
        const [a,b] = [item,other].sort(chronological);
        return replace(s,lane,[...keep.filter(p => p.id !== other.id),merge(a,b,name,orientation)]);
      }
      case "copy": {
        const {structure,duplicate} = copy(s,level,item,dates.start,children);
        return replace(structure,lane,[...rows,{...duplicate,name}]);
      }
      case "split": {
        const parts = divide(item,cut,name,second,resolution);
        return resolveCrossing(patch(parts));
      }
      case "before":
      case "after": {
        const after = action === "after";
        const pieces = divide(item,cut,after ? item.name : name,after ? name : item.name,resolution);
        if (!after) {
          pieces[1].id = item.id;
          pieces[0].id = crypto.randomUUID();
        }
        return resolveCrossing(patch(pieces));
      }
      case "dates": {
        if (strategy === "manual") return replace(s,lane,manual);
        return replace(s,lane,adjust(rows,item,dates,strategy));
      }
    }
  }
  let error = "";
  const invalidManual = strategy === "manual" ? manual.filter(p => !p.start || !p.end || p.end < p.start ||
    manual.some(q => q.id !== p.id && q.start <= p.end && q.end >= p.start)) : [];
  let next:Structure | undefined;
  try {
    next = proposal();
    if (action !== "select") {
      checkStructure(season,next,state.weeks);
      if (level === "period" && item && ["dates","edit"].includes(action)) {
        const parents = next.periods ?? [];
        const abandoned = s.blocks.find(b => inside(b.start,item) && !parents.some(p => inside(b.start,p) && inside(b.end,p)));
        if (abandoned) throw Error("Le bloc « "+abandoned.name+" » perdrait sa période.");
      }
    }
  } catch (e) { error = (e as Error).message; }
  const changed = next && items(next,lane).filter(p => {
    const previous = rows.find(r => r.id === p.id);
    return !previous || previous.start !== p.start || previous.end !== p.end;
  });
  const affected = level === "period" ? s.blocks.filter(b => item && inside(b.start,item) && inside(b.end,item)) : [];
  const current = (strategy === "manual" ? manual.find(p => p.id === item?.id) : dates) ?? dates;
  const available = freeRanges(s,lane,season.planned);
  const conflictCount = invalidManual.length || Number(!!error);
  function datesInput(p:Period,change:(p:Period)=>void,side?:"start"|"end") {
    return (["start","end"] as const).map(k => side && side !== k ? null :
      <label key={k}>{action === "split" ? "Début du second" : k === "start" ? "Début" : "Fin"}
        <input required type="date" min={p[k] < season.planned.start ? s.start : season.planned.start} max={s.end} value={p[k]} onChange={e => change({...p,[k]:e.target.value})}/>
      </label>);
  }
  function switchTo(mode:Action) {
    if (mode === "bulk") {
      return open({...lane,action:mode,dates:available[0] ?? season.planned});
    }
    if (item) open({...choice,action:mode,x:undefined,y:undefined,dates:item});
  }
  return <section className={css.panel} data-floating={anchored} aria-label="Édition de la frise"
    style={anchored ? {left:Math.max(8,Math.min(choice.x!-200,window.innerWidth-430)),top:Math.max(8,Math.min(choice.y!+8,window.innerHeight-330))} : undefined}>
    {!anchored && <nav>{(["select","bulk","dates"] as const).map(mode =>
      <button key={mode} type="button" aria-pressed={action === mode} disabled={!item && mode !== "bulk"} onClick={() => switchTo(mode)}>
        {mode === "select" ? labels[level]+" sélectionné"+(level === "block" ? "" : "e") : mode === "bulk" ? "Créer plusieurs éléments" : "Ajustement des dates"}
      </button>)}</nav>}
    <form onSubmit={e => { e.preventDefault(); if (action !== "select" && next && !error) apply(next,level === "block" ? item?.id : parent); }}>
      {action === "select" && item ? <>
        <strong>{item.name}</strong><span>{range(item)} · {duration(item)}</span>
        <span>{parentName ?? s.name}</span><span>Objectifs · {goals.map(g => g.title).join(", ") || item.objective || "Aucun"}</span>
        <button type="button" onClick={() => switchTo("edit")}>Modifier</button>
        <button type="button" onClick={close}>Fermer</button>
        {block && <button type="button" onClick={() => details(block.id,level === "phase" ? item.id : undefined)}>Voir le détail</button>}
      </> : <>
        {action === "dates" && item && <><strong>{item.name} · {duration(item)} → {duration(current)}</strong>
          {Object.entries(strategies).map(([key,text]) => <label key={key} className={css.radio}>
            <input type="radio" name="strategy" checked={key === strategy} onChange={() => {
              if (key === "manual") setManual(adjust(rows,item,dates,strategy));
              setStrategy(key as Strategy);
            }}/>{text}
          </label>)}
          {strategy === "manual" && <div className={css.list}>{manual.map((row,index) => <div key={row.id}>{row.name}
            {datesInput(row,p => setManual(manual.map((r,j) => j === index ? {...r,...p} : r)))}</div>)}</div>}
          <span><b>Compétitions protégées</b> · {season.meets.length} dates fixes</span>
        </>}
        {isBulk && <label>Éléments<select value={level} onChange={e => {
          const level = e.target.value as Level;
          const lane = {level,parent:level === "phase" ? s.blocks.find(b => freeRanges(s,{level,parent:b.id},season.planned).length)?.id : undefined};
          open({...lane,action:"bulk",dates:freeRanges(s,lane,season.planned)[0] ?? season.planned});
        }}>{Object.entries(labels).map(([k,l]) => <option key={k} value={k}>{l}s</option>)}</select></label>}
        {level === "phase" && (isBulk || action === "add" || action === "copy") ? <label>Bloc parent<select value={parent ?? ""} required onChange={e => {
          setParent(e.target.value);
          const g = freeRanges(s,{level,parent:e.target.value},season.planned)[0];
          if (g) setDates(g);
          else setDates({start:"",end:""});
        }}><option value="">Choisir</option>{s.blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label> :
          action !== "dates" && <small>{labels[level]} · {parentName ?? s.name}</small>}
        {!isBulk && action !== "dates" && action !== "delete" && <>
          <label>{action === "split" ? "Premier nom" : "Nom"}<input required maxLength={200} value={name} onChange={e => setName(e.target.value)}/></label>
          {action === "split" && <label>Second nom<input required maxLength={200} value={second} onChange={e => setSecond(e.target.value)}/></label>}
          {level !== "block" && ["add","edit"].includes(action) && <label>Objectif<input maxLength={200} value={objective} onChange={e => setObjective(e.target.value)}/></label>}
          {level === "block" && ["add","edit","merge"].includes(action) && <label>Orientation<input maxLength={200} value={orientation} onChange={e => setOrientation(e.target.value)}/></label>}
        </>}
        {(isBulk || action === "copy" || action === "add") && available.length > 1 && <label>Plage disponible
          <select value={available.find(p => inside(dates.start,p))?.start ?? ""} onChange={e => {
            const gap = available.find(p => p.start === e.target.value);
            if (gap) setDates(gap);
          }}><option value="">Choisir</option>{available.map(p => <option key={p.start} value={p.start}
            disabled={!!fixedLength && lengthOf(p) < lengthOf(fixedLength)}>{range(p)} · {duration(p)}</option>)}</select>
        </label>}
        {showDates && !(action === "dates" && strategy === "manual") && datesInput(dates,setDates,action === "split" || action === "copy" || action === "after" ? "start" : action === "before" ? "end" : undefined)}
        {action === "split" && item && cut && cut > item.start && cut <= item.end && <small>{range({start:item.start,end:iso(cut,-1)})} · {range({start:cut,end:item.end})}</small>}
        {crossing && <label className={css.radio}><input type="checkbox" checked={resolution} onChange={e => setResolution(e.target.checked)}/>Diviser aussi « {crossing.name} » et les phases traversées</label>}
        {action === "copy" && level !== "phase" && <label className={css.radio}><input type="checkbox" checked={children} onChange={e => setChildren(e.target.checked)}/>Inclure la structure descendante</label>}
        {action === "merge" && <label>Voisin<select value={partner} onChange={e => { setPartner(e.target.value); setOrientation(""); }}>{neighbors.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {action === "delete" && affected.length > 0 && <span>{affected.length} bloc(s) resteront dans la saison sans période associée.</span>}
        {action === "delete" && <label className={css.radio}><input required type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>Confirmer la suppression de « {item?.name} »</label>}
        {isBulk ? <>
          <span>Disponibles · {total} j &nbsp; Utilisés · {used} j &nbsp; Restants · {total-used} j</span>
          <button type="button" disabled={total < lines.length || !lines.length} onClick={() => {
            const parts = distribute(dates.start,total,lines.length);
            setLines(lines.map((l,j) => ({...l,size:lengthOf(parts[j])})));
          }}>Répartition uniforme</button>
          <div className={css.list}>{lines.map((line,j) => {
            const update = (patch:Partial<typeof line>) => setLines(lines.map((l,k) => k === j ? {...l,...patch} : l));
            return <div key={j}>
              <input required aria-label={"Nom "+(j+1)} placeholder="Nom" maxLength={200} value={line.name} onChange={e => update({name:e.target.value})}/>
              <input aria-label={"Orientation "+(j+1)} placeholder={level === "block" ? "Orientation" : "Objectif"} maxLength={200} value={line.type} onChange={e => update({type:e.target.value})}/>
              <input aria-label={"Jours "+(j+1)} type="number" min={1} max={total} value={line.size} onChange={e => update({size:Number(e.target.value)})}/> j
              {dates.start && range(batch[j],false)}
              <button type="button" aria-label="Retirer la ligne" onClick={() => setLines(lines.filter((_,k) => k !== j))}><Trash2/></button>
            </div>;
          })}</div>
          <button type="button" onClick={() => setLines([...lines,{name:"",type:"",size:1}])}><Plus/>Ajouter une ligne</button>
          <div className={css.strip}>{lines.map((l,j) => <span key={j} style={{width:100*l.size/Math.max(total,used,1)+"%"}}>{l.name}</span>)}</div>
        </> : action !== "delete" && <small>{action === "copy" && item && dates.start ? duration(item)+" · "+range({start:dates.start,end:iso(dates.start,lengthOf(item)-1)}) : action === "split" ? "" : duration(current)}</small>}
        {!isBulk && changed?.length ? <small>{changed.map(p => p.name+" · "+range(p,false)).join(" / ")}</small> : null}
        {action === "dates" && error && <b>{conflictCount} conflit{conflictCount > 1 && "s"}</b>}
        {error && <span role="alert">{error}</span>}
        <button type="button" onClick={close}>Annuler</button>
        <button className={css.apply} disabled={!!error}>{titles[action]}</button>
      </>}
    </form>
  </section>;
}
