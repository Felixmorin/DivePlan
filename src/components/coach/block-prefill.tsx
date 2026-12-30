import { useState } from "react";
import { importRows } from "./block-edit";
import { skillName, type Block, type Metrics, type Skill } from "./annual-block";

type Goal = Metrics["personal"][number];
type Props = {
  data:Metrics; block:Block; rows:Skill[]; goals:Goal[]; linked:Goal[]; individual:boolean;
  apply:(block:Block,goals:Goal[],summary:string)=>void;
  refresh:()=>void; cancel:()=>void; library:()=>void; copying:boolean;
};

export function BlockPrefill({data,block,rows,goals,linked,individual,apply,cancel,library,copying,refresh}:Props) {
  const [selected,setSelected] = useState<string[]>([]);
  const [protect,setProtect] = useState(true);
  const [sourceId,setSource] = useState(copying ? data.sources.filter(b => b.end < block.start).at(-1)?.id ?? data.sources[0]?.id : "");
  const [confirmed,confirmDates] = useState(false);
  const source = data.sources.find(b => b.id === sourceId);
  const annual = [...goals,...(individual ? data.common : [])].filter(g => !g.blockId && !g.week && g.status !== "CANCELLED" && !linked.some(l => l.id === g.id));
  // Propose an axis linked to a new objective if a local list already overrides inheritance.
  const goalIds = new Set(annual.filter(g => selected.includes("goal:"+g.id)).map(g => g.id));
  const skills:Skill[] = source ? (source.capabilities ?? []).filter((r:Skill) => !r.hidden) :
    data.axes.filter(a => !rows.some(r => r.axisId === a.id || skillName(r,data) === a.name))
      .map(a => ({id:a.id,axisId:a.id,area:a.kind,levels:[]}));
  const weeks = data.blockWeeks;
  const priorities = selected.includes("levels");
  const mismatch = priorities && source && source.weeks.length !== weeks.length;
  const chosen = skills.filter(r => selected.includes("row:"+r.id));
  const proposed = importRows(rows,chosen,source?.weeks ?? [],priorities ? weeks : [],!protect);
  const ids = [...goalIds];
  const matched = skills.filter(r => rows.some(other => other.id === r.id || r.axisId && r.axisId === other.axisId)).length;
  const count = proposed.added + proposed.changed + ids.length;
  function check(label:string,keys:string[]) {
    const on = !!keys.length && keys.every(key => selected.includes(key));
    return <label><input type="checkbox" checked={on} disabled={!keys.length} onChange={() => setSelected(on ?
      selected.filter(id => !keys.includes(id)) : [...new Set([...selected,...keys])])}/>{label}</label>;
  }
  function live(title:string,n:number) {
    return <label><input type="checkbox" disabled checked={!!n}/>{title} · {n} en liaison directe</label>;
  }
  function submit() {
    const personal = new Set(individual ? goals.map(g => g.id) : []);
    const links = ids.filter(id => !personal.has(id));
    const next = {...block};
    if (!protect && proposed.conflicts && !confirm("Remplacer "+proposed.conflicts+" priorité(s) de ce brouillon, y compris les éventuelles personnalisations ?")) return;
    if (links.length) next.goalIds = [...new Set([...(block.goalIds ?? []),...links])];
    if (proposed.added || proposed.changed) next.capabilities = proposed.next;
    apply(next,ids.some(id => personal.has(id)) ? goals.map(g => ids.includes(g.id) ? {...g,blockId:block.id} : g) : goals,
      proposed.added+" capacités, "+ids.length+" objectifs, "+proposed.changed+" priorités");
  }
  return <>
    <p>Les données liées suivent leur source à chaque actualisation.</p>
    <button type="button" onClick={refresh}>Actualiser les données liées</button>
    {live("Horaires et séances du groupe",data.total.adjusted.sessions)}
    {data.columns.length < data.weeks && <small>Comptages hebdomadaires pour les {data.columns.length} semaines affichées.</small>}
    {live("Compétitions et événements",data.competitions.length+data.breaks.length+data.camps.length)}
    {live("Cibles de volume existantes",data.columns.filter(c => c.adjusted.volume != null || c.reference != null).length)}
    {live("Évaluations programmées",data.columns.reduce((n,c) => n+c.tests.length,0))}
    <h3>Objectifs du plan annuel</h3>
    {check(linked.length+" associés · "+annual.length+" disponibles",annual.map(g => "goal:"+g.id))}
    {annual.map(g => <div key={g.id}>{check(g.title,["goal:"+g.id])}</div>)}
    <h3>Capacités</h3>
    {!source && data.axes.some(a => a.goalIds.some(id => goalIds.has(id))) &&
      <button type="button" onClick={() => setSelected([...new Set([...selected,...skills.filter(r =>
        data.axes.some(a => a.id === r.axisId && a.goalIds.some(id => goalIds.has(id)))).map(r => "row:"+r.id)])])}>
        Sélectionner les axes des objectifs cochés
      </button>}
    <small>{rows.length} dans le bloc · {matched} déjà associées à cette source</small>
    <label>Source<select value={sourceId ?? ""} onChange={e => {
      setSource(e.target.value); setSelected([]); confirmDates(false);
    }}>
      <option value="">Plan annuel</option>
      {data.sources.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select></label>
    {(["technical","physical","mental"] as const).map((area,i) => {
      const list = skills.filter(r => r.area === area || (area === "mental" && r.area === "tactical"));
      return <details key={area}>
        <summary>{["Techniques","Physiques","Mentales et tactiques"][i]} · {list.length}</summary>
        {check("Tout sélectionner",list.map(r => "row:"+r.id))}
        {list.map(r => <div key={r.id}>{check(skillName(r,data),["row:"+r.id])}</div>)}
      </details>;
    })}
    <button onClick={library}>Ajouter depuis la bibliothèque</button>
    {check("Priorités déjà planifiées · "+(source ? source.capabilities?.reduce((n,r) => n+r.levels.length,0) : rows.reduce((n,r) => n+r.levels.length,0)),
      source && source.capabilities?.some(r => r.levels.length) ? ["levels"] : [])}
    {source && priorities && <details>
      <summary>Correspondance des semaines · {source.weeks.length} vers {weeks.length}</summary>
      <p>Seules les lignes cochées sont copiées. Semaine 1 vers semaine 1, dans l’ordre du bloc.</p>
      {source.weeks.map((day,i) => <p key={day}>S{i+1} · {day} → {weeks[i] ?? "Exclue"}</p>)}
    </details>}
    {mismatch && <label><input type="checkbox" checked={confirmed} onChange={e => confirmDates(e.target.checked)}/>
      Confirmer les {Math.min(weeks.length,source.weeks.length)} premières semaines sur {source.weeks.length} source et {data.weeks} destination. Les autres semaines sont exclues.</label>}
    <label><input type="checkbox" checked={protect} onChange={e => setProtect(e.target.checked)}/>Ne pas écraser les valeurs déjà renseignées</label>
    <p aria-live="polite">Ajouts au brouillon · {proposed.added} capacités · {ids.length} objectifs · {proposed.changed} priorités.
      {" "}{proposed.conflicts} valeurs {protect ? "protégées" : "à remplacer"}.</p>
    <button onClick={cancel}>Annuler</button>
    <button disabled={!count || !!mismatch && !confirmed}
      onClick={submit}>Appliquer le préremplissage</button>
  </>;
}
