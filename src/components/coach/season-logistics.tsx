"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ChevronRight, Plus, SquarePen, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/toast-provider";
import { loadLogistics } from "@/app/coach/planification/constraint-actions";
import { saveSeason } from "@/app/coach/planification/season-actions";
import { emptyPreparation, trainingRows, equipmentList, type Preparation } from "@/lib/annual-plan/preparation";
import { planHref, type PlanOption } from "@/lib/annual-plan/navigation";
import { overlap, inside, type Period } from "@/lib/annual-plan/season";
import { range, date } from "./season-format";
import { todayAt } from "./season-summary";
import type { View } from "./season-timeline";
import type { Panel } from "./season-editor";
import { EventEditor, EventTable, type EventRow } from "./logistics-events";
import { Adaptations, ConstraintEditor, type EditRule } from "./logistics-constraints";
import { PreparationEditor } from "./logistics-preparation";
import css from "./season-logistics.module.css";

export type Logistics = Awaited<ReturnType<typeof loadLogistics>>;
export type EditorProps = {
  view: View; data: Logistics; prep: Preparation; period: Period; close: () => void;
  done: (message:string) => void;
};
export type Save = (next:Preparation, competitions?:string[], from?:string) => Promise<void>;
const days = ["Lundi","Mardi","Mercredi","Jeudi","Vendredi","Samedi","Dimanche"];
type Editor = { kind:"event"; event?:EventRow } | { kind:"rule"; edit?:EditRule; resource?:string } |
  { kind:"schedule"|"facilities"|"availability" };
type Props = { view:View; options:PlanOption[]; show:(p:Panel)=>void };

export function Sheet({ title,close,children }: { title:string;close:()=>void;children:ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog className={css.drawer} aria-label={title} ref={ref}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => {
      if (e.target === ref.current && e.clientX < ref.current!.getBoundingClientRect().left) close();
    }}>
    <div className={css.bar}><h2>{title}</h2>
      <button type="button" onClick={close} aria-label="Fermer"><X size={20}/></button></div>
    {children}
  </dialog>;
}

function finish(time:string,minutes:number) {
  const end = Number(time.slice(0,2))*60 + Number(time.slice(3)) + minutes;
  return String(Math.floor(end/60)).padStart(2,"0")+":"+String(end%60).padStart(2,"0");
}

