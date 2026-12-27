"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, Pencil, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import { toMontrealDateTimeInputValue } from "@/lib/timezone";
import { inside, overlap, type Season, type Summary, type Period, type SeasonBlock, type Week } from "@/lib/annual-plan/season";
import styles from "./annual-season.module.css";

type Props = { plan: PlanOption; season: Season };
const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juill.", "août", "sept.", "oct.", "nov.", "déc."];
const number = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 3 });
function date(day: string) {
  const [year, month, d] = day.split("-");
  return Number(d) + " " + months[Number(month) - 1] + " " + year;
}
function range({ start, end }: Period) {
  return start === end ? date(start) : date(start) + " – " + date(end);
}
const metrics = { days: "Jours d’entraînement", pool: "Séances eau", dryland: "Séances S&C", competitions: "Compétitions" };
const labels = { PLANNED: "Prévu", IN_PROGRESS: "En cours", ACHIEVED: "Atteint", CANCELLED: "Annulé" };
const disciplines = { TECHNICAL: "Technique", PHYSICAL: "Physique", TACTICAL: "Tactique", MENTAL: "Mental" };
const sectionNames = { structure: "Dates et blocs", slots: "Créneaux", volumes: "Volumes", strength: "S&C",
  competitions: "Compétitions", commonGoals: "Objectifs communs" };
const peak = (name: string) => /^pic (?:de (?:forme|performance)|planifié)(?:$|\s|[.:–-])/i.test(name);
const full = (period: Period & { name: string }) => period.name + " · " + range(period);
const values = (s: Season["initial"]) => [
  s.days, s.unknown && !s.pool ? "—" : s.pool, s.unknown && !s.dryland ? "—" : s.dryland, s.competitions
];

