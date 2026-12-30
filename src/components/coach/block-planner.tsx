"use client";

import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText, ListFilter, Maximize, Minimize, Pencil, SlidersHorizontal, Undo2, X } from "lucide-react";
import Link from "@/components/ui/app-link";
import { planHref, tabs, type Navigation, type PlanOption, type Tab } from "@/lib/annual-plan/navigation";
import { toMontrealDateInputValue } from "@/lib/timezone";
import { exportBlockWeeks, saveSeason } from "@/app/coach/planification/season-actions";
import { Picker } from "./annual-season";
import { FormGoal } from "./season-editor";
import { range, goalKinds } from "./season-format";
import { AnnualBlock, levels, priority, sections, sectionKeys, skillName, type Metrics, type Block, type Options, type Skill } from "./annual-block";
import annual from "./annual-season.module.css";
import s from "./annual-block.module.css";

type Props = { plan:PlanOption; data:Metrics; state:Navigation; options:PlanOption[] };
type Draft = { block:Block; goals:Metrics["personal"] };
type Selection = { id:string; start:number; end:number };
type Panel = "Objectifs" | "Priorités" | "Filtres" | "Exporter PDF" | "Niveau de priorité";
const areas = { technical:"Technique", physical:"Physique", mental:"Mental", tactical:"Tactique" };
const filters = { published:"Plongeons planifiés", adjusted:"Plongeons ajustés", actual:"Plongeons réalisés",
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

function startingSkills(data:Metrics, block:Block) {
  if (block.capabilities) return block.capabilities;
  return data.axes.filter(a => a.cells.some(c => c.id === block.id)).map(a => ({
    id:a.id, axisId:a.id, area:a.kind, levels:[]
  } satisfies Skill));
}

function CapacityList({ data, rows, update, reset, all, setAll }: {
  data:Metrics; rows:Skill[]; update:(next:Skill[])=>void; reset?:()=>void; all:boolean; setAll:(v:boolean)=>void;
}) {
  const [name,setName] = useState("");
  const [area,setArea] = useState<Skill["area"]>("technical");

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
      update([...rows,{id:crypto.randomUUID(),area,label:name.trim(),levels:[]}]);
      setName("");
    }}>
      <input aria-label="Nouvelle capacité" maxLength={200} placeholder="Libellé" required value={name} onChange={e => setName(e.target.value)}/>
      {category(area,setArea)}<button disabled={!name.trim()}>Ajouter</button>
    </form>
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
  const { plan,data,state,options } = props;
  const router = useRouter();
  const { blocks,week,weeks } = state;
  const index = blocks.findIndex(b => b.id === data.id);
  const owner = new Map<string,PlanOption>();
  for (const p of [plan,...options.filter(p => p.start === plan.start && p.end === plan.end),...options])
    if (!owner.has(p.groupId+":"+p.athleteId)) owner.set(p.groupId+":"+p.athleteId,p);
  const seasons = options.filter(p => p.groupId === plan.groupId && p.athleteId === plan.athleteId);
  const storageKey = "annual:block:"+plan.planId;
  const [prefs,setPrefs] = useState(initial);
  const [wide,setWide] = useState(false);
  const [panel,open] = useState<Panel>();
  const [point,setPoint] = useState<DOMRect>();
  const [goal,setGoal] = useState<Metrics["personal"][number]>();
  const [selection,select] = useState<Selection>();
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
  const rows:Skill[] = startingSkills(data,block);
  const byWeek = new Map(rows.map(r => [r.id,new Map(r.levels.map(l => [l.week,l.value]))]));
  const templateByWeek = new Map(data.template?.capabilities?.map(r => [r.id,new Map(r.levels.map(l => [l.week,l.value]))]));
  const templateIds = new Set(data.template ? startingSkills(data,data.template).map(r => r.id) : []);
  const columns = data.columns.filter(c => prefs.period === "all" ||
    (prefs.period === "past" ? c.end < prefs.today : c.start >= prefs.today));
  const linked = [...goals,...(plan.athleteId ? data.common : [])].filter(g => g.blockId === block.id || block.goalIds?.includes(g.id) ||
    data.axes.some(a => a.goalIds.includes(g.id) && a.cells.some(c => c.id === block.id)));
  const main = block.objective || linked[0]?.title || data.goals[0]?.title || data.priorities[0];
  const indicator = block.indicator || linked.find(g => g.indicator)?.indicator || data.goals.find(g => g.indicator)?.indicator;
  const firstColumn = columns[0]?.number;
  const lastColumn = columns.at(-1)?.number;
  const writable = !data.readOnly && !pending;
  const base = useRef(data.revision);
  useEffect(() => {
    let stored:Partial<Options> = {};
    try { stored = JSON.parse(localStorage.getItem(storageKey) || "null"); } catch {}
    const today = toMontrealDateInputValue();
    const frame = requestAnimationFrame(() => setPrefs({...initial,...stored,today}));
    return () => cancelAnimationFrame(frame);
  },[storageKey]);
  useEffect(() => {
    if (!dirty) return;
    const warning = (e:BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload",warning);
    return () => window.removeEventListener("beforeunload",warning);
  },[dirty]);
  useEffect(() => {
    const escape = (e:globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || panel) return;
      if (selection) select(undefined);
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
    select(undefined);
    try { localStorage.setItem(storageKey,JSON.stringify(next)); } catch { notify("Préférences conservées pour cette visite."); }
  }
  function change(next:Draft) {
    if (!writable) return;
    if (!history.length && !copy) base.current = data.revision;
    setHistory(h => [...h.slice(-39),next]);
    fail("");
    notify("");
  }
  function undo() {
    if (copy) { setCopy(false); notify("Copie annulée"); return; }
    setHistory(h => h.slice(0,-1));
    notify("Modification annulée");
  }
  function changeRows(capabilities:Skill[]) {
    change({...draft,block:{...block,capabilities}});
  }
  function save() {
    if (!writable || !dirty) return;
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
          expected:base.current,blockPlan,goals:goals === origin.goals ? undefined : goals });
        if ("error" in result) { fail(result.error); return; }
        setCopy(false);
        setHistory([]);
        base.current = result.saved.revision;
        fail("");
        notify("Brouillon enregistré");
        router.refresh();
      } catch { fail("Enregistrement interrompu. Vérifiez la connexion et réessayez."); }
    });
  }
  function leave() {
    return !pending && (!dirty || confirm("Quitter le bloc et abandonner les modifications en attente ?"));
  }
  function navigate(id:string) {
    const target = options.find(p => p.planId === id);
    if (target && target !== plan && leave()) router.push(planHref(target,"block",week.number,block.id),{scroll:false});
  }
  function go(i:number) {
    const next = blocks[i];
    if (next && leave()) router.push(planHref(plan,"block",weeks.find(w => w.end >= next.start)?.number,next.id),{scroll:false});
  }
  function close() {
    if (goal && !confirm("Fermer sans valider la fiche de l’objectif ?")) return;
    setGoal(undefined);
    open(undefined);
    setPoint(undefined);
    select(undefined);
  }
  function apply(target:Selection, value?:number) {
    const start = Math.min(target.start,target.end);
    const end = Math.max(target.start,target.end);
    const dates = new Set(columns.filter(c => c.number >= start && c.number <= end).map(c => c.weekStart));
    changeRows(rows.map(r => {
      if (r.id !== target.id) return r;
      const levels = r.levels.filter(l => !dates.has(l.week));
      if (value !== undefined) for (const week of dates) levels.push({week,value});
      return {...r,levels:levels.sort((a,b) => a.week.localeCompare(b.week))};
    }));
    close();
    select(undefined);
    notify("Priorité modifiée · en attente");
  }
  function cell(r:Skill,c:Metrics["columns"][number],name:string) {
    const n = byWeek.get(r.id)?.get(c.weekStart);
    const inherited = templateByWeek.get(r.id)?.get(c.weekStart);
    const local = data.template && (n !== inherited || !templateIds.has(r.id));
    const label = name+" · S"+c.number+" · "+(n == null ? "Non défini" : levels[n])+(data.template ? local ? " · Personnalisé" : " · Groupe" : "");
    if (data.readOnly || printing) return priority(n);
    const single:Selection = { id:r.id,start:c.number,end:c.number };
    const selected = selection?.id === r.id && c.number >= Math.min(selection.start,selection.end) && c.number <= Math.max(selection.start,selection.end);
    const target:Selection = selected ? selection : single;
    const tooltip = [label, c.start+" – "+c.end, "0–3 · Maj + flèches pour une plage"].join("\n");
    function activate(el:HTMLButtonElement,range:boolean) {
      if (range && selection && selection.id === r.id) {
        select({...selection,end:c.number});
        return;
      }
      setPoint(el.getBoundingClientRect());
      select(target);
      open("Niveau de priorité");
    }
    function keyboard(e:KeyboardEvent<HTMLButtonElement>) {
      const key = e.key;
      if (/^[0-3]$/.test(key) || key === "Delete" || key === "Backspace") {
        e.preventDefault();
        apply(target,key.length === 1 ? Number(key) : undefined);
        return;
      }
      if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(key)) return;
      e.preventDefault();
      const button = e.currentTarget;
      const all = Array.from(button.closest("table")!.querySelectorAll<HTMLButtonElement>("button[data-week]"));
      const step = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : key === "ArrowUp" ? -columns.length : columns.length;
      const next = all[all.indexOf(button)+step];
      if (!next || (Math.abs(step) === 1 && next.dataset.row !== r.id && key !== "ArrowUp" && key !== "ArrowDown")) return;
      next.focus();
      select(e.shiftKey && next.dataset.row === r.id ? {...target,end:Number(next.dataset.week)} : undefined);
    }
    return <button type="button" aria-haspopup="dialog" className={s.cell} disabled={pending} aria-label={label} title={tooltip} aria-pressed={!!selected} data-week={c.number}
      data-row={r.id} data-custom={!!local} onKeyDown={keyboard} onClick={e => activate(e.currentTarget,e.shiftKey)}>{priority(n)}</button>;
  }
  const picked = rows.find(r => r.id === selection?.id);
  function choice(id:string,title:string) {
    return <label key={id}><input type="checkbox" checked={!prefs.hidden.includes(id)}
      onChange={() => preferences({hidden:toggle(prefs.hidden,id)})}/>{title}</label>;
  }
  function matrix(printOptions?:Options, chunk?:Metrics["columns"]) {
    return <AnnualBlock data={data} plan={plan} week={week.number} options={printOptions ? {...printOptions,printing:true} : prefs}
      skills={rows} columns={chunk ?? columns} cell={cell} edit={writable ? () => open("Priorités") : undefined}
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
  return <div className={s.page} data-wide={wide} onClickCapture={e => {
    if ((e.target as Element).closest("a") && !leave()) {e.preventDefault(); e.stopPropagation();}
  }} onKeyDown={e => {
    if (e.key === "z" && (e.ctrlKey || e.metaKey) && history.length && !panel && writable) {e.preventDefault();undo();}
  }}>
    <header className={annual.season+" "+annual.header}>
      <Picker label="Athlète ou groupe" value={plan.label} active={plan.planId} avatar={plan.label.trim().split(/\s+/).slice(0,2).map(w => w[0]).join("")}
        entries={Array.from(owner.values(),p => ({id:p.planId,text:p.label,type:p.athleteId ? "Athlète" : "Groupe"}))} pick={navigate}/>
      <Picker label="Saison" value={plan.name} active={plan.planId} entries={seasons.map(p => ({id:p.planId,text:p.name+" · "+range(p)}))} pick={navigate}/>
      <nav className={annual.tabs} aria-label="Vues du plan annuel">
        {Object.entries(tabs).map(([id,title]) => <Link key={id} href={planHref(plan,id as Tab,week.number,block.id)}
          aria-current={id === "block" ? "page" : undefined}>{title}</Link>)}
      </nav>
    </header>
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
        <button aria-haspopup="dialog" onClick={() => open("Exporter PDF")}><FileText/>Exporter PDF</button>
        <button aria-haspopup="dialog" onClick={() => open("Filtres")}><ListFilter/>Filtres{prefs.hidden.length ? " ("+prefs.hidden.length+")" : ""}</button>
        <button onClick={() => setWide(!wide)}>{wide ? <Minimize/> : <Maximize/>}{wide ? "Quitter" : "Vue étendue"}</button>
      </div>
    </div>
    <p className={s.dates}>{range(data)} · {data.weeks} semaine{data.weeks !== 1 && "s"}
      {pending ? " · Traitement en cours…" : data.readOnly ? " · Lecture seule" : plan.templateId ? data.inherited && !dirty ? " · Hérité du groupe" : " · Personnalisé" : !plan.athleteId ? " · Brouillon de groupe" : ""}
      {dirty && " · Modifications non enregistrées"}</p>
    <div className={s.objective}>
      <b>Objectif principal</b><span title={main}>{main || "À définir"}</span>
      <span title={indicator || "Aucun indicateur associé"}><b>Indicateur</b> · {indicator || "—"}</span>
      <button aria-label="Consulter ou modifier les objectifs" onClick={() => open("Objectifs")}><Pencil/></button>
    </div>
    <div className={s.tools}>
      <button onClick={() => preferences({collapsed:[]})}><ChevronDown/>Tout ouvrir</button>
      <button onClick={() => preferences({collapsed:sectionKeys})}><ChevronUp/>Tout réduire</button>
      {dirty && <><button onClick={undo} disabled={pending}><Undo2/>Annuler</button>
        <button className={s.save} disabled={pending} onClick={save}>{pending ? "Enregistrement…" : "Enregistrer"}</button></>}
      <button disabled={!writable} onClick={() => open("Priorités")}><SlidersHorizontal/>Modifier les priorités</button>
    </div>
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
      {panel === "Niveau de priorité" && picked && selection && <>
        <strong>{skillName(picked,data)}</strong>
        {selection.start !== selection.end && <p>S{Math.min(selection.start,selection.end)} à S{Math.max(selection.start,selection.end)}</p>}
        {levels.map((label,n) => <button key={label} aria-label={n+" · "+label} onClick={() => apply(selection,n)}>{priority(n)}{label}</button>)}
        <button onClick={() => apply(selection)}>– Non défini</button>
        {selection.start === selection.end && <div className={s.pair}>
          {[-1,1].map(step => {
            const number = selection.start+step;
            const source = columns.find(c => c.number === selection.start);
            const level = source && byWeek.get(picked.id)?.get(source.weekStart);
            return <button key={step} disabled={level === undefined || !firstColumn || !lastColumn || number < firstColumn || number > lastColumn}
              onClick={() => apply({id:picked.id,start:number,end:number},level)}>
              {step < 0 ? "← Copier" : "Copier →"}
            </button>;
          })}
        </div>}
        {data.template && templateIds.has(picked.id) && <button onClick={() => {
          const model = data.template?.capabilities?.find(a => a.id === picked.id);
          const dates = new Set(columns.filter(c => c.number >= Math.min(selection.start,selection.end) && c.number <= Math.max(selection.start,selection.end)).map(c => c.weekStart));
          changeRows(rows.map(r => r !== picked ? r : {...r,levels:[...r.levels.filter(l => !dates.has(l.week)),...model?.levels.filter(l => dates.has(l.week)) ?? []]}));
          close();
          select(undefined);
        }}>Rétablir le groupe</button>}
        <div className={s.pair}>
          {(["start","end"] as const).map(key => <label key={key}>{key === "start" ? "De" : "À"}
            <select value={selection[key]} onChange={e => select({...selection,[key]:Number(e.target.value)})}>
              {columns.map(c => <option key={c.number} value={c.number}>S{c.number}</option>)}
            </select>
          </label>)}
        </div>
        <small>Maj + flèches pour étendre. Touches 0 à 3 pour saisir.</small>
      </>}
      {panel === "Objectifs" && <fieldset disabled={!writable}><Objectives {...props} draft={draft} change={change} goal={goal} setGoal={setGoal}/></fieldset>}
      {panel === "Priorités" && <fieldset disabled={!writable}>
        <CapacityList data={data} rows={rows} update={changeRows} all={copy} setAll={v => {if (!history.length && !copy) base.current = data.revision; setCopy(v);}}
          reset={data.template ? () => changeRows(startingSkills(data,data.template!)) : undefined}/>
      </fieldset>}
      {(panel === "Objectifs" || panel === "Priorités") && <>
        <p>{data.readOnly ? "Plan verrouillé ou archivé." : plan.athleteId ? data.inherited ?
          "Modifier le bloc personnalise la structure de cet athlète." : "Plan individuel." :
          "Brouillon de groupe · Vérifiez les impacts et publiez depuis Saison."}</p>
        <button disabled={!!goal || !dirty || !writable} onClick={() => {close();save();}}>Enregistrer</button>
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
        {Object.entries(filters).map(([id,title]) => choice(id,title))}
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
  </div>;
}
