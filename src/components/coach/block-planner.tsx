"use client";

import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { WandSparkles, Check, Info, Target, CalendarDays, Copy, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText, ListFilter, Maximize, Minimize, Pencil, SlidersHorizontal, Undo2, X } from "lucide-react";
import Link from "@/components/ui/app-link";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import { toMontrealDateInputValue } from "@/lib/timezone";
import { exportBlockWeeks, saveSeason } from "@/app/coach/planification/season-actions";
import { SeasonView } from "./annual-season";
import type { Season } from "@/lib/annual-plan/season";
import { FormGoal } from "./season-editor";
import { range, goalKinds } from "./season-format";
import { AnnualBlock, levels, priority, sections, sectionKeys, skillName, type Metrics, type Block, type Options, type Skill } from "./annual-block";
import s from "./annual-block.module.css";

type Props = { plan:PlanOption; data:Metrics; state:Navigation; season:Season; options:PlanOption[] };
type Draft = { block:Block; goals:Metrics["personal"] };
import { BlockPrefill } from "./block-prefill";
import { library, patchLevels, rectangle, sameCell, startingSkills, weekRange, type Cell, type Edit } from "./block-edit";
type Panel = "Objectifs" | "Priorités" | "Filtres" | "Exporter PDF" | "Niveau de priorité" | "Préremplir le bloc" | "Copier depuis un autre bloc" | "Cibles du bloc";
const areas = { technical:"Technique", physical:"Physique", mental:"Mental", tactical:"Tactique" };
const filters = { mean:"Plongeons · moyenne par athlète", water:"Séances eau / sec",
  published:"Plongeons planifiés", adjusted:"Plongeons ajustés", actual:"Plongeons réalisés",
  publishedHours:"Heures planifiées", adjustedHours:"Heures ajustées", actualHours:"Heures réalisées",
  sessions:"Séances planifiées", changedSessions:"Séances ajustées", done:"Séances réalisées", reference:"Cible hebdomadaire", average:"Plongeons par pratique" };
const initial:Options = { hidden:[], collapsed:["mental","evaluation","monitoring"], compact:true, differences:false, today:"", period:"all" };
const toggle = (list:string[], id:string) => list.includes(id) ? list.filter(k => k !== id) : [...list,id];

function Drawer({ title, close, children, point }: {
  title:Panel; close:()=>void; children:ReactNode; point?:DOMRect;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    if (point) {
      const left = Math.max(6, Math.min(point.x, innerWidth-dialog.offsetWidth-6));
      const top = Math.max(6,Math.min(point.bottom+4,innerHeight-dialog.offsetHeight-6));
      dialog.style.left = left+"px";
      dialog.style.top = top+"px";
    }
    return () => dialog.close();
  },[point]);
  return <dialog ref={ref} className={point ? s.popup : s.drawer} aria-label={title}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === ref.current) close(); }}>
    <div>
      <header><h2>{title}</h2><button aria-label="Fermer" onClick={close}><X size={18}/></button></header>
      {children}
    </div>
  </dialog>;
}