export function SeasonLogistics({view,options,show}:Props) {
  const { plan,season,locked } = view;
  const { structure } = season;
  const prep = structure.preparation ?? emptyPreparation();
  const params = useSearchParams();
  const router = useRouter();
  const { notify } = useToast();
  const [pending,run] = useTransition();
  const [data,setData] = useState<Logistics>();
  const [editor,open] = useState<Editor>();
  const [error,report] = useState("");
  const [retry,reload] = useState(0);
  const [failed,fail] = useState(false);
  const selection = params.get("period") ?? "";
  const periods = [
    ...(structure.periods ?? []).map(p => ({...p,label:"Période · "+p.name})),
    ...season.blocks.flatMap((b,i) => [{...b,label:"Bloc "+(i+1)+" · "+b.name},
      ...b.phases.map(p => ({...p,label:"Phase · "+p.name}))])
  ];
  const period = periods.find(p => p.id === selection) ?? season.planned;
  const family = options.filter(p => p.groupId === plan.groupId &&
    (p.planId === (plan.templateId ?? plan.planId) || p.templateId === (plan.templateId ?? plan.planId)));
  const group = family.find(p => !p.athleteId);
  const suffix = selection ? "&period="+encodeURIComponent(selection) : "";
  const today = todayAt(season.checkedAt);
  const breaks = prep.breaks.filter(b => overlap(b,period));
  const schedule = prep.week.map(day => trainingRows(prep,day));
  const resources = new Set([...prep.facilities,...schedule.flatMap(rows => rows.flatMap(r => [
    ...(r.water ? ["Piscine"] : []),...(r.dry ? ["Entraînement à sec"] : []),...equipmentList(r.equipment)
  ])),...(data?.slots.flatMap(s => s.equipment ?? []) ?? [])]);
  const { groupId,planId } = plan;
  useEffect(() => {
    let active = true;
    loadLogistics({groupId,planId}).then(result => {
      if (!active) return;
      if (result.revision !== season.revision) return fail(true);
      setData(result);
    }).catch(() => { if (active) fail(true); });
    return () => { active=false; };
  },[groupId,planId,retry,season.revision]);
  function edit(next?:Editor) {
    report("");
    open(next);
  }
  function done(message:string) {
    edit();
    notify(message);
    setData(undefined);
    reload(n => n+1);
    router.refresh();
  }
  const save:Save = async (next,competitions,from) => {
    const response = await saveSeason({groupId,planId,requestId:crypto.randomUUID(),expected:season.revision,
      expectedPublication:season.publications[0]?.revision ?? null,structure:{...structure,preparation:next},
      competitions, applyScheduleFrom:from});
    if ("error" in response) throw new Error(response.error);
    done("Modifications enregistrées dans le plan");
  };
  function submit(work:()=>Promise<void>) {
    report("");
    run(async () => {
      try { await work(); }
      catch (e) { report(e instanceof Error ? e.message : "Enregistrement impossible. Réessayez."); }
    });
  }
  const actions = [
    ["event","Compétition ou événement"],["rule","Contrainte"],
    ["availability","Disponibilité"],["facilities","Installation ou ressource"]
  ] as const;
  const props = data && {view,data,period,prep,close:()=>edit(),done,save};
  const pencil = (kind:"schedule"|"facilities",label:string) =>
    <button disabled={locked || !data} aria-label={"Modifier "+label} onClick={()=>edit({kind})}><SquarePen size={18}/></button>;
  const extras = data?.persons.filter(p => p.absences.some(d => inside(d,period)));
  return <div className={css.page}>
    <div className={css.bar}><h2>Logistique</h2>
      <details className={css.add} onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open=false;
      }} onKeyDown={e => {
        if (e.key === "Escape") {
          e.currentTarget.open=false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}>
        <summary><Plus size={17}/>Ajouter</summary>
        <div>{actions.map(([kind,label]) => <button key={kind} disabled={locked || !data}
          onClick={e=>{
            e.currentTarget.closest("details")!.open=false;
            edit({kind});
          }}>{label}</button>)}</div>
      </details>
    </div>
    <div className={css.filters}>
      <select aria-label="Période" value={selection} onChange={e => {
        const url=new URL(location.href);
        if (e.target.value) url.searchParams.set("period",e.target.value);
        else url.searchParams.delete("period");
        window.history.pushState(null,"",url);
      }}>
        <option value="">Toute la saison</option>
        {periods.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
      {group && family.length > 1 && <select aria-label="Athlète" value={planId} disabled={pending}
        onChange={e=>{
          const target=family.find(p=>p.planId===e.target.value)!;
          run(()=>router.push(planHref(target,"season",view.state.week.number)+"&section=logistics"+suffix,{scroll:false}));
        }}>
        <option value={group.planId}>Tous les athlètes</option>
        {family.filter(p=>p.athleteId).map(p=><option key={p.planId} value={p.planId}>{p.label}</option>)}
      </select>}
    </div>
    {failed ? <p role="alert">Données indisponibles ou version modifiée. <button onClick={()=>{
      fail(false);reload(n=>n+1);router.refresh();
    }}>Actualiser</button></p> : !data ? <p role="status">Chargement du calendrier et des contraintes…</p> : <>
      <EventTable view={view} data={data} period={period} prep={prep} edit={event=>edit({kind:"event",event})}/>
      <Adaptations view={view} data={data} period={period} breaks={breaks}
        edit={item=>edit({kind:"rule",edit:item})} availability={()=>edit({kind:"availability"})}
        href={planHref(plan,"season",view.state.week.number)+"&section=load"+suffix}/>
    </>}
    <div className={css.pair}>
      <section className={css.card}>
        <div className={css.bar}><h3>Horaire type</h3>{pencil("schedule","l’horaire type")}</div>
        <table><tbody>{schedule.map((rows,i)=><tr key={i}><th>{days[i]}</th><td>
          {rows.map((r,j)=><div key={j}>{r.start} – {finish(r.start,r.water+r.dry)}
            <small> · {r.dry+r.water} min · {[r.dry && r.dry+" à sec",r.water && r.water+" piscine"].filter(Boolean).join(" / ")}</small></div>)}
          {!rows.length && (prep.week[i].rest ? "Repos" : "—")}</td></tr>)}</tbody></table>
      </section>
      <section className={css.card}>
        <div className={css.bar}><h3>Installations et ressources</h3>{pencil("facilities","les installations et ressources")}</div>
        {resources.size ? <table><tbody>{Array.from(resources,resource=>{
          const hours = schedule.flatMap((rows,i)=>rows.flatMap(r=>
            (equipmentList(r.equipment).includes(resource) || (resource==="Piscine" && r.water) ||
            (resource==="Entraînement à sec" && r.dry)) ? [days[i].slice(0,3)+". "+r.start] : []));
          const restrictions=data?.persons.flatMap(p=>p.rules.filter(({rule})=>overlap(rule,period) &&
            (rule.equipment===resource || rule.area===resource)).map(({rule})=>range(rule,false)));
          return <tr key={resource}><th>{resource}</th><td>{hours.join(", ") || "Selon disponibilité"}
            {!!restrictions?.length && <div>Restriction · {[...new Set(restrictions)].join(", ")}</div>}</td></tr>;
        })}</tbody></table> : <p>Aucune ressource configurée.</p>}
      </section>
    </div>
    {(!!breaks.length || !!extras?.length) && <details className={css.card}>
      <summary><ChevronRight size={18}/>Autres disponibilités</summary>
      {breaks.map((b,i)=><p key={i}>{b.name} · {range(b)} · {b.reduced ? b.reduced.dry+" min à sec et "+b.reduced.water+" min en piscine" : "Interruption"}</p>)}
      {extras?.map(p=><p key={p.planId}>Absences constatées · {p.label} · {p.absences.filter(d=>inside(d,period)).map(d=>date(d,false)).join(", ")}</p>)}
    </details>}
    {editor && props && <Sheet title={editor.kind==="event" ? "Compétition ou événement" :
      editor.kind==="rule" ? "Contrainte et adaptation" : editor.kind==="schedule" ? "Horaire type" :
      editor.kind==="facilities" ? "Installations et ressources" : "Disponibilités"} close={()=>{if (!pending) edit();}}>
      <fieldset disabled={pending || (locked && editor.kind!=="event")}>
        {editor.kind==="event" ? <EventEditor {...props} event={editor.event} submit={submit} show={show}/> :
          editor.kind==="rule" ? <ConstraintEditor {...props} edit={editor.edit} resource={editor.resource}/> :
          <PreparationEditor {...props} mode={editor.kind} submit={submit} today={today}
            restrict={resource=>edit({kind:"rule",resource})} resources={[...resources]}/>}
      </fieldset>
      {pending && <p role="status">Enregistrement…</p>}
      {error && <p role="alert">{error}</p>}
    </Sheet>}
  </div>;
}
