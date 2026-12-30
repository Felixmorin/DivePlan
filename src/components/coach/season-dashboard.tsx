import { available, totals } from "@/lib/annual-plan/preparation";
import { useState, type ReactNode } from "react";
import { Activity, ArrowRight, BarChart3, CalendarDays, ClipboardList, ExternalLink, Layers, Target, TriangleAlert, Trophy, Truck } from "lucide-react";
import Link from "@/components/ui/app-link";
import { planHref } from "@/lib/annual-plan/navigation";
import { inside, type SeasonBlock } from "@/lib/annual-plan/season";
import type { Panel } from "./season-editor";
import { meetHref, type View } from "./season-timeline";
import { date, number, range } from "./season-format";
import { todayAt } from "./season-summary";
import css from "./season-dashboard.module.css";

const tabs = [
  ["Vue annuelle",CalendarDays],["Développement",BarChart3],["Charge",Activity],
  ["Logistique",Truck],["Bilans",ClipboardList]
] as const;

type Props = { view:View; show:(p:Panel)=>void };
function objectives({ season }:View, block?:SeasonBlock) {
  return season.goals.filter(g => g.status !== "CANCELLED" && (block ?
    block.goalIds?.includes(g.id) || g.blockId === block.id || (!g.blockId && g.week && block.weeks.some(n => season.weekly.find(w => w.number === n)?.key === g.week)) :
    g.status !== "ACHIEVED")).sort((a,b) => (a.priority ?? "Z").localeCompare(b.priority ?? "Z") || a.due.localeCompare(b.due));
}
function blockName(view:View,block:SeasonBlock) {
  if (/^M\d+\b/i.test(block.name)) return block.name;
  return "M"+(view.season.blocks.indexOf(block)+1)+" – "+block.name;
}
function duration(start:string,end:string) {
  const n = (Date.parse(end)-Date.parse(start))/86400000+1;
  return n%7 ? n+" jour"+(n>1?"s":"") : n/7+" semaine"+(n>7?"s":"");
}
export function DashboardHeader({view,show,tab,select}:{tab:number;select:(i:number)=>void} & Props) {
  const { season } = view;
  const today = todayAt(season.checkedAt);
  const block = season.blocks.find(b => inside(today,b));
  const next = season.meets.find(m => m.type !== "CAMP" && m.date >= today);
  const goals = objectives(view);
  const subtitle = goals.slice(0,3).map(g => g.title).join(" · ");
  return <>
    <nav className={css.nav} aria-label="Sections de la saison">
      {tabs.map(([name,Icon],i) => <button key={name} aria-current={tab === i ? "page" : undefined}
        onClick={() => select(i)}><Icon/>{name}</button>)}
    </nav>
    {tab !== 1 && <div className={css.summary}>
      <button onClick={() => show({kind:"edit",blockId:block?.id})}><Layers/><span>
        <small>Bloc en cours</small><b>{block ? blockName(view,block) : "Aucun bloc en cours"}</b>
        {block ? range(block,false)+" ("+duration(block.start,block.end)+")" : "Consulter les blocs"}</span></button>
      {next ? <Link href={meetHref(view,next)}><Trophy/><span>
        <small>Prochaine compétition</small><b>{next.title}</b>
        {range({start:next.date,end:next.end || next.date},false)} · {next.priority ? "Priorité "+next.priority : "Priorité à définir"}
      </span></Link> : <div><Trophy/><span><small>Prochaine compétition</small><b>Aucune à venir</b></span></div>}
      <button onClick={() => select(1)}><Target/><span>
        <small>Objectifs actifs</small><b>{goals.length} objectif{goals.length !== 1 && "s"}</b>
        <span title={subtitle}>{subtitle || "Voir le développement"}</span></span></button>
    </div>}
  </>;
}

export function SelectedBlock({view,block,show,selection,children}:{block:SeasonBlock;selection?:Panel;children:ReactNode} & Props) {
  const [managing, setManaging] = useState(false);
  const goals = objectives(view,block);
  const phase = block.phases.find(p => p.id === selection?.phaseId);
  const selected = phase ?? block;
  const achieved = goals.filter(g => g.status === "ACHIEVED").length;
  return <>
    <div className={css.selected} aria-live="polite">
      <div><small>{phase ? "Sous-phase sélectionnée" : "Bloc sélectionné"}</small>
        <b>{phase?.name ?? blockName(view,block)}</b>
        {range(selected,false)} ({duration(selected.start,selected.end)})</div>
      <div><Target/><b>Objectifs du bloc ({goals.length})</b>
        {achieved > 0 && <span>{achieved} atteint{achieved > 1 && "s"}</span>}
        {goals.slice(0,3).map(g => <button key={g.id} onClick={() => show({kind:"goals",goalId:g.id})}>
          {g.title} · {number.format(g.target)} {g.unit}</button>)}
        {!goals.length && <button onClick={() => show({kind:"edit",blockId:block.id})}>{block.objective || "Aucun objectif associé"}</button>}
      </div>
      <div>
        <button onClick={() => show({kind:"edit",blockId:block.id,phaseId:phase?.id})}>{view.locked ? "Consulter" : "Modifier"}</button>
        <button type="button" aria-expanded={managing} onClick={() => setManaging(!managing)}>
          {managing ? "Fermer les détails" : "Gérer les blocs"}
        </button>
        <Link href={planHref(view.plan,"week",selected.weeks[0],block.id)}>Voir les semaines</Link>
        <Link href={planHref(view.plan,"block",selected.weeks[0],block.id)}><ExternalLink/>Ouvrir le bloc</Link>
      </div>
    </div>
    {managing && children}
  </>;
}