function download({ plan, season }: Props) {
  const row = (name: string, p: Summary) => [name, p.start, p.end, p.weeks.length, ...values(p), p.dives];
  const rows = [
    [plan.label, plan.name, "Version " + season.revision, season.checkedAt],
    ["Période", "Début", "Fin", "Semaines", ...Object.values(metrics), "Plongeons prévus"],
    row("Saison", season.planned),
    ...season.blocks.flatMap(b => [row(b.name, b), ...b.phases.map(p => row(b.name + " / " + p.name, p))]),
    [], ["Compétition", "Date", "Lieu"], ...season.meets.map(e => [e.title, e.date, e.location]),
    [], ["Objectif", "Base", "Cible", "Unité", "Échéance", "Statut"],
    ...season.goals.map(g => [g.title, g.baseline, g.target, g.unit, g.due, labels[g.status]])
  ];
  function cell(value: string | number | null) {
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(value) ? "'" + value : String(value ?? "");
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const csv = rows.map(r => r.map(cell).join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = "DivePlan-" + season.planned.start + "-v" + season.revision + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function SeasonActions(props: Props) {
  return <div className="flex flex-wrap items-center gap-2">
    <Button className="px-2 sm:px-4" variant="outline" disabled aria-describedby="season-edit"><Pencil size={16} />Modifier le plan</Button>
    <Button className="px-2 sm:px-4" variant="dark" onClick={() => download(props)}><Download size={16} />Exporter CSV</Button>
  </div>;
}

function Jump({ href, children, ...rest }: React.ComponentPropsWithoutRef<"a"> & { href: string }) {
  return <a {...rest} href={href} onClick={event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (new URL(event.currentTarget.href).searchParams.get("tab") !== "season") return;
    event.preventDefault();
    window.history.pushState(null, "", href);
    document.querySelector<HTMLElement>(".annual-switch a[aria-current=page]")?.focus();
  }}>{children}</a>;
}

function Goals({ season, state, plan }: Props & { state: Navigation }) {
  const { goals, results, absences, initial, completed, planned } = season;
  const achieved = goals.filter(g => g.status === "ACHIEVED").length;
  const active = goals.filter(g => g.status !== "CANCELLED").length;
  return <details className={styles.goals}>
    <summary><strong>Objectifs et progression</strong><ChevronDown size={18} />
      <span>{active ? achieved + " sur " + active + (achieved > 1 ? " atteints" : " atteint") : "Aucun objectif actif"}
        {results.length > 0 && " · Scores et DD"}</span>
    </summary>
    <div className={styles.content}>
      {goals.map(g => {
        const block = season.blocks.find(b => b.id === g.blockId);
        const week = state.weeks.find(w => w.start === g.week);
        return <article key={g.id}>
          <strong>{g.title}</strong> · {disciplines[g.category]} · {labels[g.status]}
          <p>Départ {g.baseline ?? "inconnu"} → Cible {g.target} {g.unit} · {date(g.due)}</p>
          {g.evidence && <p>{g.evidence}</p>}
          {g.evaluationId && <p>Évaluation liée</p>}
          {block && <Jump href={planHref(plan, "block", block.weeks[0], block.id)}>{block.name}</Jump>}
          {week && <Jump href={planHref(plan, "week", week.number, block?.id ?? state.blockFor(week.number)?.id)}>Semaine {week.number}</Jump>}
        </article>;
      })}
      <h3>Suivi des séances liées</h3>
      {Object.values(metrics).map((name, i) => <p key={name}>{name} · Initial {values(initial)[i]} · Ajusté {values(planned)[i]} · Réalisé {i === 3 ? "indisponible" : values(completed)[i]}</p>)}
      {absences.length > 0 && <p>Absences enregistrées · {absences.map(date).join(", ")}</p>}
      {results.map((r, i) => <p key={i}>Simulation du {date(r.date)} · Score {r.score == null ? "incomplet" : number.format(r.score)} · DD total {r.difficulty == null ? "inconnu" : number.format(r.difficulty)}</p>)}
      {!results.length && <p>{plan.athleteId ? "Aucun score ni DD de simulation disponible." : "Scores et DD disponibles en vue Athlète."}</p>}
      <p>Sources · Plan initial et révision {season.revision}, calendrier actuel et séances liées consultés le {toMontrealDateTimeInputValue(new Date(season.checkedAt)).replace("T", " à ")} (Montréal).</p>
      {plan.templateId && <p>Personnalisé · {Object.entries(sectionNames).filter(([k]) => k !== "commonGoals" && !season.inherited.includes(k)).map(([, name]) => name).join(", ") || "Aucune section"}</p>}
      {season.inherited.length > 0 && <p>Hérité du groupe · {Object.entries(sectionNames).filter(([key]) => season.inherited.includes(key)).map(([, name]) => name).join(", ")}</p>}
    </div>
  </details>;
}

// Each equal-width week contains its actual civil days. Adjacent periods can
// share a week without painting over each other, including partial weeks.
function Timeline({ season, state, plan }: Props & { state: Navigation }) {
  const { weeks, week } = state;
  const { blocks, meets, planned } = season;
  const viewport = useRef<HTMLDivElement>(null);
  const [caption, setCaption] = useState("");
  useEffect(() => {
    const el = viewport.current;
    const selected = el?.querySelector<HTMLElement>('[data-week="' + week.number + '"]');
    if (el && selected) el.scrollLeft = selected.offsetLeft - (el.clientWidth - selected.offsetWidth) / 2;
  }, [week.number]);
  const phases = blocks.flatMap(b => b.phases);
  const eventsByWeek = new Map<number, Season["meets"]>();
  for (const meet of meets) {
    const w = weeks.find(w => inside(meet.date, w))!;
    const events = eventsByWeek.get(w.number) ?? [];
    events.push(meet);
    eventsByWeek.set(w.number, events);
  }
  const peaks = blocks.flatMap(b => peak(b.name) ? [b] : b.phases.filter(p => peak(p.name)));
  function coordinate(day: string, after = false) {
    const i = weeks.findIndex(w => inside(day, w));
    const w = weeks[i];
    const start = w.start < planned.start ? planned.start : w.start;
    const fraction = (Date.parse(day) - Date.parse(start) + Number(after) * 86400000)
      / (Date.parse(w.end) - Date.parse(start) + 86400000);
    return (i + fraction) * 100 / weeks.length;
  }
  function bar(p: Period & { name: string; id: string }, block?: SeasonBlock) {
    const left = coordinate(p.start);
    const width = coordinate(p.end, true) - left;
    const href = planHref(plan, block ? "block" : "week", weeks.find(w => inside(p.start, w))!.number,
      block?.id ?? blocks.find(b => inside(p.start, b))?.id);
    return <Jump key={p.id} href={href} title={full(p)} aria-label={full(p)}
      onFocus={() => setCaption(full(p))} onBlur={() => setCaption("")}
      onMouseEnter={() => setCaption(full(p))} onMouseLeave={() => setCaption("")}
      className={block ? styles.block : styles.phase} style={{ left: left + "%", width: width + "%" }}>
      <span>{p.name}</span>{block && <span>S{block.weeks[0]}{block.weeks.length > 1 && "–" + block.weeks.at(-1)}</span>}
      <b>{p.name.slice(0, 2)}</b>
    </Jump>;
  }
  function marker(w: Week) {
    const events = eventsByWeek.get(w.number) ?? [];
    if (!events.length) return null;
    const title = events.map(e => date(e.date) + " · " + e.title).join(" / ");
    return <Jump key={w.start} href={planHref(plan, "week", w.number, blocks.find(b => inside(events[0].date, b))?.id)}
      title={title} aria-label={title} className={styles.meet} style={{ gridColumn: w.number - weeks[0].number + 1 }}>
      <i />{events.length > 1 && events.length}
    </Jump>;
  }
  return <Card className={styles.chart}>
    <div className={styles.heading}>
      <h2>Ligne du temps</h2>
      <label>Semaine <select value={week.number} onChange={e => {
        const n = Number(e.target.value);
        window.history.pushState(null, "", planHref(plan, "season", n, state.blockFor(n)?.id));
        viewport.current?.querySelector('[data-week="' + n + '"]')?.scrollIntoView({ inline: "center", block: "nearest" });
      }}>{weeks.map(w => <option key={w.start} value={w.number}>S{w.number} · {range(w)}</option>)}</select></label>
    </div>
    <div className={styles.timeline}>
      <div className={styles.axis}><span>Semaines</span><span>Blocs</span><span>Phases</span><span>Compétitions</span><span>Pic de forme</span></div>
      <div className={styles.viewport} ref={viewport}>
        <div className={styles.track} style={{ "--weeks": weeks.length, "--unit": weeks.at(-1)!.number >= 100 ? "36px" : "23px" } as React.CSSProperties}>
          <nav aria-label="Semaines de la saison" onKeyDown={e => {
            const offset = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!offset || !(e.target instanceof HTMLElement)) return;
            e.preventDefault();
            const sibling = offset < 0 ? e.target.previousElementSibling : e.target.nextElementSibling;
            if (sibling instanceof HTMLElement) sibling.focus();
          }}>
            {weeks.map(w => <Jump key={w.start} href={planHref(plan, "week", w.number, state.blockFor(w.number)?.id)}
              data-week={w.number} title={range(w)} aria-current={w.number === week.number ? "date" : undefined}
              aria-label={"Semaine " + w.number + ", " + range(w)}><span>S</span>{w.number}</Jump>)}
          </nav>
          <div>{blocks.length ? blocks.map(b => bar(b, b)) : "Aucun bloc"}</div>
          <div>{phases.length ? phases.map(p => bar(p)) : "À définir"}</div>
          <div style={{ gridTemplateColumns: "repeat(" + weeks.length + ", 1fr)" }}>
            {meets.length ? weeks.map(marker) : <span className="col-span-full">Aucune compétition</span>}
          </div>
          <div>{peaks.length ? peaks.map(p => <span key={p.id} title={full(p)} className={styles.peak}
            style={{ left: coordinate(p.start) + "%", width: (coordinate(p.end, true) - coordinate(p.start)) + "%" }} />) : "Non renseigné"}</div>
        </div>
      </div>
    </div>
    <div className={styles.caption}>
      <Jump href={planHref(plan, "week", week.number, state.block?.id)}>Ouvrir la semaine {week.number} →</Jump>
      {caption ? <strong>{caption}</strong> : peaks.map(p => <span key={p.id}>{full(p)}</span>)}
      {phases.length > 0 && <details><summary>Dates des phases <ChevronDown size={16} /></summary>
        {phases.map(p => <p key={p.id}>{full(p)}</p>)}
      </details>}
      {meets.length > 0 && <details><summary><Trophy size={15} /> Calendrier des compétitions <ChevronDown size={16} /></summary>
        {meets.map((e, i) => <p key={i}>{date(e.date)} · {e.title} {e.location && " · " + e.location}</p>)}
      </details>}
    </div>
  </Card>;
}

function Stats({ period }: { period: Summary }) {
  return <span className={styles.row}>
    {[period.weeks.length, ...values(period), period.dives ?? "—"].map((v, i) =>
      <span key={i}><span>{["Semaines", "Jours", "Eau", "S&C", "Compétitions", "Plongeons"][i]}</span><b>{v}</b></span>)}
  </span>;
}

function Overview({ plan, season, state }: Props & { state: Navigation }) {
  const { planned, blocks, goals } = season;
  function links(p: Summary, id: string) {
    return <nav className={styles.links} aria-label={"Semaines du " + range(p)}>
      {p.weeks.map(n => <Jump key={n} href={planHref(plan, "week", n, id)}>S{n}</Jump>)}
    </nav>;
  }
  return <section className={styles.overview}>
    <h2>Aperçu de la saison</h2>
    <Card className={styles.table}>
      <div className={styles.head}>
        <span>Période</span><span>Dates</span><Stats period={planned} />
      </div>
      <div className={styles.total}><strong>Saison</strong><span>{range(planned)}</span><Stats period={planned} /></div>
      {!blocks.length && <p className="p-4">Aucun bloc défini pour cette période.</p>}
      {blocks.map(b => {
        const relevant = goals.filter(g => g.blockId ? g.blockId === b.id :
          g.week ? state.weeks.some(w => w.start === g.week && overlap(w, b)) : inside(g.due, b));
        const absences = season.absences.filter(d => inside(d, b));
        return <details key={b.id}>
          <summary><strong><ChevronDown size={17} />{b.name}</strong><span>{range(b)}</span><Stats period={b} /></summary>
          <div className={styles.detail}>
            <Jump href={planHref(plan, "block", b.weeks[0], b.id)}>Métriques du bloc →</Jump>
            {b.phases.length ? b.phases.map(p => <article key={p.id}>
              <div className={styles.period}><strong>{p.name}</strong><span>{range(p)}</span><Stats period={p} /></div>
              {links(p, b.id)}
            </article>) : <p>Aucune sous-phase définie.</p>}
            {(!b.phases.length || b.weeks.some(n => !b.phases.some(p => p.weeks.includes(n)))) && links(b, b.id)}
            {b.meets.map((e, i) => <p key={i}><strong>{e.title}</strong> · {date(e.date)} · {e.location || "Lieu à préciser"}</p>)}
            {relevant.map(g => <p key={g.id}>{g.title} · Cible {g.target} {g.unit} · {date(g.due)} · {labels[g.status]}</p>)}
            {absences.length > 0 && <p>Absences · {absences.map(date).join(", ")}</p>}
          </div>
        </details>;
      })}
    </Card>
    <p className={styles.note}>Les blocs et phases comptent les semaines touchées. Le tiret indique un volume inconnu ou incomplet.</p>
  </section>;
}

export function SeasonView({ plan, state, season, options }: Props & { state: Navigation; options: PlanOption[] }) {
  const { planned, missing } = season;
  const model = options.find(p => p.planId === plan.templateId);
  return <div className={styles.season} key={plan.planId}>
    <div className={styles.context}>
      <h2>{plan.name}</h2><span>{range(planned)} · {planned.weeks.length} sem.</span>
      {model && <a href={planHref(model, "season")}>Modèle · {model.label}</a>}
      {plan.athleteId && <a href={planHref(plan, "season", state.week.number, state.block?.id) + "&constraints=1"}>
        Contraintes &amp; Absences
      </a>}
      <span id="season-edit">La modification de cette saison est indisponible.</span>
    </div>
    <Card className={styles.band}>
      <dl>{Object.entries(metrics).map(([key, label], i) =>
        <div key={key}><dt>{label}</dt><dd>{values(planned)[i]}</dd></div>)}</dl>
      <Goals plan={plan} state={state} season={season} />
      <p className={styles.note}>Prévisions · {planned.days === 0 ? "Aucun entraînement prévu." : "Une séance mixte compte dans les deux disciplines."}
        {planned.unknown > 0 && " Discipline inconnue pour " + planned.unknown + " créneau" + (planned.unknown > 1 ? "x" : "") + ". Totaux eau et S&C partiels."}
        {missing > 0 && " " + missing + (missing === 1 ? " séance inaccessible." : " séances inaccessibles.")}</p>
    </Card>
    <Timeline plan={plan} state={state} season={season} />
    <Overview plan={plan} state={state} season={season} />
  </div>;
}
