"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronRight, Download, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "@/components/ui/app-link";
import { useToast } from "@/components/ui/toast-provider";
import { planHref, type PlanOption } from "@/lib/annual-plan/navigation";
import { overlap } from "@/lib/annual-plan/season";
import type { VolumeWeek } from "@/lib/annual-plan/weekly-volume";
import { compareLoad, loadSummary, periodHistory } from "@/lib/annual-plan/load";
import { usePlanningTooltip } from "./planning-element-tooltip";
import { weekLink, type View } from "./season-timeline";
import type { Panel } from "./season-editor";
import { date, number, range, saveCSV } from "./season-format";
import { todayAt } from "./season-summary";
import { TrainingHistory, WeeklyVolume } from "./season-volume";
import css from "./season-load.module.css";

const amount = (n:number|null) => n == null ? "—" : number.format(n);
const signed = (n:number|null) => (n && n > 0 ? "+" : "") + amount(n);
const percent = new Intl.NumberFormat("fr-CA",{style:"percent",maximumFractionDigits:1});
function span(rows:VolumeWeek[]) {
  if (!rows.length) return "Aucune";
  return "S"+rows[0].number+(rows.length > 1 ? " à S"+rows.at(-1)!.number : "");
}

type Props = { view:View; show:(p:Panel)=>void; options:PlanOption[] };