function CapacityList({ data, rows, update, reset, all, setAll }: {
  data:Metrics; rows:Skill[]; update:(next:Skill[])=>void; reset?:()=>void; all:boolean; setAll:(v:boolean)=>void;
}) {
  const [name,setName] = useState("");
  const [area,setArea] = useState<Skill["area"]>("technical");

  const [batch,setBatch] = useState<string[]>([]);
  function category(selected:Skill["area"], set:(value:Skill["area"])=>void) {
    return <select aria-label="Catégorie" value={selected} onChange={e => set(e.target.value as Skill["area"])}>
      {Object.entries(areas).map(([id,title]) => <option key={id} value={id}>{title}</option>)}
    </select>;
  }
  function move(index:number,delta:number) {
    const next = rows.slice();
    const [item] = next.splice(index,1);
    next.splice(index+delta,0,item);
    update(next);
  }
  return <>
    <p>Masquer une capacité conserve ses niveaux et ses liens.</p>
    {rows.map((r,i) => {
      const patch = (change:Partial<Skill>) => update(rows.map(a => a.id === r.id ? {...a,...change} : a));
      const label = skillName(r,data);
      return <div className={s.item} key={r.id}>
        <label><input type="checkbox" checked={!r.hidden} onChange={() => patch({hidden:!r.hidden})}/>Afficher</label>
        <input aria-label="Libellé" maxLength={200} placeholder={data.axes.find(a => a.id === r.axisId)?.name}
          value={r.label ?? ""} onChange={e => patch({label:e.target.value || undefined})}/>
        {category(r.area,area => patch({area}))}
        <button aria-label={"Monter "+label} disabled={!i} onClick={() => move(i,-1)}><ChevronUp/></button>
        <button aria-label={"Descendre "+label} disabled={i === rows.length-1} onClick={() => move(i,1)}><ChevronDown/></button>
        <button aria-label={"Retirer "+label} onClick={() => {
          if (!r.levels.length || confirm("Retirer « "+label+" » et ses priorités de cette version du bloc ?"))
            update(rows.filter(a => a.id !== r.id));
        }}><X/></button>
      </div>;
    })}
    <h3>Ajouter une capacité</h3>
    <form className={s.item} onSubmit={e => {
      e.preventDefault();
      if (!name.trim() || rows.some(r => skillName(r,data).trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())) return;
      update([...rows,{id:crypto.randomUUID(),area,label:name.trim(),levels:[]}]);
      setName("");
    }}>
      <input aria-label="Nouvelle capacité" maxLength={200} placeholder="Libellé" required value={name} onChange={e => setName(e.target.value)}/>
      {category(area,setArea)}<button disabled={!name.trim() || rows.some(r => skillName(r,data).trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())}>Ajouter</button>
    </form>
    <details><summary>Bibliothèque de plongeon</summary>
      {Object.entries(library).map(([key,names]) => <div key={key}>
        <h3>{areas[key as Skill["area"]]}</h3>
        {names.filter(n => !rows.some(r => skillName(r,data).trim().toLowerCase() === n.toLowerCase())).map(n =>
          <label key={n}><input type="checkbox" checked={batch.includes(n)} onChange={() => setBatch(toggle(batch,n))}/>{n}</label>)}
      </div>)}
      <button disabled={!batch.length} onClick={() => {
        const additions = batch.filter(n => !rows.some(r => skillName(r,data).trim().toLowerCase() === n.toLowerCase()));
        update([...rows,...additions.map(label => ({id:crypto.randomUUID(),label,
          area:(Object.keys(library) as Skill["area"][]).find(k => library[k].includes(label))!,levels:[]}))]);
        setBatch([]);
      }}>Ajouter la sélection ({batch.length})</button>
    </details>
    <h3>Réutiliser le plan annuel</h3>
    {data.axes.filter(a => !rows.some(r => r.axisId === a.id)).map(a => <button key={a.id}
      onClick={() => update([...rows,{id:crypto.randomUUID(),axisId:a.id,area:a.kind,levels:[]}])}>+ {a.name}</button>)}
    {data.priorities.filter(name => name.length <= 200 && !rows.some(r => skillName(r,data) === name)).map(name =>
      <button key={name} onClick={() => update([...rows,{id:crypto.randomUUID(),area,label:name,levels:[]}])}>+ {name}</button>)}
    <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)}/>Ajouter aussi aux autres blocs à l’enregistrement</label>
    {reset && <button onClick={reset}>Rétablir les capacités du groupe</button>}

  </>;
}

function Objectives({ data, state, plan, draft, change, goal, setGoal }:Props & {
  draft:Draft; change:(d:Draft)=>void; goal?:Metrics["personal"][number]; setGoal:(value?:Metrics["personal"][number])=>void;
}) {
  const { block, goals } = draft;
  
  const update = (patch:Partial<Block>) => change({...draft,block:{...block,...patch}});
  const links = block.goalIds ?? [];
  const view = { season:{ planned:plan,blocks:state.blocks,meets:data.competitions },state };
  if (goal) return <>
    <button onClick={() => {if (confirm("Abandonner la saisie de cette fiche ?")) setGoal(undefined);}}>← Objectifs du bloc</button>
    <FormGoal key={goal.id} submitOnly id="block-goal" view={view} value={goal} change={next => {
      change({...draft,goals:[...goals.filter(g => g.id !== next.id),next]});
      setGoal(undefined);
    }}/>
    <button form="block-goal" type="submit">Valider l’objectif</button>
  </>;
  return <>
    <label>Objectif principal<textarea maxLength={200} value={block.objective ?? ""}
      onChange={e => update({objective:e.target.value})}/></label>
    <label>Indicateur de réussite<input maxLength={200} value={block.indicator ?? ""}
      placeholder="Indicateur de l’objectif associé" onChange={e => update({indicator:e.target.value})}/></label>
    {data.priorities.length > 0 && <details><summary>Développement et jalons associés</summary>
      {data.priorities.map(title => <p key={title}>{title}</p>)}
    </details>}
    <label>Priorités secondaires · une par ligne<textarea value={block.priorities?.join("\n") ?? ""}
      onChange={e => update({priorities:e.target.value.split("\n")})}/></label>
    <h3>Objectifs annuels associés</h3>
    {plan.athleteId && data.common.map(g => <label key={g.id}>
      <input type="checkbox" disabled={g.blockId === block.id} checked={links.includes(g.id) || g.blockId === block.id}
        onChange={() => update({goalIds:toggle(links,g.id)})}/>{g.title} · Groupe
    </label>)}
    {goals.map(g => <div key={g.id}>
      <label><input type="checkbox" checked={g.blockId === block.id || links.includes(g.id)} disabled={!!plan.athleteId && !!g.blockId && g.blockId !== block.id}
        onChange={() => {
          if (g.blockId === block.id || plan.athleteId) {
            change({...draft,block:links.includes(g.id) ? {...block,goalIds:links.filter(id => id !== g.id)} : block,
              goals:goals.map(item => item.id === g.id ? {...g,blockId:g.blockId ? undefined : block.id} : item)});
          } else update({goalIds:toggle(links,g.id)});
        }}/>{g.title}</label>
      <button onClick={() => setGoal(g)}>{g.kind ? goalKinds[g.kind] : "Objectif"} · {g.indicator || g.target+" "+g.unit} · Modifier</button>
    </div>)}
    <button type="button" onClick={() => {
      setGoal({id:crypto.randomUUID(),title:"",target:0,baseline:null,unit:"",status:"PLANNED",category:"TECHNICAL",
        due:block.end,blockId:block.id,measureMode:"quality"});
    }}>Ajouter un objectif</button>
    <h3>Repères de développement</h3>
    {data.priorities.map(title => <p key={title}>{title}</p>)}
    {data.template && <button onClick={() => update({objective:data.template?.objective,indicator:data.template?.indicator,priorities:data.template?.priorities,goalIds:data.template?.goalIds})}>
      Rétablir les objectifs communs du groupe</button>}
  </>;
}