export function Checks({view,show,blocked,review,unavailable}:Props & { blocked:boolean; review:()=>void; unavailable:boolean }) {
  const {season} = view;
  const [expanded,expand] = useState(false);
  const today = todayAt(season.checkedAt);
  const alerts:{category:string;description:string;panel:Panel}[] = [];
  const preparation = season.structure.preparation;
  const capacity = preparation && totals(preparation.week).minutes ? preparation : undefined;
  const planned = new Set(season.plannedWeeks);
  const targets = new Map(season.volumeTargets.map(item => [item.week,item]));
  for (const w of season.weekly) {
    if (w.current.dives == null && w.current.sessions !== 0 && (targets.has(w.key) || !planned.has(w.key)))
      alerts.push({category:"Volume",description:"S"+w.number+" · Volume de plongeons à renseigner pour la semaine du "+date(w.start)+".",
        panel:{kind:"week",week:w.key}});
    const target = targets.get(w.key);
    const sessions = season.sessions.filter(s => inside(s.date,w));
    const count = sessions.length;
    if (capacity && count) {
      let minutes = 0;
      for (let day = Date.parse(w.start); day <= Date.parse(w.end); day += 86400000) {
        const { water,dry } = available(capacity,new Date(day).toISOString().slice(0,10));
        minutes += water + dry;
      }
      const booked = sessions.reduce((sum,s) => sum + s.duration,0);
      if (booked > minutes) alerts.push({category:"Disponibilité",
        description:"S"+w.number+" · "+number.format(booked/60)+" h prévues pour "+number.format(minutes/60)+" h disponibles.",
        panel:{kind:"week",week:w.key}});
    }
    if (target?.sessions != null && count > target.sessions)
      alerts.push({category:"Planification",description:"S"+w.number+" · "+count+" séances inscrites pour une cible de "+target.sessions+".",
        panel:{kind:"week",week:w.key}});
  }
  for (const b of season.blocks) {
    if (!b.objective && !objectives(view,b).length)
      alerts.push({category:"Objectifs",description:b.name+" · Aucun objectif associé.",panel:{kind:"edit",blockId:b.id}});
  }
  for (const m of season.meets) {
    if (m.type !== "CAMP" && !m.priority) alerts.push({category:"Compétition",description:m.title+" · Priorité à définir.",
      panel:{kind:"competition",meetId:m.id}});
  }
  for (const g of objectives(view)) {
    if (!g.indicator && !g.measurementSource && g.due < today) {
      alerts.push({category:"Échéance",description:g.title+" · Échéance dépassée, mesure à préciser.",
        panel:{kind:"goals",goalId:g.id}});
    }
  }
  if (season.missing) alerts.push({category:"Séances",description:season.missing+" liaison(s) indisponible(s).",panel:{kind:"tracking"}});
  if (!alerts.length && !blocked) return null;
  return <section className={css.alerts}>
    <h2><TriangleAlert/>À vérifier ({alerts.length + Number(blocked)})</h2>
    <div>
      {blocked && <button className={css.blocking} disabled={unavailable} onClick={review}>
        <span>Publication</span>Le dernier aperçu signale des conflits à résoudre.<small>Bloquant</small><u>Réexaminer</u>
      </button>}
      {alerts.slice(0,expanded ? alerts.length : 2).map((item,i) =>
        <button key={i} onClick={() => show(item.panel)}>
          <span>{item.category}</span>{item.description}<small>Conseil</small><u>Vérifier</u>
        </button>)}
      {alerts.length > 2 && <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
        {expanded ? "Réduire" : "Afficher les "+(alerts.length-2)+" autres points"}</button>}</div>
  </section>;
}

export function Reports({view,show}:Props) {
  return <div className={css.reports}>
    <button onClick={() => show({kind:"tracking"})}>Suivi de la saison <ArrowRight/></button>
    {view.season.blocks.map(b => <Link key={b.id} href={planHref(view.plan,"block",b.weeks[0],b.id)}>
      {blockName(view,b)} · {range(b,false)}<ArrowRight/></Link>)}
  </div>;
}
