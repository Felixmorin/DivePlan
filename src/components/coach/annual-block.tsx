import type { ReactNode } from "react";
import Link from "@/components/ui/app-link";
import { planHref, type PlanOption } from "@/lib/annual-plan/navigation";
import type { readAnnualBlock } from "@/lib/annual-plan/service";
import styles from "./annual-block.module.css";

export type Metrics = NonNullable<Awaited<ReturnType<typeof readAnnualBlock>>["metrics"]>;
type Props = { data: Metrics; plan: PlanOption; week: number };
type Column = Metrics["columns"][number];
const format = new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2 });
const value = (n: number | null) => n === null ? "—" : format.format(n);
const statuses = { PLANNED: "Prévu", IN_PROGRESS: "En cours", ACHIEVED: "Atteint", CANCELLED: "Annulé" };

function reasons(w: Metrics["total"]) {
  return [
    w.status, w.changes && `${w.changes} ajust. validé(s)`, w.absences && `${w.absences} absence(s)`,
    w.cancelled && `${w.cancelled} annulation(s)`, w.moved && `${w.moved} déplacement(s)`,
    w.missing && `${w.missing} sans source`, w.pending && `${w.pending} en attente`,
    w.practices > w.complete && "Volume incomplet",
    w.responses < w.participants && "Bien-être incomplet",
    w.initial.volume !== w.published.volume && "Révision"
  ].filter(Boolean).join(" · ") || "—";
}

export function TestWeek({ plan, data, week }: {
  plan: PlanOption; week: number; data: { id: string; columns: Pick<Metrics["columns"][number], "number" | "tests">[] }
}) {
  const column = data.columns.find(c => c.number === week);
  return <section className="space-y-3">
    <h3 className="font-black">Tests S&amp;C · Semaine {week}</h3>
    {column?.tests.length ? column.tests.map(t => <p key={t.slot}>
      {t.date} · {t.title} {t.sessionId && <Link className="underline"
        href={"/coach/sessions/" + encodeURIComponent(t.sessionId)}>Ouvrir la séance</Link>}
    </p>) : <p>Aucun test identifié.</p>}
    <Link className="font-bold underline" href={planHref(plan, "block", week, data.id)}>Retour au bloc</Link>
  </section>;
}

export type Block = Metrics["block"];
export type Skill = NonNullable<Block["capabilities"]>[number];
export const sections = {
  logistics:"Logistique", technical:"Développement technique", physical:"Préparation physique",
  mental:"Mental et tactique", volume:"Quantification", evaluation:"Évaluations", monitoring:"Monitoring"
};
export type Section = keyof typeof sections;
export const sectionKeys = Object.keys(sections) as Section[];
export const levels = ["Non ciblée","Mineure","Secondaire","Majeure"];
export type Options = {
  printing?:boolean; collapsed: string[]; hidden: string[]; compact: boolean; differences: boolean;
  period: "all" | "past" | "future"; today: string;
};
type MatrixProps = Props & {
  options?: Options; skills?: Skill[]; toggle?: (section:Section) => void;
  cell?: (skill:Skill, week:Column, name:string) => ReactNode;
  edit?: () => void; columns?:Column[];
};
const dateFormat = new Intl.DateTimeFormat("fr-CA",{ day:"numeric",month:"short",timeZone:"UTC" });
const date = (day:string) => dateFormat.format(new Date(day)).replace(/^1 /,"1er ");
export function skillName(skill:Skill, data:Metrics) {
  return skill.label || data.axes.find(a => a.id === skill.axisId)?.name || "Axe indisponible";
}
export function priority(n?:number) {
  return <span className={styles.level} data-level={n} title={n === undefined ? "Non défini" : levels[n]}>{n ?? "–"}</span>;
}
export function difference(actual:number|null, target:number|null) {
  if (actual === null || target === null) return "—";
  const delta = actual-target;
  const signed = (n:number) => (n > 0 ? "+" : "")+value(n);
  return signed(delta)+(target ? " ("+signed(delta/target*100)+" %)" : "");
}
function groups(columns:Column[]) {
  const bands:{ title:string; count:number }[] = [];
  for (const c of columns) {
    const title = c.phases.filter(Boolean).join(" / ");
    const last = bands.at(-1);
    if (last?.title === title) last.count++;
    else bands.push({ title, count:1 });
  }
  return bands;
}