export function SeasonLoad({ view, show, options }:Props) {
  const { plan, season } = view;
  const { weekly, structure } = season;
  const router = useRouter();
  const { notify } = useToast();
  const { trigger, tooltip } = usePlanningTooltip();
  const [pending,transition] = useTransition();
  const today = todayAt(season.checkedAt);
  const params = useSearchParams();
  const [selection,select] = useState(params.get("period") ?? "all");
  const [start,setStart] = useState(weekly[0]?.key);
  const [end,setEnd] = useState(weekly.at(-1)?.key);
  const [weekKey,pick] = useState<string>();
  const sheet = useRef<HTMLDialogElement>(null);
  const chart = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const graph = chart.current;
    const grid = table.current;
    if (!graph || !grid) return;
    const current = graph.querySelector<HTMLElement>('[data-next="false"]');
    const row = grid.querySelector<HTMLElement>('[data-now="true"]');
    if (current) graph.scrollLeft = current.offsetLeft + current.offsetWidth/2 - graph.clientWidth/2;
    else graph.scrollLeft = graph.querySelector("[data-next]") ? 0 : graph.scrollWidth;
    if (row) {
      const height = row.offsetHeight;
      const header = grid.querySelector("thead")?.offsetHeight ?? 0;
      const preceding = Math.floor((grid.clientHeight - header) / height / 2);
      grid.scrollTop = Math.max(0,row.offsetTop - header - preceding*height);
    }
  },[selection,start,end,pending,today]);
  const group = options.find(p => p.planId === (plan.templateId ?? plan.planId) && p.groupId === plan.groupId && !p.athleteId);
  const athletes = group ? options.filter(p => p.templateId === group.planId && p.groupId === plan.groupId && p.athleteId) : [];
  const periods = [
    ...(structure.periods ?? []).map(p => ({...p,label:"Période · "+p.name})),
    ...season.blocks.flatMap((b,i) => [
      {...b,label:"Bloc "+(i+1)+" – "+b.name},
      ...b.phases.map(p => ({...p,label:"Phase · "+p.name}))
    ])
  ].filter(p => weekly.some(w => overlap(w,p)));
  const period = periods.find(p => p.id === selection);
  const rows = weekly.filter(w => selection === "custom" ? w.key >= start && w.key <= (end ?? w.key)
    : !period || overlap(w,period));
  const totals = loadSummary(rows,today);
  const history = periodHistory(rows,today);
  const selected = rows.find(w => w.key === weekKey);
  const positions = new Map(rows.map((w,i) => [w.key,{ left:i*100/rows.length+"%", width:100/rows.length+"%" }]));
  const ongoing = rows.find(w => w.start <= today && today <= w.end);
  function open(key:string) {
    pick(key);
    sheet.current?.showModal();
  }
  function exportPeriod() {
    try {
      saveCSV([
        [plan.label,plan.name,"Révision "+season.revision,season.checkedAt],
        ["Semaine","Début","Fin","Statut","Initial (pl.)","Ajusté (pl.)","Réalisé (pl.)","Ajusté − initial",
          "Réalisé − ajusté","Réalisation (%)","Séances ajustées","Séances réalisées","Motif"],
        ...rows.map(w => {
          const c = compareLoad(w,today);
          return [w.number,w.start,w.end,c.status,c.initial,c.adjusted,c.actual,c.change,c.delta,
            c.rate == null ? null : Math.round(c.rate * 1000)/10,w.current.sessions,w.actual.sessions,w.reasons.join(" · ")];
        })
      ],"DivePlan-Charge-"+rows[0].start+"-"+rows.at(-1)!.end+".csv");
      notify("Export de la charge prêt");
    } catch { notify("Export impossible. Réessayez.","error"); }
  }
  function card(label:string,value:number|null,detail?:string) {
    return <div><span>{label}</span><div><strong>{amount(value)}{value != null && " pl."}</strong>
      {detail && <small>{detail}</small>}</div></div>;
  }
  return <div className={css.load} aria-busy={pending}>
    {tooltip}
    <h2>Charge d’entraînement</h2>
    <div className={css.filters} role="group" aria-label="Portée et période">
      {group && athletes.length ? <label>Portée
        <select disabled={pending} value={plan.planId} onChange={e => {
          const target = options.find(p => p.planId === e.target.value);
          if (target) transition(() => router.push(planHref(target,"season",view.state.week.number)+"&section=load",{scroll:false}));
        }}>
          <option value={group.planId}>Groupe · {group.label}</option>
          {athletes.map(p => <option key={p.planId} value={p.planId}>Athlète · {p.label}</option>)}
        </select></label> : <strong>{plan.athleteId ? "Athlète" : "Groupe"} · {plan.label}</strong>}
      <label>Période
        <select value={selection} onChange={e => select(e.target.value)}>
          <option value="all">Saison complète</option>
          {periods.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          <option value="custom">Intervalle personnalisé</option>
        </select>
      </label>
      {selection === "custom" && <>
        <label>De<select value={start} onChange={e => {
          setStart(e.target.value);
          if (end && end < e.target.value) setEnd(e.target.value);
        }}>{weekly.map(w => <option key={w.key} value={w.key}>S{w.number} · {date(w.start,false)}</option>)}</select></label>
        <label>À<select value={end} onChange={e => setEnd(e.target.value)}>
          {weekly.filter(w => w.key >= start).map(w => <option key={w.key} value={w.key}>S{w.number} · {date(w.end,false)}</option>)}
        </select></label>
      </>}
      <button disabled={!rows.length || pending} onClick={exportPeriod}><Download size={17}/>Exporter</button>
    </div>
    {pending ? <div className={css.skeleton} role="status">Chargement de la charge…</div> :
      !rows.length ? <p role="status">Aucune semaine accessible sur cette période.</p> : <>
      <div className={css.scope} aria-live="polite">
        Semaines terminées · {span(totals.finished)}
        {totals.finished.length > 0 && " · "+range({start:totals.finished[0].start,end:totals.finished.at(-1)!.end})}
        {totals.partial && " · Données partielles"}
        {totals.finished.length > 0 && [totals.initial,totals.adjusted,totals.actual,totals.sessions,totals.scheduled].includes(null) && " · — Total incomplet"}
        {period && " · Semaines entières du plan"}
      </div>
      <div className={css.cards}>
        {card("Planifié initial",totals.initial)}
        {card("Planifié ajusté",totals.adjusted,totals.change == null ? undefined : signed(totals.change))}
        {card("Réalisé",totals.actual,totals.rate == null ? undefined : percent.format(totals.rate)+" de l’ajusté")}
        <div><span>Séances réalisées</span><div><strong>{amount(totals.sessions)} / {amount(totals.scheduled)}</strong></div></div>
      </div>
      <section className={css.graph}>
        <h3>Volume hebdomadaire</h3>
        <div className={css.scroll} ref={chart}>
          <div className={css.chart} style={{minWidth:rows.length*46+104}}>
            <WeeklyVolume detailed trigger={trigger} rows={rows} today={today} group={!plan.athleteId}
              position={w => positions.get(w.key)!} open={open}/>
          </div>
        </div>
        <div className={css.key}>
          {ongoing && <span>Semaine actuelle (S{ongoing.number})</span>}
          {rows.some(w => w.start > today) && <span data-future>Semaines futures (plan uniquement)</span>}
        </div>
      </section>
      <section className={css.table}>
        <h3>Écarts et ajustements</h3>
        <div className={css.scroll} ref={table} key={selection+start+end}>
          <table>
            <thead><tr>{["Semaine","Initial","Ajusté","Réalisé","Écart vs ajusté","Motif","Actions"].map(t =>
              <th scope="col" key={t}>{t}</th>)}</tr></thead>
            <tbody>{rows.map(w => {
              const c = compareLoad(w,today);
              return <tr key={w.key} data-now={c.status === "En cours"} onClick={() => open(w.key)}>
                <th scope="row">S{w.number} <small>{c.status}</small></th>
                <td>{amount(c.initial)}</td>
                <td>{amount(c.adjusted)}{c.change != null && c.change !== 0 && <small> ({signed(c.change)})</small>}</td>
                <td>{amount(c.actual)}</td>
                <td>{c.status === "En cours" ? <em>En cours</em> : signed(c.delta)}</td>
                <td>{w.reasons.join(" · ") || "—"}</td>
                <td><button aria-label={"Consulter la semaine "+w.number} aria-haspopup="dialog"><ChevronRight size={15}/></button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>
      <details className={css.history}>
        <summary>Historique mensuel et autres indicateurs
          {!!history.months.length && <span>Séances · {amount(history.months.reduce((n,m) => n+m.sessions,0))}</span>}
          {!!history.months.length && <span>Durée · {number.format(history.months.reduce((n,m) => n+m.minutes,0)/60)} h</span>}
        </summary>
        {history.start > history.end ? <p>Aucune semaine commencée.</p> :
          <TrainingHistory history={history} group={!plan.athleteId}/>}
      </details>
    </>}
    <dialog ref={sheet} className={css.sheet} aria-label="Détails de la semaine" onClose={() => pick(undefined)}
      onClick={e => { if (e.target === sheet.current) sheet.current.close(); }}>
      {selected && <WeekDetails view={view} week={selected} today={today} close={() => sheet.current?.close()} show={show}/>}
    </dialog>
  </div>;
}


const states:Record<string,string> = {
  UNLINKED:"Prévue", SCHEDULED:"Planifiée", COMPLETED:"Terminée", ABSENT:"Absent",
  CANCELLED:"Annulée", UNKNOWN:"Suivi partiel", UNAVAILABLE:"Indisponible"
};

function WeekDetails({view,week:w,today,close,show}:Pick<Props,"view"|"show"> & {
  week:VolumeWeek; today:string; close:()=>void
}) {
  const url = weekLink(view,w.number);
  const comparison = compareLoad(w,today);
  const labels = view.season.blocks.filter(b => overlap(b,w)).flatMap(b =>
    [b.name,...b.phases.filter(p => overlap(p,w)).map(p => p.name)]);
  return <article>
    <header><h2>Semaine {w.number}</h2><button onClick={close} aria-label="Fermer"><X size={20}/></button></header>
    <p>{range(w)} · {comparison.status}</p>
    {labels.length > 0 && <p>{labels.join(" / ")}</p>}
    <dl>
      <dt>Planifié initial</dt><dd>{amount(comparison.initial)} pl.</dd>
      <dt>Planifié ajusté</dt><dd>{amount(comparison.adjusted)} pl.</dd>
      <dt>Réalisé</dt><dd>{amount(comparison.actual)} pl.{comparison.rate != null && " · "+percent.format(comparison.rate)}</dd>
      <dt>Séances réalisées / prévues</dt><dd>{amount(w.actual.sessions)} / {amount(w.current.sessions)}</dd>
    </dl>
    <p>Référence initiale · Révision 1</p>
    {(w.partial || w.incompleteDives) && <p>Suivi incomplet · Seules les données enregistrées sont affichées.</p>}
    <p>{w.fromCalendar ? "Source ajustée · Calendrier piscine" : "Source ajustée · Plan annuel"} · v{view.season.revision}</p>
    <p>Écart de planification · {signed(comparison.change)} pl.</p>
    {comparison.delta != null && <p>Écart de réalisation · {signed(comparison.delta)} pl.</p>}
    <p>Motif · {w.reasons.join(" · ") || "Aucun motif enregistré"}</p>
    <h3>Séances</h3>
    {!w.sessionsList.length && <p>Aucune séance liée.</p>}
    {w.sessionsList.map((s,i) => <div className={css.session} key={i}>
      <small>{date(s.date,false)} {s.time} · {states[s.state] ?? "Liée"}{s.dives != null && " · "+amount(s.dives)+" pl."}</small>
      {s.adjusted != null && s.adjusted !== s.planned && view.plan.athleteId &&
        <small>Planifié · {amount(s.planned)} → {amount(s.adjusted)} pl.</small>}
      {s.id ? <Link href={"/coach/sessions/"+encodeURIComponent(s.id)}>{s.title || "Consulter la séance"} ↗</Link>
        : <span>{s.title || "Créneau"}</span>}
    </div>)}
    <h3>Contraintes et adaptations</h3>
    {w.restrictions.map((r,i) => <p key={i}>{r.type} · {r.status}{r.applied && " · Validée sur les créneaux"}</p>)}
    {!view.plan.athleteId && <p>Les contraintes individuelles sont accessibles dans le plan de chaque athlète.</p>}
    {view.plan.athleteId && !w.restrictions.length && <p>Aucune contrainte active.</p>}
    {view.plan.athleteId && <Link href={url+"&constraints=1"}>Consulter les contraintes →</Link>}
    {w.adjustments.length > 0 && <><h3>Historique des ajustements</h3>
      {w.adjustments.map((a,i) => <p key={i}>{date(a.date)} · {a.label} · {amount(a.before)} → {amount(a.after)} pl.</p>)}</>}
    <footer><Link href={url}>Ouvrir la semaine</Link>
      <button onClick={() => { close(); show({kind:"week",week:w.key}); }}>
        {view.season.archived || view.season.locked ? "Consulter le plan" : "Ajuster la charge"}
      </button>
    </footer>
  </article>;
}
