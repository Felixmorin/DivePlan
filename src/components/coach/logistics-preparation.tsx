import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Schedule, Interruptions } from "@/app/coach/planification/configuration/training";
import { schedulePreview, preparation, preparationError, type Preparation } from "@/lib/annual-plan/preparation";
import type { EditorProps, Save } from "./season-logistics";
import { date } from "./season-format";
import css from "./season-logistics.module.css";

type Props=EditorProps & {
  mode:"schedule"|"facilities"|"availability";save:Save;today:string;resources:string[];
  restrict:(name:string)=>void;submit:(work:()=>Promise<void>)=>void;
};

export function PreparationEditor({mode,prep,data,view,save,today,resources,restrict,submit}:Props) {
  const {season,plan}=view;
  const [draft,setDraft]=useState(prep);
  const [resource,setResource]=useState("");
  const [message,report]=useState("");
  const [impact,preview]=useState<ReturnType<typeof schedulePreview>>();
  const [working,wait]=useState(false);
  const tomorrow=new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
  const first=tomorrow>data.start ? tomorrow : data.start;
  const [from,select]=useState(first);
  const dirty=JSON.stringify(draft)!==JSON.stringify(prep);
  function change(values:Partial<Preparation>) {
    setDraft({...draft,...values});
    preview(undefined);
    report("");
  }
  const fields={draft:{groupId:plan.groupId,structure:season.structure},prep:draft,change};
  function inspect() {
    try {
      const parsed=preparation.safeParse(draft);
      if (!parsed.success) return report("Vérifiez les heures, le matériel et les durées.");
      const issue=preparationError(parsed.data,season.structure);
      if (issue) return report(issue);
      preview(schedulePreview({structure:season.structure,slots:data.slots},parsed.data,from));
    } catch (e) { report(e instanceof Error ? e.message : "Vérifiez les séances."); }
  }
  return <>
    {mode==="schedule" && <Schedule {...fields} run={async work=>{
      wait(true);
      try { await work(); } finally { wait(false); }
    }}/>}
    {mode==="availability" && <Interruptions {...fields}/>}
    {mode==="facilities" && <>
      <form onSubmit={e=>{
        e.preventDefault();
        if (resource.trim()) change({facilities:[...new Set([...draft.facilities,resource.trim()])]});
        setResource("");
      }}><label>Installation ou matériel<input maxLength={100} required value={resource} onChange={e=>setResource(e.target.value)}/></label>
        <button type="submit"><Plus size={16}/>Ajouter</button></form>
      {[...new Set([...resources.filter(r=>!prep.facilities.includes(r)),...draft.facilities])].map(r=>
        <div key={r} className={css.bar}><b>{r}</b>
          <button disabled={dirty} onClick={()=>restrict(r)}>Signaler une indisponibilité</button>
          {draft.facilities.includes(r) && <button aria-label={"Retirer "+r} onClick={()=>change({
            facilities:draft.facilities.filter(f=>f!==r)
          })}><X size={16}/></button>}
        </div>)}
      {dirty && <p>Enregistrez les ressources avant de déclarer une indisponibilité.</p>}
    </>}
    {mode!=="facilities" && first<=season.structure.end &&
      <label>Appliquer à compter du<input type="date" required min={first} max={season.structure.end} value={from}
        onChange={e=>{select(e.target.value);preview(undefined);}}/></label>}
    {message && <p role="alert">{message}</p>}
    <button disabled={!dirty || working || !from || from<first} onClick={inspect}>Prévisualiser</button>
    {impact && <div className={css.review}>
      <strong>{impact.changed.length} journée(s) modifiée(s) · {impact.preserved.length} personnalisée(s) ou liée(s) conservée(s)</strong>
      {impact.changed.length>0 && <details><summary>Voir les séances</summary>
        {impact.changed.map(day=>{
          const sessions=(rows:typeof data.slots)=>rows.filter(s=>s.date===day).map(s=>s.time+" · "+s.duration+" min").join(", ") || "Repos";
          return <p key={day}>{date(day)} · {sessions(data.slots)} → {sessions(impact.slots)}</p>;
        })}</details>}
      {plan.athleteId ? <p>Les sections modifiées seront personnalisées pour {plan.label}.</p> :
        <p>{season.affected} plan(s) déjà concerné(s) par le brouillon. La publication présentera les effets individuels avant diffusion.</p>}
      <button className={css.primary} onClick={()=>submit(()=>save(draft,undefined,impact.changed.length ? from : undefined))}>Confirmer et enregistrer</button>
    </div>}
  </>;
}
