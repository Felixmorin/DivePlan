import { useState, useRef, type ReactNode } from "react";
import type { Goals } from "@/lib/annual-plan/contracts";
import type { Preparation } from "@/lib/annual-plan/preparation";
import type { Inputs } from "./training";

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <><button className="link" onClick={() => dialog.current?.showModal()}>{title}</button>
    <dialog ref={dialog} aria-label={title} className="sidePanel">
      <div className="heading"><h2>{title}</h2><button aria-label="Fermer" onClick={() => dialog.current?.close()}>×</button></div>
      {children}
      <button className="outline" onClick={() => dialog.current?.close()}>Terminé</button>
    </dialog></>;
}

export function Portrait({ draft, patch, assessments, label, people, selected, inspect: setSelected }: Inputs & { assessments?: Awaited<ReturnType<typeof import("@/lib/annual-plan/service").preparationAssessments>>; selected: string; inspect: (id: string) => void }) {
  const member = draft.participants.find(m => m.athleteId === selected) ?? draft.participants[0];
  if (selected && !draft.participants.some(m => m.athleteId === selected) && people.some(p => p.athleteId === selected))
    return <><h2>Portrait initial</h2><p>{label(selected)}</p><p>Cochez cet athlète pour compléter son portrait.</p>
      <button className="link" onClick={() => setSelected("")}>Revenir à la sélection</button></>;
  if (!member) return <><h2>Portrait initial</h2><p>Sélectionnez un athlète pour consulter son portrait.</p></>;
  const assessment = assessments?.find(a => a.id === member.athleteId);
  const fields = { category: "Catégorie", technical: "Priorités techniques", physical: "Capacités physiques",
    dives: "Répertoire de plongeons", strengths: "Forces principales", needs: "Besoins de développement",
    limits: "Contraintes et limitations", objectives: "Objectifs initiaux" };
  const values = member.portrait ?? { category: "", technical: "", physical: "", dives: "", strengths: "", needs: "", limits: "", objectives: "" };
  return <>
    <h2>Portrait initial</h2>
    <label className="field">Consulter le portrait<select value={member.athleteId} onChange={e => setSelected(e.target.value)}>
      {draft.participants.map(p => <option key={p.athleteId} value={p.athleteId}>{label(p.athleteId)}</option>)}</select></label>
    <dl>
      {!draft.structure.preparation?.reference && <div><dt>Niveau sportif actuel</dt><dd>{people.find(p => p.athleteId === member.athleteId)?.level || "—"}</dd></div>}
      {Object.entries(fields).map(([k,name]) => <div key={k}><dt>{name}</dt><dd>{values[k as keyof typeof values] || "—"}</dd></div>)}
      <div><dt>Dernière évaluation technique</dt><dd>{!assessments ? "Données indisponibles" : assessment ? assessment.date + " · " + assessment.dive + " · " + assessment.rating : "Aucune à la date de référence"}</dd></div>
    </dl>
    <Panel title="Compléter le portrait">
      <p>{label(member.athleteId)} · {draft.structure.preparation?.reference ?? "Aujourd’hui"}</p>
      {Object.entries(fields).map(([key,name]) => <label className="field" key={key}>{name}
        <textarea maxLength={1000} rows={2} value={values[key as keyof typeof values]} onChange={e => patch({
          participants: draft.participants.map(p => p === member ? { ...p, portrait: { ...values, [key]: e.target.value } } : p)
        })}/></label>)}
    </Panel>
  </>;
}

type Meet = Preparation["meets"][number];
function Priority({ value, set }: { value: Meet["priority"]; set: (v: Meet["priority"]) => void }) {
  return <select data-priority={value} aria-label="Priorité" value={value} onChange={e => set(e.target.value as Meet["priority"])}>
    <option value="A">A · Principale</option><option value="B">B · Secondaire</option><option value="C">C · Développement</option>
  </select>;
}

