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
const short = (day: string) => day.slice(8) + "/" + day.slice(5, 7);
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

export function AnnualBlock({ plan, data, week }: Props) {
  const { columns, total, competitions, goals, results } = data;
  const href = (n: number) => planHref(plan, "week", n, data.id);
  function row(title: string, render: (c: Column) => ReactNode, emphasis = false) {
    return <tr className={emphasis ? styles.band : undefined}>
      <th scope="row">{title}</th>
      {columns.map(c => <td key={c.number}>{render(c) ?? "—"}</td>)}
    </tr>;
  }
  const stats = [
    ["Semaines", data.weeks], ["Jours réalisés", total.days],
    ["Plongeons saisis", total.dives], ["Écart", total.variance]
  ] as const;
  return <section className={styles.block} aria-label="Matrice du bloc">
    <div className={styles.stats}>
      {stats.map(([title, n]) => <div key={title}>{title}<strong>{value(n)}</strong></div>)}
    </div>
    {!!data.priorities?.length && <details open><summary>Priorités et jalons du bloc</summary>
      {data.priorities.map(p => <p key={p}>{p}</p>)}</details>}
    <p>{data.start} – {data.end} · Séances liées et évaluations de fin de séance · Lecture du{" "}
      {new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "short", timeStyle: "short" })
        .format(new Date(data.checkedAt))} · v{data.revision}
      {plan.athleteId && ` · Décisions validées jusqu’à la séquence ${data.sequence}`}</p>
    {data.stale > 0 && <p>{data.stale} contrainte(s) de saison à revoir après modification des créneaux.</p>}
    {(data.previous || data.next) && <nav className="flex justify-between gap-2" aria-label="Périodes du bloc">
      {data.previous && <Link href={planHref(plan, "block", data.previous, data.id)}>← Semaines précédentes</Link>}
      {data.next && <Link href={planHref(plan, "block", data.next, data.id)}>Semaines suivantes →</Link>}
    </nav>}
    <div className={styles.scroll} role="region" aria-label="Semaines du bloc, défilement horizontal" tabIndex={0}>
      <table>
        <caption className="sr-only">Charge et suivi par semaine de saison</caption>
        <thead><tr><th scope="col">Semaine</th>
          {columns.map(c => <th key={c.number} scope="col">
            <Link href={href(c.number)} aria-current={c.number === week ? "date" : undefined} aria-label={"Ouvrir la semaine " + c.number + " du " + c.start + " au " + c.end}>
              S{c.number} ↗<small>{short(c.start)} – {short(c.end)}</small>
            </Link>
          </th>)}
        </tr></thead>
        <tbody>
          {row("Sous-phases", c => c.phases.join(" / ") || null, true)}
          {row("Compétitions", c => c.meets.join(" · ") || null)}
          {row("Jours ajustés", c => c.plannedDays)}
          {row("Jours réalisés", c => c.days)}
          {row("Séances eau", c => c.pool)}
          {row("Focus S&C", c => c.focus && <b>{c.focus}</b>)}
          {row("Séances S&C", c => c.dryland)}
          {row("Tests S&C", c => c.tests.length ? <Link href={href(c.number) + "&tests=1"}>{c.tests.length} · Ouvrir</Link> : null)}
          {row("Séances v1 / ajustées", c => c.initial.sessions + " / " + c.adjusted.sessions)}
          {row("Séances terminées", c => c.sessions)}
          {row("Présences confirmées", c => c.participants || (c.absences ? 0 : null))}
          {row("Plongeons · v1", c => value(c.initial.volume), true)}
          {row("Publié", c => value(c.published.volume))}
          {row("Ajusté", c => value(c.adjusted.volume))}
          {!plan.athleteId && row("Cumul attendu", c => value(c.target))}
          {row("Réalisé", c => value(c.dives) + (c.partial && c.dives !== null ? " *" : ""), true)}
          {row("Écart", c => c.variance !== null && c.variance > 0 ? "+" + value(c.variance) : value(c.variance))}
          {row("Plongeons / pratique", c => c.average === null ? null : value(c.average) + " (n=" + c.denominator + ")")}
          {row("Eau documentée", c => c.practices ? c.complete + " / " + c.practices : null)}
          {row("Volumes saisis", c => c.practices ? c.recorded + " / " + c.practices : null)}
          {row("Contexte", reasons)}
          {row("Bien-être / 5", c => c.wellness === null ? null : value(c.wellness) + " (n=" + c.responses + ")", true)}
          {row("Réponses", c => c.participants ? c.responses + " / " + c.participants : null)}
          {row("RPE", () => null)}
          {row("Sommeil", () => null)}
          {row("Douleur", () => null)}
          {row("Santé générale", () => null)}
          {row("Cible hebdo.", c => value(c.reference))}
        </tbody>
      </table>
    </div>
    <p>— Donnée inconnue ou sans objet · * Volume partiel. Les absences sont comptées à part.
      Les champs RPE, sommeil, douleur et santé générale sont indisponibles dans les sources actuelles.</p>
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