export function BlockPlanner(props:Props) {
  const { plan,data,state,options,season } = props;
  const router = useRouter();
  const { blocks,week,weeks } = state;
  const index = blocks.findIndex(b => b.id === data.id);
  const storageKey = "annual:block:"+plan.planId;
  const [prefs,setPrefs] = useState(initial);
  const [wide,setWide] = useState(false);
  const [panel,open] = useState<Panel>();
  const [point,setPoint] = useState<DOMRect>();
  const [goal,setGoal] = useState<Metrics["personal"][number]>();
  const [selection,select] = useState<Cell[]>([]);
  const [clipboard,setClipboard] = useState<Edit[]>([]);
  const drag = useRef<Cell|undefined>(undefined);
  const keyboardAnchor = useRef<Cell | undefined>(undefined);
  const [offline,setOffline] = useState(false);
  const [history,setHistory] = useState<Draft[]>([]);
  const [copy,setCopy] = useState(false);
  const [message,notify] = useState("");
  const [failure,fail] = useState("");
  const [pending,start] = useTransition();
  const [complete,setComplete] = useState<Metrics["columns"] | undefined>();
  const [printing,print] = useState<"all"|"view">();
  const origin = {block:data.block,goals:plan.athleteId ? data.personal : data.common};
  const draft = history.at(-1) ?? origin;
  const {block,goals} = draft;
  const dirty = !!history.length || copy;
  const rows:Skill[] = startingSkills(data,{...block,goalIds:[...(block.goalIds ?? []),
    ...goals.filter(g => g.blockId === block.id).map(g => g.id),...data.common.filter(g => g.blockId === block.id).map(g => g.id)]});
  const byWeek = new Map(rows.map(r => [r.id,new Map(r.levels.map(l => [l.week,l.value]))]));
  const templateByWeek = new Map(data.template?.capabilities?.map(r => [r.id,new Map(r.levels.map(l => [l.week,l.value]))]));
  const templateIds = new Set(data.template ? startingSkills(data,data.template).map(r => r.id) : []);
  const columns = data.columns.filter(c => prefs.period === "all" ||
    (prefs.period === "past" ? c.end < prefs.today : c.end >= prefs.today));
  const linked = [...goals,...(plan.athleteId ? data.common : [])].filter(g => g.status !== "CANCELLED" && (
    g.blockId === block.id || block.goalIds?.includes(g.id) ||
    data.axes.some(a => a.goalIds.includes(g.id) && a.cells.some(c => c.id === block.id)) ||
    (!g.blockId && (g.week ? data.blockWeeks.includes(g.week) : g.due >= data.start && g.due <= data.end))));
  const main = block.objective || linked[0]?.title || block.priorities?.find(p => p.trim());
  const indicator = block.indicator || linked.find(g => g.indicator)?.indicator;
  const visibleRows = ["technical","physical","mental"].flatMap(area =>
    prefs.hidden.includes(area) || prefs.collapsed.includes(area) ? [] :
      rows.filter(r => !r.hidden && !prefs.hidden.includes("skill:"+r.id) && (r.area === area || area === "mental" && r.area === "tactical")));
  const visibleIds = new Set(visibleRows.map(r => r.id));
  const visibleNumbers = new Set(columns.map(c => c.number));
  const valid = selection.filter(c => visibleIds.has(c.id) && visibleNumbers.has(c.number));
  const heading = valid[0];
  const picked = rows.find(r => r.id === heading?.id);
  const selected = new Set(valid.map(c => c.id+"|"+c.number));
  const writable = !data.readOnly && !pending;
  const [base,setBase] = useState(data.revision);
  useEffect(() => {
    let stored:Partial<Options> = {};
    try { stored = JSON.parse(localStorage.getItem(storageKey) || "null"); } catch {}
    const today = toMontrealDateInputValue();
    const collapsed = [...initial.collapsed];
    for (const area of ["technical","physical"]) {
      if (!startingSkills(data,data.block).some(r => !r.hidden && r.area === area)) collapsed.push(area);
    }
    const frame = requestAnimationFrame(() => setPrefs({...initial,collapsed,...stored,today}));
    return () => cancelAnimationFrame(frame);
  },[storageKey,data]);
  useEffect(() => {
    const release = () => { drag.current = undefined; };
    const network = () => setOffline(!navigator.onLine);
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine && !dirty && !panel) start(() => router.refresh());
    };
    const frame = requestAnimationFrame(network);
    const tick = setInterval(() => {
      const today = toMontrealDateInputValue();
      setPrefs(p => p.today === today ? p : {...p,today});
    },60000);
    window.addEventListener("online",network);
    window.addEventListener("offline",network);
    window.addEventListener("online",refresh);
    document.addEventListener("visibilitychange",refresh);
    window.addEventListener("pointerup",release);
    window.addEventListener("pointercancel",release);
    return () => {
      clearInterval(tick);
      cancelAnimationFrame(frame);
      window.removeEventListener("online",network);
      window.removeEventListener("offline",network);
      window.removeEventListener("online",refresh);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("pointerup",release);
      window.removeEventListener("pointercancel",release);
    };
  },[router,dirty,panel]);
  useEffect(() => {
    if (!dirty) return;
    const warning = (e:BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload",warning);
    return () => window.removeEventListener("beforeunload",warning);
  },[dirty]);
  useEffect(() => {
    const escape = (e:globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || panel) return;
      keyboardAnchor.current = undefined;
      if (selection.length) select([]);
      else setWide(false);
    };
    window.addEventListener("keydown",escape);
    return () => window.removeEventListener("keydown",escape);
  },[panel,selection]);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => notify(""),4000);
    return () => clearTimeout(id);
  },[message]);
  useEffect(() => {
    if (!printing) return;
    const done = () => { print(undefined); setComplete(undefined); };
    window.addEventListener("afterprint",done);
    const frame = requestAnimationFrame(() => window.print());
    return () => { cancelAnimationFrame(frame); window.removeEventListener("afterprint",done); };
  },[printing]);
  function preferences(patch:Partial<Options>) {
    const next = {...prefs,...patch};
    setPrefs(next);
    select([]);
    try { localStorage.setItem(storageKey,JSON.stringify(next)); } catch { notify("Préférences conservées pour cette visite."); }
  }
  function change(next:Draft) {
    if (!writable) return;
    if (!history.length && !copy) setBase(data.revision);
    setHistory(h => [...h.slice(-39),next]);
    fail("");
    notify("");
  }
  function undo() {
    if (copy) { setCopy(false); notify("Copie annulée"); return; }
    setHistory(h => h.slice(0,-1));
    notify("Modification annulée");
  }
  function showAdded(added:Skill[]) {
    const areas = new Set<string>(added.map(r => r.area === "tactical" ? "mental" : r.area));
    const ids = new Set(added.map(r => "skill:"+r.id));
    preferences({
      collapsed:prefs.collapsed.filter(k => !areas.has(k)),
      hidden:prefs.hidden.filter(k => !areas.has(k) && !ids.has(k))
    });
  }
  function changeRows(capabilities:Skill[]) {
    const added = capabilities.filter(r => !r.hidden && !rows.some(old => old.id === r.id && !old.hidden));
    if (added.length) showAdded(added);
    change({...draft,block:{...block,capabilities}});
  }
  function save() {
    if (!writable || !dirty) return;
    if (base !== data.revision) {
      fail("Une nouvelle révision est disponible. Vos changements locaux sont conservés. Vérifiez les différences avant de réactualiser.");
      return;
    }
    if (draft.block.capabilities?.some(r => !r.axisId && !r.label?.trim())) {
      fail("Donnez un libellé à chaque capacité dans Modifier les priorités.");
      return;
    }
    if (!plan.athleteId && !confirm("Enregistrer ce brouillon de groupe ? La publication dans Saison permettra de vérifier les impacts sur les athlètes.")) return;
    if (copy && !confirm("Ajouter les capacités aux autres blocs en conservant les niveaux existants ?")) return;
    const {id,objective,indicator,priorities,capabilities,goalIds} = block;
    const structureChanged = indicator !== data.block.indicator || objective !== data.block.objective || priorities !== data.block.priorities ||
      capabilities !== data.block.capabilities || goalIds !== data.block.goalIds;
    const blockPlan = !structureChanged && !copy ? undefined : { id,objective,indicator,priorities:priorities?.map(x => x.trim()).filter(Boolean),
      capabilities:copy ? rows : capabilities,goalIds,copy };
    start(async () => {
      try {
        const result = await saveSeason({ planId:plan.planId,groupId:plan.groupId,requestId:crypto.randomUUID(),
          expected:base,blockPlan,goals:goals === origin.goals ? undefined : goals });
        if ("error" in result) { fail(result.error); notify(result.error); return; }
        setCopy(false);
        setHistory([]);
        setBase(result.saved.revision);
        fail("");
        notify("Brouillon enregistré");
        router.refresh();
      } catch { fail("Enregistrement interrompu. Vérifiez la connexion et réessayez."); }
    });
  }
  function leave() {
    return !pending && (!dirty || confirm("Quitter le bloc et abandonner les modifications en attente ?"));
  }
  function go(i:number) {
    const next = blocks[i];
    const now = currentWeek;
    if (next && leave()) router.push(planHref(plan,"block",next.start <= prefs.today && next.end >= prefs.today ?
      now?.number : weeks.find(w => w.end >= next.start)?.number,next.id),{scroll:false});
  }
  function close() {
    if (goal && !confirm("Fermer sans valider la fiche de l’objectif ?")) return;
    setGoal(undefined);
    open(undefined);
    setPoint(undefined);
    select([]);
  }
  function commit(edits:Edit[], label:string) {
    if (!writable || !edits.length) return;
    if (!edits.some(c => level(c) !== c.value)) { close(); notify("Valeurs déjà présentes"); return; }
    changeRows(patchLevels(rows,columns,edits));
    close();
    notify(label+" · "+edits.length+" cellule(s) dans le brouillon");
  }
  function apply(cells:Cell[], value?:number) {
    commit(cells.map(c => ({...c,value})),"Priorités modifiées");
  }
  function level(c:Cell) {
    const week = columns.find(w => w.number === c.number);
    return week ? byWeek.get(c.id)?.get(week.weekStart) : undefined;
  }
  function duplicate() {
    setClipboard(valid.map(c => ({...c,value:level(c)})));
    notify(valid.length+" cellule(s) copiée(s)");
  }
  function paste() {
    if (!clipboard.length || !heading) return;
    if (clipboard.some(c => !visibleIds.has(c.id))) {notify("Une ligne copiée est masquée."); return;}
    const origin = clipboard.reduce((min,c) => Math.min(min,c.number),Infinity);
    const top = clipboard.reduce((min,c) => Math.min(min,visibleRows.findIndex(r => r.id === c.id)),Infinity);
    const offset = visibleRows.findIndex(r => r.id === heading.id)-top;
    const edits:Edit[] = [];
    for (const c of clipboard) {
      const row = visibleRows[visibleRows.findIndex(r => r.id === c.id)+offset];
      const number = heading.number+c.number-origin;
      if (!row || top < 0 || !columns.some(w => w.number === number)) {
        notify("Copie hors du tableau visible. Choisissez une autre destination.");
        return;
      }
      edits.push({id:row.id,number,value:c.value});
    }
    const conflicts = edits.filter(c => level(c) != null && level(c) !== c.value);
    if (conflicts.length && !confirm("Remplacer "+conflicts.length+" priorité(s) existante(s) à la destination ?")) return;
    commit(edits,"Copie appliquée");
  }
  function previousWeek() {
    if (valid.some(c => !columns.some(w => w.number === c.number-1))) {
      notify("Semaine précédente hors du tableau visible.");
      return;
    }
    commit(valid.map(c => ({...c,value:level({...c,number:c.number-1})})),"Semaine précédente copiée");
  }
  function toolbar(area:string) {
    if (!picked || !valid.length || (picked.area === "tactical" ? "mental" : picked.area) !== area) return null;
    return <div className={s.quick} role="group" aria-label="Appliquer une priorité">
      <b>{valid.length} cellule{valid.length > 1 ? "s" : ""} · Appliquer</b>
      {levels.map((title,i) => <button key={i} aria-label={i+" · "+title} onClick={() => apply(valid,i)}>{priority(i)}</button>)}
      <button onClick={() => apply(valid)} title="Non définie" aria-label="Non définie">–</button>
      <button onClick={duplicate}><Copy/>Copier</button>
      {!!clipboard.length && <button onClick={paste}>Coller</button>}
      <button onClick={previousWeek} aria-label="Copier la semaine précédente" title="Copier la semaine précédente">S−1</button>
      <button onClick={() => select([])} aria-label="Quitter la sélection"><X/></button>
    </div>;
  }
  function cell(r:Skill,c:Metrics["columns"][number],name:string) {
    const n = byWeek.get(r.id)?.get(c.weekStart);
    const inherited = templateByWeek.get(r.id)?.get(c.weekStart);
    const local = data.template && (n !== inherited || !templateIds.has(r.id));
    const label = name+" · S"+c.number+" · "+(n == null ? "Non définie" : levels[n])+(data.template ? local ? " · Personnalisé" : " · Groupe" : "");
    if (data.readOnly || printing) return <span title={label}>{priority(n)}</span>;
    const single = {id:r.id,number:c.number};
    const active = selected.has(r.id+"|"+c.number);
    function keyboard(e:KeyboardEvent<HTMLButtonElement>) {
      const key = e.key;
      const button = e.currentTarget;
      if (key === "Enter") {
        e.preventDefault();
        select([single]);
        setPoint(button.getBoundingClientRect());
        open("Niveau de priorité");
        return;
      }
      if (/^[0-3]$/.test(key) || key === "Delete" || key === "Backspace") {
        e.preventDefault();
        apply(active ? valid : [single],key.length === 1 ? Number(key) : undefined);
        return;
      }
      if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(key)) return;
      e.preventDefault();
      const all = Array.from(button.closest("table")!.querySelectorAll<HTMLButtonElement>("button[data-week]"));
      const step = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : key === "ArrowUp" ? -columns.length : columns.length;
      const next = all[all.indexOf(button)+step];
      if (!next || (Math.abs(step) === 1 && next.dataset.row !== r.id && key !== "ArrowUp" && key !== "ArrowDown")) return;
      next.focus();
      const dest = {id:next.dataset.row!,number:Number(next.dataset.week)};
      if (!e.shiftKey || !keyboardAnchor.current) keyboardAnchor.current = e.shiftKey ? single : dest;
      select(e.shiftKey ? rectangle(keyboardAnchor.current,dest,visibleRows,columns) : [dest]);
    }
    return <button type="button" className={s.cell} disabled={pending} aria-label={label}
      title={label+" · "+c.start+" – "+c.end+" · Entrée pour les options · Maj + flèches pour étendre"}
      aria-pressed={active} data-week={c.number} data-row={r.id} data-custom={!!local} onKeyDown={keyboard}
      onPointerDown={e => {
        if (e.button || e.pointerType === "touch") return;
        keyboardAnchor.current = undefined;
        drag.current = e.shiftKey && heading ? heading : single;
        if (e.ctrlKey || e.metaKey) {
          drag.current = undefined;
          select(active ? valid.filter(c => !sameCell(c,single)) : [...valid,single]);
        } else select(rectangle(drag.current,single,visibleRows,columns));
      }}
      onPointerEnter={e => {
        if (drag.current && e.buttons === 1) select(rectangle(drag.current,single,visibleRows,columns));
      }}
      onClick={e => { if (!e.detail || e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === "touch") select([single]); }}
      onDoubleClick={e => {select([single]);setPoint(e.currentTarget.getBoundingClientRect());open("Niveau de priorité");}}>
      {priority(n)}
    </button>;
  }
  function choice(id:string,title:string) {
    return <label key={id}><input type="checkbox" checked={!prefs.hidden.includes(id)}
      onChange={() => preferences({hidden:toggle(prefs.hidden,id)})}/>{title}</label>;
  }
  function matrix(printOptions?:Options, chunk?:Metrics["columns"]) {
    return <AnnualBlock data={data} plan={plan} week={week.number} options={printOptions ? {...printOptions,printing:true} : prefs}
      skills={rows} columns={chunk ?? columns} cell={cell} edit={writable ? () => open("Priorités") : undefined}
      toolbar={printOptions ? undefined : toolbar}
      selectRow={writable && !printOptions ? id => select(columns.map(c => ({id,number:c.number}))) : undefined}
      prefill={writable ? source => open(source ? "Copier depuis un autre bloc" : "Préremplir le bloc") : undefined}
      toggle={key => preferences({collapsed:toggle(prefs.collapsed,key)})}/>;
  }
  function exportAll() {
    close();
    if (data.weeks === data.columns.length) { print("all"); return; }
    start(async () => {
      try {
        const all = await exportBlockWeeks(plan,block.id,data.revision);
        setComplete(all);
        print("all");
      } catch { fail("Export impossible. Vérifiez la version et les droits puis actualisez."); }
    });
  }
  const visible = printing === "all" ? complete ?? data.columns : columns;
  const summaries = [...new Set([block.objective,...(block.priorities ?? []),...linked.map(g => g.title)].map(t => t?.trim()).filter((t):t is string => !!t))];
  const current = prefs.today && weekRange(prefs.today,season.structure.weekStartsOn ?? 1);
  const inBlock = prefs.today >= data.start && prefs.today <= data.end;
  const currentWeek = weeks.find(w => prefs.today >= w.start && prefs.today <= w.end);
  const currentIndex = inBlock ? index : currentWeek ?
    blocks.findIndex(b => b.start <= prefs.today && b.end >= prefs.today) : -1;
  const partial = data.stale || data.total.partial || data.total.responses < data.total.participants || data.columns.some(c => c.plannedDays && c.plannedPool == null);
  const conflict = dirty && base !== data.revision;
  const sync = failure || offline || conflict ? "Erreur de synchronisation" : pending ? "Synchronisation en cours" :
    dirty ? "Modifications non enregistrées" : partial ? "Données partielles" : "Données synchronisées";
  return <div className={s.workspace} onClickCapture={e => {
    if ((e.target as Element).closest("a") && !leave()) {e.preventDefault(); e.stopPropagation();}
  }} onKeyDown={e => {
    if (panel || (e.target as Element).closest("input,textarea,select,[contenteditable=true]")) return;
    if ((e.ctrlKey || e.metaKey) && valid.length && writable) {
      if (e.key.toLowerCase() === "c") {e.preventDefault();duplicate();}
      if (e.key.toLowerCase() === "v") {e.preventDefault();paste();}
    }
    if (e.key.toLowerCase() === "z" && !e.shiftKey && (e.ctrlKey || e.metaKey) && dirty && writable) {e.preventDefault();undo();}
  }}>
    <div className={s.context} hidden={wide}>
      <SeasonView plan={plan} season={season} state={state} options={options} blockBusy={dirty || pending} beforeSwitch={leave}/>
    </div>
    <div className={s.page} data-wide={wide}>
    <div className={s.heading}>
      <h1>Planification du bloc</h1>
      <div className={s.selector}>
        <button aria-label="Bloc précédent" disabled={index <= 0} onClick={() => go(index-1)}><ChevronLeft/></button>
        <select aria-label="Bloc" value={block.id} onChange={e => go(blocks.findIndex(b => b.id === e.target.value))}>
          {blocks.map((b,i) => <option key={b.id} value={b.id}>Bloc {i+1} · {b.name}</option>)}
        </select>
        <button aria-label="Bloc suivant" disabled={index >= blocks.length-1} onClick={() => go(index+1)}><ChevronRight/></button>
      </div>
      <div className={s.actions}>
        <button className={s.wand} disabled={!writable} aria-haspopup="dialog" onClick={() => open("Préremplir le bloc")}><WandSparkles/>Préremplir le bloc</button>
        <button aria-haspopup="dialog" onClick={() => open("Exporter PDF")}><FileText/>Exporter PDF</button>
        <button aria-haspopup="dialog" onClick={() => open("Filtres")}><ListFilter/>Filtres{prefs.hidden.length ? " ("+prefs.hidden.length+")" : ""}</button>
        <button onClick={() => setWide(!wide)}>{wide ? <Minimize/> : <Maximize/>}{wide ? "Quitter" : "Vue étendue"}</button>
      </div>
    </div>
    <p className={s.dates}>{range(data)} · {data.weeks} semaine{data.weeks !== 1 && "s"}
      {data.readOnly ? " · Lecture seule" : plan.templateId ?
        data.inherited && !dirty ? " · Hérité du groupe" : " · Personnalisé" : plan.athleteId ? " · Brouillon individuel" : ""}
      {!data.readOnly && !plan.athleteId && " · Brouillon de groupe"}
      {current && <button className={s.current} title={currentIndex < 0 ? "Aucun bloc actif pour cette date" : "Accéder à la semaine en cours"} disabled={currentIndex < 0} onClick={() => {
        if (currentIndex !== index) go(currentIndex);
        else if (currentWeek && !data.columns.some(c => c.number === currentWeek.number)) go(index);
        else {
          preferences({period:"all"});
          requestAnimationFrame(() => document.querySelector('[data-current=true] a')?.scrollIntoView({block:"nearest",inline:"center"}));
        }
      }}><CalendarDays/>Semaine actuelle · {range(current,false)}{currentIndex !== index && " · Hors bloc"}</button>}</p>
    <div className={s.objective}>
      <b>Objectifs du bloc {summaries.length > 0 && <strong>{summaries.length}</strong>}</b>
      {summaries.slice(0,3).map(t => <span key={t} title={t}>{t}</span>)}
      <button onClick={() => open("Cibles du bloc")}><Target/>Voir les cibles</button>
      <button aria-label="Modifier les objectifs" onClick={() => open("Objectifs")}><Pencil/></button>
    </div>
    <div className={s.tools}>
      <button onClick={() => preferences({collapsed:[]})}><ChevronDown/>Tout ouvrir</button>
      <button onClick={() => preferences({collapsed:sectionKeys})}><ChevronUp/>Tout réduire</button>
      <button className={s.sync} aria-live="polite" title={"Lecture du "+new Date(data.checkedAt).toLocaleString("fr-CA",{timeZone:"America/Toronto"})+" · v"+data.revision}
        onClick={() => {
          const summary = document.getElementById("block-coverage");
          if (!summary?.parentElement?.hasAttribute("open")) summary?.click();
          summary?.focus();
          summary?.scrollIntoView({block:"nearest"});
        }}>
        {sync === "Données synchronisées" && <Check/>}{sync}<Info/>
      </button>
      {dirty && <><button onClick={undo} disabled={pending}><Undo2/>Annuler</button>
        <button className={s.save} disabled={pending || conflict} onClick={save}>{pending ? "Enregistrement…" : "Enregistrer"}</button></>}
      <button disabled={!writable} onClick={() => open("Priorités")}><SlidersHorizontal/>Modifier les priorités</button>
    </div>
    {conflict && !failure && <p role="alert">Version {base} en cours de modification · version {data.revision} disponible. Vos changements locaux sont conservés.</p>}
    {failure && <p role="alert">{failure} <button onClick={() => { if (leave()) location.reload(); }}>Actualiser</button></p>}
    <div className={s.live}>{matrix()}</div>
    {printing && <div className={s.print}>
      {Array.from({length:Math.ceil(visible.length/9)},(_,i) => <div key={i}>
        <h2 className={s.printTitle}>{plan.label} · {plan.name} · {block.name}</h2>
        <p>{range(data)} · {main} · {indicator}</p>
        {block.priorities?.length ? <p>{block.priorities.join(" · ")}</p> : null}
        {linked.map(g => <p key={g.id}>{g.title} · {g.indicator} · {g.due}</p>)}
        {matrix(printing === "all" ? {...initial,collapsed:[],compact:false,differences:true} : prefs,visible.slice(i*9,i*9+9))}
      </div>)}
    </div>}
    {message && !panel && <div className={s.toast} role="status">{message}{dirty && <button disabled={pending} onClick={undo}>Annuler</button>}</div>}

    {panel && <Drawer title={panel} point={point} close={close}>
      {panel === "Niveau de priorité" && picked && heading && <>
        <strong>{skillName(picked,data)} · S{heading.number}</strong>
        {levels.map((label,n) => <button key={label} aria-label={n+" · "+label} onClick={() => apply(valid,n)}>{priority(n)}{label}</button>)}
        <button onClick={() => apply(valid)}>– Non définie</button>
        <button onClick={previousWeek}>Copier la semaine précédente</button>
        <button onClick={() => {close();select(columns.map(c => ({id:picked.id,number:c.number})));}}>Sélectionner la ligne</button>
        {data.template && templateIds.has(picked.id) && <button onClick={() => commit(valid.map(c => ({
          ...c,value:templateByWeek.get(c.id)?.get(columns.find(w => w.number === c.number)!.weekStart)
        })),"Groupe rétabli")}>Rétablir le groupe</button>}
        <small>Maj + flèches pour étendre. Touches 0 à 3 pour saisir.</small>
      </>}
      {(panel === "Préremplir le bloc" || panel === "Copier depuis un autre bloc") && <fieldset disabled={!writable}>
        <BlockPrefill data={data} block={block} rows={rows} goals={goals} individual={!!plan.athleteId}
          linked={linked} copying={panel === "Copier depuis un autre bloc"} cancel={close}
          refresh={() => start(() => router.refresh())}
          library={() => open("Priorités")} apply={(next,goals,summary) => {
            const added = next.capabilities?.filter(r => !r.hidden && !rows.some(old => old.id === r.id));
            if (added?.length) showAdded(added);
            change({block:next,goals});
            close();
            notify("Bloc complété dans le brouillon · "+summary);
          }}/>
      </fieldset>}
      {panel === "Cibles du bloc" && <>
        {!summaries.length && <p>Aucun objectif lié à ce bloc.</p>}
        {block.objective && <p><b>{block.objective}</b> · {block.indicator}</p>}
        {block.priorities?.filter(Boolean).map((v,i) => <p key={i}>{v}</p>)}
        {linked.map(g => <article key={g.id}>
          <h3>{g.kind ? goalKinds[g.kind] : "Objectif annuel"} · {g.title}</h3>
          <p>{g.indicator} · {g.baseline ?? "—"} → {g.target} {g.unit} · {g.due}</p>
          <p>{data.common.some(item => item.id === g.id) ? "Objectif de groupe" : "Objectif individuel"} · {g.evidence} {g.evaluationId && " · Évaluation liée"}</p>
          {data.axes.filter(a => a.goalIds.includes(g.id)).map(a => <p key={a.id}>{a.name}</p>)}
        </article>)}
        <button onClick={() => open("Objectifs")}>Modifier les objectifs</button>
      </>}
      {panel === "Objectifs" && <fieldset disabled={!writable}><Objectives {...props} draft={draft} change={change} goal={goal} setGoal={setGoal}/></fieldset>}
      {panel === "Priorités" && <fieldset disabled={!writable}>
        <button onClick={() => open("Copier depuis un autre bloc")}>Copier depuis un autre bloc</button>
        <CapacityList data={data} rows={rows} update={changeRows} all={copy} setAll={v => {if (!history.length && !copy) setBase(data.revision); setCopy(v);}}
          reset={data.template ? () => {
            if (confirm("Rétablir toutes les capacités et priorités du groupe pour ce bloc ? Les personnalisations seront retirées du brouillon.")) {
              changeRows(startingSkills(data,data.template!));
            }
          } : undefined}/>
      </fieldset>}
      {(panel === "Objectifs" || panel === "Priorités") && <>
        <p>{data.readOnly ? "Plan verrouillé ou archivé." : plan.athleteId ? data.inherited ?
          "Modifier le bloc personnalise la structure de cet athlète." : "Plan individuel." :
          "Brouillon de groupe · Vérifiez les impacts et publiez depuis Saison."}</p>
        <button disabled={!!goal || !dirty || !writable || conflict} onClick={() => {close();save();}}>Enregistrer</button>
        <button onClick={close}>Retour au tableau</button>
        <Link href={planHref(plan,"season",week.number,block.id)}>Ouvrir la saison</Link>
      </>}
      {panel === "Filtres" && <>
        <label>Semaines<select value={prefs.period} onChange={e => preferences({period:e.target.value as Options["period"]})}>
          <option value="all">Toutes</option><option value="past">Écoulées</option><option value="future">En cours et à venir</option>
        </select></label>
        <label><input type="checkbox" checked={prefs.compact} onChange={() => preferences({compact:!prefs.compact})}/>Regrouper eau et sec</label>
        <label><input type="checkbox" checked={prefs.differences} onChange={() => preferences({differences:!prefs.differences})}/>Afficher les écarts</label>
        <h3>Sections visibles</h3>
        {sectionKeys.map(k => choice(k,sections[k]))}
        <h3>Capacités visibles</h3>
        {rows.filter(r => !r.hidden).map(r => choice("skill:"+r.id,skillName(r,data)))}
        <h3>Quantification</h3>
        {Object.entries(filters).filter(([id]) => id !== "mean" || !plan.athleteId).map(([id,title]) => choice(id,title))}
        <button onClick={() => preferences({...initial,today:prefs.today})}>Réinitialiser les filtres et sections</button>
        <button onClick={close}>Terminé</button>
      </>}
      {panel === "Exporter PDF" && <>
        <p>Dans la fenêtre d’impression, choisissez « Enregistrer au format PDF ».</p>
        {dirty && <p>Les modifications en attente figureront dans le document.</p>}
        <button disabled={pending || !columns.length} onClick={() => {close();print("view");}}>Vue actuelle</button>
        <button disabled={pending} onClick={exportAll}>Toutes les sections</button>
      </>}
    </Drawer>}
    </div>
  </div>;
}