export function Calendar({ draft, prep, change, context, label }: Inputs) {
  const { meets } = prep;
  const { start, end } = draft.structure;
  const [index, setIndex] = useState<number>();
  const available = context?.meets.filter(e => !meets.some(m => m.eventId === e.id));
  function add(name: string, date: string, finish: string, eventId?: string) {
    change({ excludedMeetIds: prep.excludedMeetIds?.filter(id => id !== eventId), meets: [...meets, { name, start: date, end: finish, priority: "B", eventId, entries: [] }] });
    setIndex(meets.length);
  }
  return <>
    <h2>Calendrier compétitif</h2>
    {meets.map((m,i) => {
      const update = (v: Partial<Meet>) => change({
        meets: meets.map(a => a === m ? { ...m, ...v } : a),
        excludedMeetIds: m.eventId && "eventId" in v && !v.eventId
          ? [...(prep.excludedMeetIds ?? []), m.eventId] : prep.excludedMeetIds
      });
      return <details key={i} open={index === i} onToggle={e => {
        if (e.currentTarget.open) setIndex(i);
        else if (index === i) setIndex(undefined);
      }}>
        <summary><b data-priority={m.priority}>{m.priority}</b> {m.name || "Nouvelle compétition"} · {m.start}{m.end !== m.start && " – " + m.end}</summary>
        <label className="field">Compétition<input maxLength={200} value={m.name} onChange={e => update({ name: e.target.value })}/></label>
        <div className="pair">{(["start","end"] as const).map(k => <label key={k} className="field">{k === "start" ? "Début" : "Fin"}
          <input type="date" min={start} max={end} value={m[k]} onChange={e => {
            const d = e.target.value;
            if (d) update({ [k]: d, eventId: undefined, ...(k === "start" && m.end === m.start ? { end: d } : {}) });
          }}/></label>)}</div>
        <label className="field">Priorité<Priority value={m.priority} set={priority => update({ priority })}/></label>
        <p>Participants · {m.entries.length}</p>
        {draft.participants.map(({ athleteId }) => {
          const entry = m.entries.find(e => e.athleteId === athleteId);
          const rest = m.entries.filter(e => e !== entry);
          return <div className="lineItem" key={athleteId}><label><input type="checkbox" checked={!!entry}
            onChange={() => update({ entries: entry ? rest : [...rest,{ athleteId, priority: m.priority }] })}/> {label(athleteId)}</label>
            {entry && <Priority value={entry.priority} set={priority => update({ entries: [...rest, { athleteId, priority }] })}/>}</div>;
        })}
        <button className="link" onClick={() => { change({ meets: meets.filter(o => o !== m),
          excludedMeetIds: m.eventId ? [...(prep.excludedMeetIds ?? []), m.eventId] : prep.excludedMeetIds }); setIndex(undefined); }}>Supprimer</button>
      </details>;
    })}
    <button className="link" onClick={() => add("", start, start)}>+ Ajouter une compétition</button>
    {context && meets.some(m => m.eventId) && <p>Les compétitions du calendrier sont ajoutées automatiquement avec la priorité B par défaut.</p>}
    <label className="field">Importer du calendrier<select value="" disabled={!available?.length} onChange={e => {
      const item = available?.find(m => m.id === e.target.value);
      if (item) add(item.title, item.date, item.end, item.id);
    }}><option value="">{available?.length ? "Choisir une compétition" : "Aucune compétition disponible"}</option>
      {available?.map(m => <option key={m.id} value={m.id}>{m.title} · {m.date}</option>)}</select></label>
  </>;
}

const domains = { Technique: "TECHNICAL", Physique: "PHYSICAL", Mental: "MENTAL",
  "Tactique et stratégie compétitive": "TACTICAL", Performance: "TECHNICAL", "Développement du répertoire": "TECHNICAL" } as const;

function GoalList({ goals, save, due }: { goals: Goals; save: (values: Goals) => void; due: string }) {
  return <>
    {goals.map(g => {
      const set = (values: Partial<typeof g>) => save(goals.map(item => item === g ? { ...g, ...values } : item));
      return <div className="lineItem" key={g.id}><label className="field">{g.domain ?? "Objectif"}
        <input placeholder="Titre de l’objectif" maxLength={200} aria-label="Titre de l’objectif" value={g.title} onChange={e => set({ title: e.target.value })}/></label>
        <Panel title="Détails">
          <label className="field">Domaine<select value={g.domain} onChange={e => set({ domain: e.target.value, category: domains[e.target.value as keyof typeof domains] })}>
            {Object.keys(domains).map(name => <option key={name}>{name}</option>)}</select></label>
          <label className="field">Description<textarea maxLength={2000} value={g.description ?? ""} onChange={e => set({ description: e.target.value })}/></label>
          <label className="field">Indicateur de réussite<input maxLength={200} value={g.indicator ?? ""} onChange={e => set({ indicator: e.target.value })}/></label>
          <div className="pair">
            <label className="field">Valeur initiale<input type="number" value={g.baseline ?? ""} onChange={e => set({ baseline: e.target.value ? Number(e.target.value) : null })}/></label>
            <label className="field">Valeur cible<input type="number" value={g.target} onChange={e => set({ target: Number(e.target.value) })}/></label>
          </div>
          <label className="field">Unité<input maxLength={200} value={g.unit} onChange={e => set({ unit: e.target.value })}/></label>
          <label className="field">Échéance<input type="date" value={g.due} onChange={e => e.target.value && set({ due: e.target.value })}/></label>
          <label className="field">Priorité<Priority value={g.priority ?? "B"} set={priority => set({ priority })}/></label>
          <button className="link" onClick={() => save(goals.filter(a => a !== g))}>Supprimer l’objectif</button>
        </Panel></div>;
    })}
    <button className="link" onClick={() => save([...goals, { id: crypto.randomUUID(), title: "", category: "TECHNICAL",
      domain: "Technique", baseline: null, target: 0, unit: "", due, status: "PLANNED", priority: "B" }])}>+ Ajouter un objectif</button>
  </>;
}

export function Objectives({ draft, patch, label }: Inputs) {
  const [id, setId] = useState("");
  const member = draft.participants.find(p => p.athleteId === id) ?? draft.participants[0];
  return <>
    <h2>Objectifs de saison</h2>
    {draft.source !== "link" && <GoalList goals={draft.objectives ?? []} due={draft.structure.end} save={objectives => patch({ objectives })}/>}
    {member && <details><summary>Objectifs individuels</summary>
      <label className="field">Athlète<select value={member.athleteId} onChange={e => setId(e.target.value)}>
        {draft.participants.map(p => <option key={p.athleteId} value={p.athleteId}>{label(p.athleteId)}</option>)}</select></label>
      <GoalList goals={member.objectives ?? []} due={draft.structure.end}
        save={objectives => patch({ participants: draft.participants.map(p => p === member ? { ...p, objectives } : p) })}/>
    </details>}
  </>;
}