export function AnnualBlock({ plan, data, week, options, skills = [], toggle, cell, edit, columns = data.columns }: MatrixProps) {
  const { total, competitions, results } = data;
  const goals = data.goals.filter(g => g.status !== "CANCELLED");
  const forWeek = (c:Column) => goals.filter(g => g.due >= c.start && g.due <= c.end);
  const eventsFor = (c:Column) => competitions.filter(m => m.date <= c.end && (m.end ?? m.date) >= c.start);
  const hidden = new Set(options?.hidden);
  const compact = options?.compact ?? true;
  const href = (n: number) => planHref(plan, "week", n, data.id);
  const current = (c:Column) => options ? !!options.today && c.start <= options.today && c.end >= options.today : c.number === week;
  function row(title:string, render:(c:Column,i:number)=>ReactNode, id = title, hint?:string) {
    if (hidden.has(id)) return null;
    return <tr key={id}>
      <th scope="row" title={hint ?? title}>{title}</th>
      {columns.map((c,i) => <td key={c.number} data-current={current(c) || undefined}>{render(c,i) ?? "—"}</td>)}
    </tr>;
  }
  function section(key:Section, lines:ReactNode, summary?:string) {
    const brief = summary?.trim() || undefined;
    if (hidden.has(key)) return null;
    const open = !options || !options.collapsed.includes(key);
    return <tbody key={key}>
      <tr className={styles.group}><th colSpan={columns.length+1}>
        <button type="button" aria-expanded={open} onClick={() => toggle?.(key)}>
          <span aria-hidden/><b>{sections[key]}</b>{!open && brief && <small>{brief}</small>}
        </button>
      </th></tr>
      {open && (lines || null)}
    </tbody>;
  }
  function area(key:"technical"|"physical"|"mental") {
    const rows = skills.filter(r => !r.hidden && !hidden.has("skill:"+r.id) &&
      (r.area === key || (key === "mental" && r.area === "tactical")));
    return section(key, rows.length ? rows.map(r => {
      const name = (key === "mental" ? r.area === "mental" ? "Mental · " : "Tactique · " : "") + skillName(r,data);
      return row(name,c => cell ? cell(r,c,name) : priority(r.levels.find(l => l.week === c.weekStart)?.value),"skill:"+r.id);
    }) : <tr><td colSpan={columns.length+1} className={styles.empty}>
      {edit ? <button onClick={edit}>Ajouter une capacité</button> : "Aucune capacité visible"}
    </td></tr>,rows.length ? "("+rows.length+")" : "");
  }
  const tests = columns.filter(c => c.tests.length || results.some(r => r.date >= c.start && r.date <= c.end));
  const wellness = columns.filter(c => c.responses);
  const planned = (c:Column) => c.initial.volume;
  const evaluations = columns.filter(c => forWeek(c).length);
  const adjustment = (c:Column) => c.changes || c.initial.volume !== c.published.volume ? c.adjusted.volume : null;
  const volumeDiff = (c:Column) => difference(adjustment(c),planned(c));
  const actualDiff = (c:Column) => c.partial ? "—" : difference(c.dives,c.target);
  const scope = plan.athleteId ? "" : " · par athlète";
  return <section className={styles.block} aria-label="Planification hebdomadaire">
    {data.stale > 0 && <p>{data.stale} contrainte(s) à revoir après modification des créneaux.</p>}
    {!options?.printing && data.previous && <Link href={planHref(plan,"block",data.previous,data.id)}>← Semaines précédentes</Link>}
    {!options?.printing && data.next && <Link className="float-right" href={planHref(plan,"block",data.next,data.id)}>Semaines suivantes →</Link>}
    {!columns.length ? <p role="status">Aucune semaine pour ces filtres.</p> :
    <div className={styles.scroll} role="region" aria-label="Semaines du bloc" tabIndex={0}>
      <table style={{ minWidth:"calc(var(--metric) + "+columns.length*86+"px)" }}>
        <caption className="sr-only">Bloc · priorités, charge et suivi par semaine de saison</caption>
        <colgroup><col style={{width:"var(--metric)"}}/>{columns.map(c => <col key={c.number}/>)}</colgroup>
        <thead>
          <tr><th aria-hidden/>{groups(columns).map((band,i) => <th key={i} scope="colgroup" colSpan={band.count}
            data-phase={band.title ? i%2 : undefined}>{band.title}</th>)}</tr>
          <tr><th scope="col">Métrique</th>{columns.map(c => <th key={c.number} scope="col" data-current={current(c)}>
            <Link href={href(c.number)} aria-current={current(c) ? "date" : undefined}
              title={c.start+" – "+c.end+" · "+c.phases.join(" / ")}
              aria-label={"Ouvrir la semaine "+c.number+" du "+c.start+" au "+c.end}>
              S{c.number}<small className={styles.date}>{date(c.start)}</small>
            </Link>
          </th>)}</tr>
        </thead>
        {section("logistics",<>
          {!!competitions.length && row("Compétition",c => eventsFor(c).map((m,i) =>
            <Link key={i} className={styles.meet} data-priority={m.priority}
              title={[m.title,m.competitionType ?? m.type,m.priority,m.date,m.end,m.location,m.audience || plan.label].filter(Boolean).join(" · ")}
              href={planHref(plan,"competitions",c.number,data.id)+(m.id ? "&meet="+encodeURIComponent(m.id) : "")}>
              {m.title}{m.priority && " · "+m.priority}</Link>))}
          {data.breaks.length > 0 && row("Congés et interruptions",c => data.breaks.filter(b => b.start <= c.end && b.end >= c.start).map(b => b.name).join(" · ") || null)}
          {columns.some(c => c.plannedPool != null) && row("Eau / sec prévus",c => value(c.plannedPool)+" / "+value(c.plannedDryland))}
          {compact ? row("Séances eau / sec",c => value(c.pool)+" / "+value(c.dryland),"water","Séances terminées · une séance mixte compte dans les deux disciplines")
            : <>{row("Séances eau",c => value(c.pool))}{row("Séances à sec",c => value(c.dryland))}</>}
          {(!compact || total.plannedDays > 0) && row("Jours prévus",c => c.plannedDays || "—")}
          {!compact && row("Jours réalisés",c => value(c.days))}
          {columns.some(c => c.focus) && row("Focus S&C",c => c.focus)}
          {columns.some(c => reasons(c)!=="—") && row("Contexte",reasons)}
        </>,competitions.map(m => m.title).join(" · "))}
        {area("technical")}
        {area("physical")}
        {area("mental")}
        {section("volume",<>
          {row("Plongeons planifiés"+scope,c => <span title={"Version publiée · "+value(c.published.volume)}>{value(planned(c))}</span>,"published")}
          {row("Plongeons ajustés"+scope,c => <span title={"Ajusté − planifié · "+volumeDiff(c)}>{value(adjustment(c))}</span>,"adjusted")}
          {row("Plongeons réalisés",c => <span title={"Réalisé − cible effective · "+actualDiff(c)}>{value(c.dives)}{c.partial && c.dives !== null && " *"}</span>,"actual")}
          {!plan.athleteId && row("Cible cumulée du groupe",c => value(c.target))}
          {options?.differences && <>
            {row("Ajusté − planifié",volumeDiff)}{row("Réalisé − cible",actualDiff)}
            {row("Heures ajustées − prévues",c => difference(c.changes || c.hours !== c.initialHours ? c.adjustedHours : null,c.initialHours))}
            {row("Heures réalisées − cible",c => c.partial ? "—" : difference(c.actualHours,c.adjustedHours))}
          </>}
          {row("Heures planifiées",c => value(c.initialHours),"publishedHours","Durée des créneaux, comptée une fois par séance")}
          {columns.some(c => c.changes || c.hours !== c.initialHours) && row("Heures ajustées",c => value(c.changes || c.hours !== c.initialHours ? c.adjustedHours : null),"adjustedHours")}
          {total.actualHours !== null && row("Heures réalisées",c => value(c.actualHours),"actualHours","Durée des séances terminées, comptée une fois par séance")}
          {row("Séances planifiées",c => c.initial.sessions || "—","sessions")}
          {columns.some(c => c.initial.sessions !== c.adjusted.sessions) && row("Séances ajustées",c => c.initial.sessions !== c.adjusted.sessions ? c.adjusted.sessions : null,"changedSessions")}
          {row("Séances réalisées",c => value(c.sessions),"done")}
          {columns.some(c => c.reference != null) && row("Cible hebdomadaire",c => value(c.reference),"reference")}
          {total.denominator > 0 && row("Plongeons / pratique",c => value(c.average),"average")}
        </>,total.dives !== null ? value(total.dives)+" plongeons réalisés" : undefined)}
        {section("evaluation",<>
          {row("Tests S&C",c => c.tests.length ? <Link href={href(c.number)+"&tests=1"}>{c.tests.map(t => t.title).join(" · ")}</Link> : null)}
          {!!results.length && row("Simulations",c => !results.some(r => r.date >= c.start && r.date <= c.end) ? null : results.filter(r => r.date >= c.start && r.date <= c.end).map((r,i) =>
            <Link key={i} href={href(c.number)}>{r.date} · {value(r.score)}</Link>))}
          {goals.length > 0 && row("Objectifs à évaluer",c => forWeek(c).length ? <Link href={planHref(plan,"season",c.number,data.id)+"&section=reports"}>
            {forWeek(c).map(g => [g.title,g.evidence].filter(Boolean).join(" · ")).join(" · ")}
          </Link> : null)}
        </>,[...new Set([...tests,...evaluations])].sort((a,b) => a.number-b.number).map(c => "S"+c.number+" · "+(c.tests.map(t => t.title).join(", ") || goals.find(g => g.due >= c.start && g.due <= c.end)?.title || "Simulation")).join("    "))}
        {section("monitoring",<>
          {row("Bien-être / 5",(c,i) => {
            const previous = columns[i-1]?.number === c.number-1 ? columns[i-1].wellness : null;
            const trend = previous != null && c.wellness != null ? c.wellness-previous : null;
            return c.responses ? <details title={c.start+" – "+c.end+" · "+c.responses+" réponse(s)"}><summary>{value(c.wellness)} · n={c.responses}</summary>
              {c.start} – {c.end}<br/>Écart S−1 · {value(trend)}
              {c.ratings.map(r => <p key={r.session}><Link href={"/coach/sessions/"+encodeURIComponent(r.session)}>
                {r.date} · {value(r.mean)} (n={r.count})</Link></p>)}</details> : "—";
          })}
          {row("Réponses / participations",c => c.participants ? c.responses+" / "+c.participants : null)}
        </>,wellness.length ? "Bien-être · "+wellness.length+" sem." : "Aucune réponse")}
      </table>
    </div>}
    <div className={styles.legend}> <b>Priorité</b>{[3,2,1,0].map(n => <span key={n}>{priority(n)}{levels[n]}</span>)}
      <span>– Non défini</span><em>Les données réalisées proviennent des séances. * Volume partiel.</em>
    </div>
    <p className={styles.foot}>— Donnée inconnue ou sans objet · * Volume partiel. Les absences sont comptées à part.
      Vérification du {new Date(data.checkedAt).toLocaleString("fr-CA",{timeZone:"America/Toronto",dateStyle:"short",timeStyle:"short"})} · v{data.revision}.
    </p>
    <details>
      <summary>Détail des indicateurs et couverture</summary>
      <p>{data.phases} sous-phases · {competitions.length} événements · Eau {value(total.pool)} · S&amp;C {value(total.dryland)}
        {" · "}Séances terminées {value(total.sessions)} sur {total.adjusted.sessions} prévues</p>
      <p>Plongeons par créneau cumulés · v1 {value(total.initial.volume)} · Publiés {value(total.published.volume)}
        {" · "}Ajustés {value(total.adjusted.volume)} · Réalisés {value(total.dives)}{total.partial && " (partiel)"}</p>
      <p>{total.complete} pratiques eau complètes sur {total.practices} · {value(total.average)} plongeons par pratique
        (n={total.denominator}). Bien-être {value(total.wellness)} / 5 · {total.responses} réponses sur {total.participants}.</p>
      <p>L’écart soustrait le volume ajusté du réalisé quand la couverture est complète.
        La cible hebdomadaire reste une référence distincte. Une semaine partagée conserve les dates du bloc.</p>
      <p>Les jours sont des dates distinctes à Toronto. Chaque séance terminée compte une fois. Une séance mixte compte dans chaque discipline.
        Le volume additionne les répétitions enregistrées en séance, simulations comprises.
        Le volume moyen par pratique est calculé sur les participations eau avec toutes les lignes de plongeons renseignées.
        Les séances sans lien et les saisies manuelles hors séance sont exclues.</p>
      {!plan.athleteId && <p>Le modèle indique le volume par athlète. Le cumul attendu multiplie chaque créneau par
        son effectif affecté et actif. Les ajustements personnels figurent dans la vue Athlète.</p>}
      <p>Chaque réponse reconnue de fin de séance compte une fois dans la moyenne de bien-être.
        De 1 à 5 · Pas bien, Difficile, Moyen, Bien, Très bien.
        Les tests reprennent les créneaux et blocs S&amp;C identifiés par « test » ou « testing ».</p>
    </details>
    <details>
      <summary>Objectifs et cibles ({goals.length})</summary>
      {goals.length ? goals.map((g, i) => <p key={i}><b>{g.title}</b> · {value(g.baseline)} → {value(g.target)} {g.unit}
        {" · "}{g.due} · {statuses[g.status]} {g.evidence}</p>) : <p>Aucun objectif associé.</p>}
    </details>
    <details>
      <summary>Résultats et bilan du bloc</summary>
      <p>{reasons(total)}</p>
      <p>Bien-être {value(total.wellness)} / 5 · {total.responses} réponses sur {total.participants}.
        {" "}Charge ajustée {value(total.target)} · Réalisé {value(total.dives)} · Écart {value(total.variance)}.</p>
      <p>{competitions.length} compétition(s) au calendrier · {results.length} simulation(s) avec résultat
        {" · "}{goals.filter(g => g.status === "ACHIEVED").length} objectif(s) atteint(s) sur {goals.length}</p>
      {competitions.map((m, i) => <p key={i}>{m.date} · {m.title} {m.location}</p>)}
      {results.map((r, i) => <p key={i}>Simulation du {r.date} · Score {value(r.score)} · Difficulté totale {value(r.difficulty)}</p>)}
      {!results.length && <p>{plan.athleteId ? "Aucun résultat de simulation disponible." : "Résultats individuels en vue Athlète."}</p>}
      {plan.athleteId && <Link href={planHref(plan, "season", week, data.id) + "&constraints=1"}>Voir les contraintes et absences</Link>}
    </details>
  </section>;
}
