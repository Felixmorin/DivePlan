import { toMontrealDateInputValue } from "@/lib/timezone";
import { useState } from "react";
import { Target, ChartNoAxesCombined, Plus, CircleCheck, Circle, Layers, Trophy } from "lucide-react";
import { date, labels, number } from "./season-format";
import { meetHref, type View } from "./season-timeline";
import type { Panel } from "./season-editor";
import Link from "@/components/ui/app-link";
import styles from "./annual-season.module.css";

export function todayAt(timestamp:string) {
  return toMontrealDateInputValue(new Date(timestamp));
}

export function Highlights({ view }: { view:View }) {
  const { season } = view;
  const today = todayAt(season.checkedAt);
  const block = season.blocks.find(b => b.start <= today && today <= b.end);
  const next = season.meets.find(e => e.date >= today);
  const main = season.meets.find(e => e.priority === "A");
  function event(meet:typeof next, countdown=false) {
    if (!meet) return countdown ? "Aucune compétition à venir" : "Aucune priorité A définie";
    const days = (Date.parse(meet.date)-Date.parse(today))/86400000;
    const time = days >= 14 ? "dans " + Math.ceil(days/7) + " semaines" :
      days > 1 ? "dans " + days + " jours" : days ? "demain" : "aujourd’hui";
    return <Link href={meetHref(view,meet)} title={meet.title}>
      {meet.priority && <i data-priority={meet.priority}><span>{meet.priority}</span></i>}
      <b>{meet.title}</b> · {countdown ? time : date(meet.date,false)}
    </Link>;
  }
  return <div className={styles.summary}>
    <div><Layers/><div><small>Bloc en cours</small><b>{block?.name ?? "Hors bloc"}</b>
      {block && <progress aria-label="Progression du bloc" max={Date.parse(block.end)-Date.parse(block.start)+86400000}
        value={Date.parse(today)-Date.parse(block.start)+86400000}/>}</div></div>
    <div><Trophy/><div><small>Prochaine compétition</small>{event(next,true)}</div></div>
    <div><Target/><div><small>Objectif principal</small>{event(main)}</div></div>
  </div>;
}

function Trend({ series }: { series:number[] }) {
  if (series.length < 2) return null;
  const lo = Math.min(...series);
  const span = Math.max(...series)-lo || 1;
  return <svg width="150" height="38" viewBox="0 0 150 38" role="img" aria-label={"Évolution · " + series.join(", ")}>
    <polyline stroke="currentColor" strokeWidth="2" fill="none"
      points={series.map((v,i) => (2+146*i/(series.length-1)) + "," + (34-30*(v-lo)/span)).join(" ")}/>
  </svg>;
}

export function GoalsAndResults({ view, show, locked }: { view:View; show:(p:Panel)=>void; locked:boolean }) {
  const { season } = view;
  const [days, filter] = useState(0);
  const since = days ? new Date(Date.parse(todayAt(season.checkedAt))-days*86400000).toISOString().slice(0,10) : season.planned.start;
  const until = todayAt(season.checkedAt);
  const results = season.results.filter(r => r.date >= since && r.date <= until);
  const goals = season.goals.filter(g => g.status !== "CANCELLED");
  const indicators = goals.map(g => {
    const { series,metric } = measurements(g,results,season.development?.measures.filter(m => m.day >= since && m.day <= until));
    const last = series.at(-1);
    const current = last?.value ?? (!days ? g.baseline : null);
    return { goal:g, metric, current, label:last ? "Mesure · " + date(last.day,false) : current != null ? "Mesure initiale" : "Aucune mesure",
      series:series.map(m => m.value) };
  });
  return <div className={styles.cards}>
    <section><header><Target/><h2>Objectifs de saison</h2>
      <button disabled={locked} onClick={() => show({kind:"goals",add:true})}><Plus size={16}/>Ajouter</button></header>
      {!goals.length && <button onClick={() => show({kind:"goals"})}>Aucun objectif actif · Voir les objectifs</button>}
      {goals.map((g,i) => <button key={i} onClick={() => show({kind:"goals", goalId:g.id})}>
        {g.status === "ACHIEVED" ? <CircleCheck/> : <Circle color="#91a2b7"/>}
        <span><b>{g.title}</b><small>{season.meets.find(m => m.id === g.competitionId)?.title} {date(g.due,false)}</small></span>
        <em>{labels[g.status]}</em>
      </button>)}
    </section>
    <section><header><ChartNoAxesCombined/><h2>Indicateurs de progression</h2>
      <select aria-label="Période de progression" value={days} onChange={e => filter(Number(e.target.value))}>
        <option value={0}>Depuis le début</option><option value={90}>90 derniers jours</option><option value={30}>30 derniers jours</option>
      </select></header>
      {(["score","difficulty"] as const).map(key => {
        const series = results.flatMap(r => r[key] != null ? [{ day:r.date, value:r[key]! }] : []);
        const last = series.at(-1);
        if (!last || indicators.some(m => m.metric === key)) return null;
        return <button key={key} onClick={() => show({kind:"tracking"})}>
          <span><b>{key === "score" ? "Score de simulation" : "Difficulté totale"}</b><small>{date(last.day,false)}</small></span>
          <Trend series={series.map(m => m.value)}/><span><b>{number.format(last.value)}</b><small>Cible à définir</small></span>
        </button>;
      })}
      {!indicators.length && !results.some(r => r.score != null || r.difficulty != null) && <button onClick={() => show({kind:"tracking"})}>Aucun objectif mesurable · Voir le suivi</button>}
      {indicators.map(({goal:g,current,label,series},i) => <button key={i} onClick={() => show({kind:"indicator",goalId:g.id})}>
        <span><b>{g.indicator || g.title}</b><small>{label}</small></span>
        <Trend series={series}/>
        <span><b>{current == null ? "—" : number.format(current)}</b> / {number.format(g.target)} {g.unit}
          {current != null && g.target > 0 && current >= 0 && <progress aria-label={g.title} value={current} max={g.target}/>}</span>
      </button>)}
    </section>
  </div>;
}

export function measurements(g:View["season"]["goals"][number],results:View["season"]["results"],
  measures:NonNullable<View["season"]["development"]>["measures"] = []) {
    // Simulation totals are only comparable with a season-wide goal
    // expressed in that metric. Event-specific and per-dive scores differ.
    const key = (g.indicator || g.title).trim().toLowerCase();
    const metric = g.competitionId || g.blockId || g.week ? undefined :
      /^(dd|difficulté totale)( de simulation)?$/.test(key) && /^(dd|coefficients?)$/i.test(g.unit) ? "difficulty" :
      /^(score|points|score total)( de simulation)?$/.test(key) && /^(pts?\.?|points?)$/i.test(g.unit) ? "score" : undefined;
    const series = metric && g.measureMode !== "quality" ? results.filter(r => r[metric] != null).map(r => ({ day:r.date, value:r[metric]! })) : [];
    const manual = measures.filter(m => m.goalId === g.id && m.unit === g.unit)
      .reverse().map(m => ({ day:m.day,value:m.value }));
    return { series:[...series,...manual].sort((a,b) => a.day.localeCompare(b.day)),metric };
}
