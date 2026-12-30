import type { FormEvent } from "react";
import { toMontrealDateTimeInputValue } from "@/lib/timezone";
import type { Goals } from "@/lib/annual-plan/contracts";
import { metrics, date, range, values, number, labels, sectionNames, disciplines, goalKinds } from "./season-format";
import type { View } from "./season-timeline";
import styles from "./annual-season.module.css";

export type Panel = {
  kind: "goals" | "edit" | "people" | "tracking" | "indicator" | "week" | "volume" | "competition";
  add?: boolean;
  goalId?: string;
  start?: string;
  end?: string;
  week?: string;
  meetId?: string;
  blockId?: string;
  phaseId?: string;
};
type Goal = Goals[number];

export function Tracking({ view }: { view: View }) {
  const { season, plan } = view;
  const { results, absences, initial, completed, planned } = season;
  return <div className={styles.tracking}>
    <h3>Suivi des séances liées au plan</h3>
      <p>Le graphique de charge inclut aussi les séances de l’historique et les plongeons saisis manuellement.</p>
      {Object.values(metrics).map((name, i) => <p key={name}>{name} · Initial {values(initial)[i]} · Ajusté {values(planned)[i]} · Réalisé {i === 3 ? "indisponible" : values(completed)[i]}</p>)}
      {absences.length > 0 && <p>Absences enregistrées · {absences.map(day => date(day)).join(", ")}</p>}
      {results.map((r, i) => <p key={i}>Simulation du {date(r.date)} · Score {r.score == null ? "incomplet" : number.format(r.score)} · DD total {r.difficulty == null ? "inconnu" : number.format(r.difficulty)}</p>)}
      {!results.length && <p>{plan.athleteId ? "Aucun score ni DD de simulation disponible." : "Scores et DD disponibles en vue Athlète."}</p>}
      <p>Sources · Plan initial et révision {season.revision}, calendrier actuel et séances liées consultés le {toMontrealDateTimeInputValue(new Date(season.checkedAt)).replace("T", " à ")} (Montréal).</p>
      {plan.templateId && <p>Personnalisé · {Object.entries(sectionNames).filter(([k]) => k !== "commonGoals" && !season.inherited.includes(k)).map(([, name]) => name).join(", ") || "Aucune section"}</p>}
      {season.inherited.length > 0 && <p>Hérité du groupe · {Object.entries(sectionNames).filter(([key]) => season.inherited.includes(key)).map(([, name]) => name).join(", ")}</p>}
    </div>;
}

export function FormGoal({ value, change, view, id, submitOnly }: {
  submitOnly?:boolean;
  value: Goal; change: (next: Goal) => void; view: {
    season: { planned:{ start:string; end:string }; blocks:{ id:string; name:string }[]; meets:{ id?:string; title:string; date:string }[] };
    state: Pick<View["state"],"weeks">;
  }; id: string;
}) {
  const { season, state } = view;
  function field(key: "title"|"unit"|"due"|"baseline"|"target"|"evidence", text: string, type = "text") {
    const numeric = type === "number";
    return <label>{text}<input type={type} name={key} required={key !== "baseline" && key !== "evidence" && !(value.measureMode === "quality" && (key === "unit" || key === "target"))}
      min={key === "due" ? season.planned.start : undefined} max={key === "due" ? season.planned.end : undefined}
      maxLength={200} step={numeric ? "any" : undefined} defaultValue={value[key] ?? ""}/></label>;
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    readGoal(event.currentTarget);
  }
  function readGoal(form: HTMLFormElement) {
    const data = new FormData(form);
    const str = (name: string) => String(data.get(name) ?? "").trim();
    const next: Goal = { ...value, title: str("title"), target: Number(str("target") || value.target), unit: str("unit") || (str("measureMode") === "quality" ? "Qualitatif" : ""),
      due: str("due"), baseline: str("baseline") ? Number(str("baseline")) : null,
      measureMode: (str("measureMode") || "quantity") as Goal["measureMode"],
      category: str("category") as Goal["category"], status: str("status") as Goal["status"] };
    for (const key of ["description","indicator","domain","measurementSource","frequency"] as const) {
      if (str(key)) next[key] = str(key);
      else delete next[key];
    }
    if (str("priority")) next.priority = str("priority") as Goal["priority"];
    else delete next.priority;
    if (str("kind")) next.kind = str("kind") as Goal["kind"];
    else delete next.kind;
    for (const key of ["evidence","week","blockId","competitionId"] as const) {
      if (str(key)) next[key] = str(key);
      else delete next[key];
    }
    change(next);
  }
  function choices(name: string, label: string, choices: Record<string,string>, selected?: string) {
    return <label>{label}<select name={name} defaultValue={selected ?? ""}>
      {Object.entries(choices).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
    </select></label>;
  }
  return <form id={id} className={styles.form} onSubmit={submit} onChange={e => { if (!submitOnly && e.currentTarget.matches(":valid")) readGoal(e.currentTarget); }}>
    {field("title","Objectif")}
    <label>Description<textarea name="description" maxLength={2000} defaultValue={value.description}/></label>
    <label>Indicateur de réussite<input name="indicator" maxLength={200} defaultValue={value.indicator}/></label>
    <div className={styles.pair}>
      <label>Source de données<input name="measurementSource" maxLength={200} defaultValue={value.measurementSource}/></label>
      <label>Fréquence de suivi<input name="frequency" maxLength={200} defaultValue={value.frequency}/></label>
    </div>
    <label>Domaine<input name="domain" maxLength={200} defaultValue={value.domain}/></label>
    {choices("priority","Priorité",{ "":"Non définie", A:"A", B:"B", C:"C" },value.priority)}
    <div className={styles.pair}>
      {choices("kind","Type",{ "": "Non précisé", ...goalKinds },value.kind)}
      {choices("category","Catégorie",disciplines,value.category)}
      {value.measureMode !== "quality" && <>{field("baseline","Départ","number")}{field("target","Cible","number")}</>}
      {value.measureMode !== "quality" && field("unit","Unité")}{field("due","Échéance","date")}
    </div>
    {choices("blockId","Bloc",{ "": "Toute la saison", ...Object.fromEntries(season.blocks.map(b => [b.id,b.name])) },value.blockId)}
    {choices("competitionId","Compétition",{ "": "Aucune", ...Object.fromEntries(season.meets.map(e => [e.id,e.title + " · " + date(e.date)])) },value.competitionId)}
    {choices("week","Semaine",{ "": "Toutes", ...Object.fromEntries(state.weeks.map(w => [w.start,"S" + w.number + " · " + range(w)])) },value.week)}
    {choices("measureMode","Mesure",{ quantity:"Amélioration",maintain:"Maintien",quality:"Qualitatif" },value.measureMode ?? "quantity")}
    {choices("status","Statut",labels,value.status)}
    <label>Preuve de réalisation<textarea name="evidence" maxLength={2000} defaultValue={value.evidence}
      placeholder="Requise si atteint sans évaluation"/></label>
  </form>;
}
