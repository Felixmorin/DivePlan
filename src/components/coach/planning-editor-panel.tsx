import { measurements, todayAt } from "./season-summary";
import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { Layers, MoreHorizontal, Trash2, X, Plus, Info, LockOpen, ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { saveSeason, competitionChoices } from "@/app/coach/planification/season-actions";
import { gaps } from "@/app/coach/planification/configuration/periods";
import { emptyPreparation } from "@/lib/annual-plan/preparation";
import { seasonWeeks, seasonUpdate, type SeasonUpdate, type Goals } from "@/lib/annual-plan/contracts";
import { checkStructure } from "@/lib/annual-plan/structure";
import { overlap, inside, type Period } from "@/lib/annual-plan/season";
import { useDraftNotice } from "./use-season-editor";
import { Tracking, FormGoal, type Panel } from "./season-editor";
import { planHref } from "@/lib/annual-plan/navigation";
import { meetHref, weekLink, type View } from "./season-timeline";
import { date, range, labels, disciplines } from "./season-format";
import { tone } from "./season-inspector";
import styles from "./planning-editor.module.css";

type Block = NonNullable<SeasonUpdate["structure"]>["blocks"][number];
type Phase = Block["phases"][number];
type Goal = Goals[number];
type Props = {
  view: View & { options: View["plan"][] };
  panel: Panel;
  navigate: (next?:Panel) => void;
  guardRef: RefObject<((action:()=>void)=>void) | null>;
  committed: (update:SeasonUpdate) => void;
  unlock: ()=>void;
  busy: boolean;
  preview: (value?:SeasonUpdate["structure"])=>void;
};

function Measurement({ view,goal }: { view:View; goal:Goal }) {
  const today = todayAt(view.season.checkedAt);
  const { series } = measurements(goal,view.season.results.filter(r => r.date <= today),view.season.development?.measures);
  const latest = series.at(-1);
  return <details open>
    <summary>{latest ? "Dernière mesure · " + latest.value + " " + goal.unit + " · " + date(latest.day) : "Aucune mesure liée"}</summary>
    {series.map((row,i) => <p key={i}>{date(row.day)} · {row.value} {goal.unit}</p>)}
  </details>;
}

function Dates({ value, change, parent }: {
  value:Period; change:(next:Period)=>void; parent?:Period
}) {
  return <div className={styles.pair}>{(["start","end"] as const).map(key =>
    <label key={key}>{key === "start" ? "Début" : "Fin"}
      <input type="date" required value={value[key]} min={parent?.start} max={parent?.end}
        onChange={e => change({ start:value.start,end:value.end,[key]:e.target.value })}/>
    </label>)}</div>;
}

function Priorities({ phase, update, choices }: {
  phase:Phase; update:(next:Phase)=>void; choices:string[]
}) {
  const [adding,setAdding] = useState(false);
  const current = phase.priorities ?? [];
  return <div className={styles.group}>
    <h3>Priorités d’entraînement<button aria-label="Ajouter une priorité" onClick={() => setAdding(!adding)}><Plus/></button></h3>
    <div className={styles.tags}>
      {current.map((name,i) => <button key={i} onClick={() => update({ ...phase,priorities:current.filter(p => p !== name) })}>
        {name}<X size={14}/></button>)}
      {!current.length && !adding && <small>À définir</small>}
    </div>
    {adding && <select aria-label="Priorité d’entraînement" value="" onChange={e => {
      update({ ...phase,priorities:[...current,e.target.value] });
      setAdding(false);
    }}><option value="" disabled>Choisir une priorité</option>
      {choices.filter(x => !current.includes(x)).map(x => <option key={x}>{x}</option>)}
    </select>}
  </div>;
}

type CalendarChoice = Awaited<ReturnType<typeof competitionChoices>>[number];

function CompetitionPicker({ view, choose }: { view: View; choose:(event:CalendarChoice)=>void }) {
  const [items,setItems] = useState<Awaited<ReturnType<typeof competitionChoices>>>();
  const [failed,fail] = useState(false);
  const { plan,season } = view;
  useEffect(() => {
    let active = true;
    competitionChoices(plan.groupId,season.planned.start,season.planned.end)
      .then(list => { if (active) setItems(list.filter(m => !season.competitionIds.includes(m.id))); })
      .catch(() => { if (active) fail(true); });
    return () => { active = false; };
  },[plan.groupId,season]);
  if (failed) return <p role="alert">Calendrier indisponible. Réessayez.</p>;
  if (!items) return <p role="status">Chargement du calendrier…</p>;
  if (!items.length) return <p>Aucune autre compétition disponible au calendrier.</p>;
  return <label>Compétition du calendrier<select required defaultValue="" onChange={e => {
    const event = items.find(m => m.id === e.target.value);
    if (event) choose(event);
  }}>
    <option disabled value="">Choisir une compétition</option>
    {items.map(m => <option key={m.id} value={m.id}>{m.title} · {date(m.date)}</option>)}
  </select></label>;
}

export function PlanningEditorPanel({ view,panel,navigate,guardRef,committed,unlock,busy,preview }: Props) {
  const { season,plan,state,options } = view;
  const { kind,blockId,phaseId,add } = panel;
  const [saving,transition] = useTransition();
  const [error,setError] = useState("");
  const [leave,setLeave] = useState<{ action:()=>void }>();
  const [closing,close] = useState(false);
  const [menu,setMenu] = useState(false);
  const [removed,remove] = useState(false);
  const scrollPanel = useRef<HTMLElement>(null);
  const router = useRouter();
  const recorded = useDraftNotice();
  const [id] = useState(() => crypto.randomUUID());
  const [original] = useState(season);
  const [structure,setStructure] = useState<NonNullable<SeasonUpdate["structure"]>>(() => {
    const base = original.structure;
    if (kind !== "edit" || !add) return base;
    const parent = base.blocks.find(b => b.id === blockId);
    const free = gaps(parent ?? original.planned,parent?.phases ?? base.blocks)[0];
    const next:Phase = { id:phaseId ?? id,name:"",start:panel.start ?? free?.start ?? parent?.start ?? original.planned.start,
      end:panel.end ?? free?.end ?? parent?.end ?? base.end };
    return { ...base,blocks:parent ? base.blocks.map(b => b === parent ? { ...b,phases:[...b.phases,next] } : b) :
      [...base.blocks,{ ...next,phases:[] }] };
  });
  const [volumes,setVolumes] = useState(original.volumeTargets);
  const [strength,setStrength] = useState(original.strength);
  const [competitions,setCompetitions] = useState(original.competitionIds);
  const local = plan.athleteId ? original.personalGoals : original.goals;
  const source = original.goals.find(g => g.id === panel.goalId);
  const [goal,setGoal] = useState<Goal|undefined>(() => source ?? (add && (kind === "goals" || kind === "indicator") ?
    { id,title:"",status:"PLANNED",due:original.planned.end,baseline:null,target:1,unit:"",category:"TECHNICAL",
      week:panel.week,blockId,competitionId:panel.meetId } : undefined));
  const [goalDirty,touch] = useState(false);
  const [valid,validate] = useState(true);
  const block = structure.blocks.find(b => b.id === (add && kind === "edit" && !phaseId ? id : blockId));
  const phase = block?.phases.find(p => p.id === phaseId);
  const period:Phase | undefined = phase ?? block;
  const week = state.weeks.find(w => w.start === panel.week) ?? state.week;
  const [chosen,setChosen] = useState<CalendarChoice>();
  const meet = add ? chosen && { ...chosen,location:null } : panel.meetId ? season.meets.find(m => m.id === panel.meetId) : undefined;
  const readOnly = season.locked || season.archived;
  const inherited = !!source && !local.some(g => g.id === source.id);
  const locked = readOnly || inherited || busy || saving || closing;
  const weeks = state.weeks.filter(w => overlap(w,period ?? structure));
  const sessions = season.sessions.filter(s => inside(s.date,week));
  const changed = structure !== original.structure && JSON.stringify(structure) !== JSON.stringify(original.structure);
  const volumeChange = volumes !== original.volumeTargets && JSON.stringify(volumes) !== JSON.stringify(original.volumeTargets);
  const strengthChange = strength !== original.strength && JSON.stringify(strength) !== JSON.stringify(original.strength);
  const goalChanged = goalDirty && (!source || !valid || JSON.stringify(source) !== JSON.stringify(goal));
  const dirty = changed || goalChanged || removed || volumeChange || strengthChange || competitions !== original.competitionIds;
  const editable = kind !== "tracking" && kind !== "people" && (kind !== "goals" || !!goal);
  const names = { edit:"la saison", goals:"l’objectif", indicator:"l’indicateur", week:"la semaine", volume:"le volume",
    competition:"la compétition", tracking:"Suivi de la saison", people:"Athlètes liés" };
  const title = editable ? (add ? "Ajouter " : "Modifier ") + (kind === "edit" && phase ? "la sous-phase" :
    kind === "edit" && block ? "le bloc" : names[kind]) : kind === "goals" ? "Objectifs de saison" : names[kind];
  const update: SeasonUpdate = { groupId:plan.groupId,planId:plan.planId,expected:original.revision,requestId:id };
  if (changed) update.structure = structure;
  if (volumeChange) update.volumes = volumes;
  if (strengthChange) update.strength = strength;
  if (competitions !== original.competitionIds) update.competitions = competitions;
  if (goal && (goalChanged || removed)) {
    update.goals = local.filter(g => g.id !== goal.id);
    if (!removed) update.goals.splice(source ? local.findIndex(g => g.id === goal.id) : local.length,0,goal);
  }
  let invalid = "";
  let impact:number[] = [];
  if (season.revision !== original.revision) invalid = "Version modifiée. Rouvrez le panneau pour actualiser les données.";
  else if (dirty) {
    try {
      if (changed) {
        impact = checkStructure(original,structure,state.weeks);
        if (structure.start !== original.structure.start || structure.end !== original.structure.end ||
            structure.weekStartsOn !== original.structure.weekStartsOn) {
          const available = new Set(seasonWeeks(structure).map(w => w.start));
          if (season.sessions.some(s => !inside(s.date,structure))) invalid = "Une séance planifiée dépasse les dates de saison.";
          else if (season.goals.some(g => !inside(g.due,structure))) invalid = "Vérifiez les échéances des objectifs de saison.";
          else if ([...volumes,...strength].some(v => !available.has(v.week)) || season.goals.some(g => g.week && !available.has(g.week)))
            invalid = "Une semaine liée à une cible ou à un objectif sortirait du calendrier.";
        }
      }
      if (changed && (structure.start !== original.structure.start || structure.end !== original.structure.end) && season.meets.some(m => m.date < structure.start || (m.end ?? m.date) > structure.end))
        invalid = "Une compétition dépasse les dates de la saison.";
      else if (!invalid && !seasonUpdate.safeParse(update).success) invalid = "Vérifiez les champs requis, les dates et les valeurs saisies.";
    } catch (e) { invalid = (e as Error).message; }
  }
  const canSave = dirty && !locked && !invalid && (valid || removed);
  const dateError = kind === "edit" && !removed && (invalid || error);
  useEffect(() => {
    scrollPanel.current?.focus({ preventScroll:true });
  },[]);
  useEffect(() => {
    preview(changed && !invalid && !removed ? structure : undefined);
    return () => preview(undefined);
  },[changed,invalid,removed,structure,preview]);

  function request(action:()=>void) {
    if (saving || closing || busy) return;
    if (dirty && !readOnly && !inherited) setLeave({ action });
    else action();
  }
  function dismiss() {
    close(true);
    preview(undefined);
    setTimeout(() => navigate(),matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150);
  }
  useEffect(() => {
    guardRef.current = request;
    function escape(e:KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (leave) setLeave(undefined);
      else if (menu) setMenu(false);
      else request(dismiss);
    }
    function unload(e:BeforeUnloadEvent) { e.preventDefault(); }
    window.addEventListener("keydown",escape);
    if (dirty) window.addEventListener("beforeunload",unload);
    return () => {
      guardRef.current = null;
      window.removeEventListener("keydown",escape);
      window.removeEventListener("beforeunload",unload);
    };
  });
  function go(next:Panel) { request(() => navigate(next)); }
  function save() {
    if (!canSave) return;
    if (plan.athleteId && impact.length && !window.confirm("Semaines planifiées concernées · " + impact.join(", ") +
      ". Les séances et les compétitions garderont leurs dates. Continuer ?")) return;
    setError("");
    transition(async () => {
      const result = await saveSeason(update).catch(() => ({ error:"Connexion interrompue. Réessayez." }));
      if ("error" in result) {
        setError(result.error ?? "Enregistrement impossible.");
        setLeave(undefined);
        return;
      }
      committed(update);
      recorded(update,true,!!season.publications.length);
      preview(undefined);
      if (leave) leave.action();
      else navigate();
      router.refresh();
    });
  }
  function change(next:typeof structure) {
    setError("");
    setStructure(next);
  }
  function put(next:Block) {
    const blocks = structure.blocks.filter(b => b.id !== next.id);
    blocks.push(next);
    change({ ...structure,blocks:blocks.sort((a,b) => a.start.localeCompare(b.start)) });
  }
  function putPhase(next:Phase) {
    if (!block) return;
    const phases = block.phases.filter(p => p.id !== next.id);
    phases.push(next);
    put({ ...block,phases:phases.sort((a,b) => a.start.localeCompare(b.start)) });
  }
  function discardItem() {
    if (!window.confirm("Supprimer cet élément du brouillon ?")) return;
    if (phase && block && !goal) put({ ...block,phases:block.phases.filter(p => p.id !== phase.id) });
    else if (!goal && block) change({ ...structure,blocks:structure.blocks.filter(b => b.id !== block.id) });
    remove(true);
    setMenu(false);
  }
  function newPeriod(parent?:Block) {
    const free = gaps(parent ?? season.planned,parent?.phases ?? season.structure.blocks)[0];
    navigate({ kind:"edit",add:true,blockId:parent?.id,phaseId:parent ? crypto.randomUUID() : undefined,
      start:free?.start,end:free?.end });
  }
  function adjustWeek(start:string,patch:Partial<typeof volumes[number]>) {
    const current = volumes.find(v => v.week === start);
    const item = { week:start,volume:null,...current,...patch };
    const rest = volumes.filter(v => v.week !== start);
    if (item.volume !== null || item.objective || item.sessions != null || item.notes) rest.push(item);
    setVolumes(rest.sort((a,b) => a.week.localeCompare(b.week)));
  }
  function weeklyVolume(start:string) {
    const target = volumes.find(v => v.week === start);
    const calculated = season.volumes.find(v => v.week === start);
    const week = season.weekly.find(w => w.key === start);
    if (week?.fromCalendar) {
      return <p key={start}>Plongeons planifiés · Piscine<br/>
        <strong>{week.current.dives?.toLocaleString("fr-CA")} {plan.athleteId ? "pour cet athlète" : "pour le groupe"}</strong>
        <br/>Total calculé à partir des blocs du calendrier.</p>;
    }
    return <label key={start}>Volume prévu · plongeons{!plan.athleteId && " par athlète"}
      <input type="number" min="0" step="1" placeholder={target ? "Automatique" : String(calculated?.volume ?? "Automatique")}
        value={target?.volume ?? ""} onChange={e => {
          adjustWeek(start,{ volume:e.target.value ? e.target.valueAsNumber : null });
        }}/>
    </label>;
  }
  function objectives(items:Goals, link:Partial<Panel> = {}) {
    return <div className={styles.group}>
      <h3>Objectifs associés<button disabled={locked} onClick={() => go({ ...link,kind:"goals",add:true })}><Plus/>Ajouter</button></h3>
      {items.map(g => <button className={styles.row} key={g.id} onClick={() => go({ kind:"goals",goalId:g.id })}>
        {g.title}<small>{labels[g.status]}</small></button>)}
    </div>;
  }
  function priorities() {
    const choices = new Set([...Object.values(disciplines),...season.goals.map(g => g.domain),
      ...structure.blocks.flatMap(b => b.phases.flatMap((p:Phase) => p.priorities ?? []))]);
    return period && <Priorities phase={period} update={next => {
      if (phase) putPhase(next);
      else if (block) put({ ...block,priorities:next.priorities });
    }} choices={[...choices].filter((v):v is string => !!v)}/>;
  }
  function periods() {
    if ((blockId && !block) || (phaseId && !phase)) return <p role="alert">Cette période a été supprimée.</p>;
    if (!block || !period) return <>
      <div className={styles.card}><Layers/><div><b>{structure.name}</b><small>{state.weeks.length} semaines</small></div></div>
      <label>Nom de la saison<input required maxLength={200} value={structure.name}
        onChange={e => change({ ...structure,name:e.target.value })}/></label>
      <Dates value={structure} change={dates => change({ ...structure,...dates })}/>
      {dateError && <p className={styles.fieldError}>{dateError}</p>}
      <label>Premier jour de la semaine<select value={structure.weekStartsOn}
        onChange={e => change({ ...structure,weekStartsOn:e.target.value === "0" ? 0 : 1 })}>
        <option value="1">Lundi</option><option value="0">Dimanche</option></select></label>
      <p>Les dates doivent couvrir les séances, les compétitions et les objectifs.</p>
      <section><h3>Blocs<button onClick={() => request(() => newPeriod())}><Plus/>Ajouter</button></h3>
        {structure.blocks.map(b => <button key={b.id} className={styles.row} onClick={() => go({kind:"edit",blockId:b.id})}>
          {b.name}<small>{range(b,false)}</small></button>)}</section>
      <button className={styles.row} onClick={() => go({kind:"volume"})}>Volumes hebdomadaires</button>
    </>;
    const choices = [...new Set(["Préparation générale","Préparation spécifique","Précompétition","Compétition","Transition",
      "Récupération","Développement technique",...structure.blocks.flatMap(b => b.type ? [b.type] : [])])];
    const updatePeriod = (patch:Partial<Phase>) => phase ? putPhase({ ...phase,...patch }) : put({ ...block,...patch });
    return <>
      <div className={styles.card} data-tone={tone(block)}>
        {phase ? <Layers/> : <i/>}
        <div>{phase && <small>Bloc parent</small>}<b>{block.name || "Nouveau bloc"}</b>
          <small>{phase ? range(block) : weeks.length + " semaines"}</small></div>
      </div>
      <label>{phase ? "Nom de la sous-phase" : "Nom du bloc"}
        <input required maxLength={200} value={period.name} onChange={e => updatePeriod({ name:e.target.value })}/></label>
      {!phase && <label>Type de bloc<select value={block.type ?? ""} onChange={e => put({ ...block,type:e.target.value || undefined })}>
        <option value="">Non précisé</option>{choices.map(t => <option key={t}>{t}</option>)}</select></label>}
      <Dates value={period} change={updatePeriod} parent={phase ? block : structure}/>
      {dateError && <p className={styles.fieldError}>{dateError}</p>}
      {period.start && period.end && period.end >= period.start && (phase ?
        <p>{weeks.length} semaines · {period.start >= block.start && period.end <= block.end ? "Dans les limites du bloc" : "Hors du bloc parent"}</p> :
        <div className={styles.duration}><span>{date(period.start)}</span>{weeks.length} semaines<span>{date(period.end)}</span></div>)}
      <label>Objectif principal<textarea maxLength={200} value={period.objective ?? ""}
        onChange={e => updatePeriod({ objective:e.target.value })}/></label>
      {phase ? <>
        {priorities()}
        <div className={styles.group}><h3>Semaines associées</h3><details><summary>{weeks.length} semaines</summary>
          {weeks.map(w => <button key={w.start} className={styles.row} onClick={() => go({kind:"week",week:w.start})}>
            S{w.number} · {range(w,false)}</button>)}</details></div>
      </> : <>
        <section><h3>Sous-phases<button onClick={() => request(() => newPeriod(block))}><Plus/>Ajouter</button></h3>
          {block.phases.map(p => <button key={p.id} className={styles.row}
            onClick={() => go({kind:"edit",blockId:block.id,phaseId:p.id})}>{p.name}
            <small>{range(p,false)} · {weeks.filter(w => overlap(w,p)).length} sem.</small></button>)}
          {!block.phases.length && <p className={styles.empty}>Aucune sous-phase définie</p>}
        </section>
        <section><h3>Entraînement</h3><button className={styles.row}
          onClick={() => go({kind:"volume",blockId:block.id})}>Volume hebdomadaire <u>Définir</u></button>
          {season.strength.filter(s => weeks.some(w => w.start === s.week)).map(s =>
            <button className={styles.row} key={s.week} onClick={() => go({kind:"week",week:s.week})}>{date(s.week)} · {s.focus}</button>)}
        </section>
        {priorities()}
        {objectives(season.goals.filter(g => g.blockId === block.id),{ blockId:block.id })}
      </>}
    </>;
  }
  function training() {
    if (kind === "volume") return <>
      <div className={styles.card}><Layers/><div><b>{block?.name ?? structure.name}</b><small>{range(period ?? structure)}</small></div></div>
      {weeks.map(w => <div key={w.start} className={styles.group}>
        <button className={styles.row} onClick={() => go({kind:"week",week:w.start})}>S{w.number} · {range(w,false)}</button>
        {weeklyVolume(w.start)}</div>)}
    </>;
    const target = volumes.find(v => v.week === week.start);
    const parent = season.blocks.find(b => overlap(b,week));
    const sub = parent?.phases.filter(p => overlap(p,week));
    return <>
      <div className={styles.card}><Layers/><div><b>Semaine {week.number} · {range(week,false)}</b>
        <small>{[parent?.name,...(sub ?? []).map(p => p.name)].filter(Boolean).join(" / ") || "Hors bloc"}</small></div></div>
      <label>Semaine<select value={week.start} onChange={e => go({kind:"week",week:e.target.value})}>
        {state.weeks.map(w => <option key={w.start} value={w.start}>S{w.number} · {range(w)}</option>)}</select></label>
      <label>Objectif hebdomadaire<textarea maxLength={200} value={target?.objective ?? ""}
        onChange={e => adjustWeek(week.start,{objective:e.target.value || undefined})}/></label>
      <label>Nombre de séances prévu<input type="number" min="0" step="1" placeholder={String(sessions.length)}
        value={target?.sessions ?? ""} onChange={e => adjustWeek(week.start,{sessions:e.target.value ? e.target.valueAsNumber : undefined})}/></label>
      {weeklyVolume(week.start)}
      <p>La cible de séances est indépendante des créneaux du calendrier.</p>
      <label>Notes du coach<textarea maxLength={2000} value={target?.notes ?? ""}
        onChange={e => adjustWeek(week.start,{notes:e.target.value || undefined})}/></label>
      <label>Priorité S&amp;C<input maxLength={200} value={strength.find(s => s.week === week.start)?.focus ?? ""}
        onChange={e => {
          const rest = strength.filter(s => s.week !== week.start);
          if (e.target.value) rest.push({week:week.start,focus:e.target.value});
          setStrength(rest.sort((a,b) => a.week.localeCompare(b.week)));
        }}/></label>
      {objectives(season.goals.filter(g => g.week === week.start),{week:week.start})}
      <details><summary>{sessions.length} séance(s) prévue(s)</summary>
        {sessions.map((s,i) => <p key={i}>{date(s.date,false)} · {s.time} · {s.content} · {s.duration} min
          {s.volume != null && " · " + s.volume + " plongeons"}</p>)}</details>
      <a href={weekLink(view,week.number)}>Répartition des activités et notes de séance →</a>
    </>;
  }
  function competition() {
    const picker = add && <CompetitionPicker view={view} choose={event => {
      setChosen(event);
      setCompetitions([...original.competitionIds,event.id]);
      change(original.structure);
    }}/>;
    if (!meet) return picker || <p>Compétition indisponible.</p>;
    const preparation = structure.preparation ?? emptyPreparation();
    const current = meet.id ? preparation.meets.find(m => m.eventId === meet.id) : undefined;
    const entry = current?.entries.find(a => a.athleteId === plan.athleteId);
    return <>
      {picker}
      <div className={styles.card}><div><b>{meet.title}</b><small>{date(meet.date)}{meet.end && meet.end !== meet.date && " – " + date(meet.end)}</small></div></div>
      <p>{"location" in meet && meet.location || "Lieu à confirmer"} · Dates fixes du calendrier</p>
      <label>Priorité<select disabled={!meet.id || (!!plan.athleteId && !!current?.entries.length && !entry)} value={entry?.priority ?? current?.priority ?? ""} onChange={e => {
        const priority = e.target.value as "A"|"B"|"C";
        const next = current ?? { name:meet.title,start:meet.date,end:meet.end ?? meet.date,eventId:meet.id,entries:[],priority };
        const updated = entry ? { ...next,entries:next.entries.map(a => a === entry ? { ...a,priority } : a) } : { ...next,priority };
        change({ ...structure,preparation:{ ...preparation,meets:[...preparation.meets.filter(m => m !== current),updated] } });
      }}><option disabled value="">À définir</option>
        <option value="A">◆ A · Principale</option><option value="B">◇ B · Secondaire</option><option value="C">◇ C · Préparation</option>
      </select></label>
      {current?.entries.filter(a => !plan.athleteId || a.athleteId === plan.athleteId).map(a => <p key={a.athleteId}>{options.find(o => o.athleteId === a.athleteId)?.label ?? "Athlète inscrit"} · {a.priority}</p>)}
      {!add && objectives(season.goals.filter(g => g.competitionId === meet.id),{meetId:meet.id})}
      {!add && <a href={meetHref(view,meet)}>Épreuves et résultats →</a>}
    </>;
  }
  function content() {
    switch (kind) {
      case "people": {
        const athletes = options.filter(o => o.templateId === plan.planId);
        return athletes.length ? athletes.map(o => <a key={o.planId} href={planHref(o,"season",state.week.number,state.block?.id)}>{o.label} · {o.name}</a>) :
          <p>Aucun athlète lié.</p>;
      }
      case "tracking": return <Tracking view={view}/>;
      case "edit": return periods();
      case "competition": return competition();
      case "week":
      case "volume": return training();
      case "indicator":
      case "goals":
        if (!goal) return <>
          {objectives(season.goals)}
          <Tracking view={view}/>
        </>;
        return <>
          <div className={styles.card}><div><b>{goal.title || "Nouvel objectif"}</b>
            <small>{goal.measureMode === "quality" ? goal.indicator ?? "Qualitatif" : (goal.baseline ?? "Départ inconnu")+" → "+goal.target+" "+goal.unit} · {labels[goal.status]}</small>
          </div></div>
          {!add && <Measurement view={view} goal={goal}/>}
          <FormGoal value={goal} view={view} id="planning-goal" change={next => {
            setGoal(next);
            touch(true);
          }}/>
          {!add && <button className={styles.row} onClick={() => go({ kind:kind === "indicator" ? "goals" : "indicator",goalId:goal.id })}>
            {kind === "indicator" ? "Objectif associé" : "Indicateur associé"}</button>}
        </>;
    }
  }
  const canRemove = !add && !removed && (goal || (kind === "edit" && block));
  return <aside ref={scrollPanel} tabIndex={-1} className={styles.panel} aria-labelledby="editor-title" data-closing={closing}>
    <header>
      <div><nav aria-label="Fil d’Ariane">
        <button onClick={() => go({kind:"edit"})}>Saison</button>
        {phase && block ? <> / <button onClick={() => go({kind:"edit",blockId})}>{block.name}</button></> :
          block && kind === "edit" ? " / Bloc" : " / " + structure.name}
      </nav><h2 id="editor-title">{title}</h2></div>
      {canRemove && !locked && <div onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false); }}>
        <button aria-label="Options" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal/></button>
        {menu && <button className={styles.delete} onClick={discardItem}><Trash2/>Supprimer</button>}
      </div>}
      <button aria-label="Fermer" disabled={saving} onClick={() => request(dismiss)}><X/></button>
    </header>
    <div className={styles.body}
      onChange={e => {
        setError("");
        if (goal) {
          touch(true);
          const form = (e.target as HTMLInputElement).form;
          if (form) validate(form.matches(":valid"));
        }
      }}>
      {readOnly && <div className={styles.row}>Lecture seule
        {!season.archived && <button disabled={busy} onClick={unlock}><LockOpen/>Déverrouiller</button>}</div>}
      {inherited && <p>Objectif commun · Modification dans le modèle du groupe.</p>}
      {plan.templateId && season.inherited.some(k => k in update) && <p role="status">Les sections héritées modifiées seront personnalisées pour cet athlète.</p>}
      <fieldset disabled={locked || removed}>{content()}</fieldset>
    </div>
    <footer>
      {leave ? <div role="alert"><b>Enregistrer les modifications avant de continuer ?</b>
        <button disabled={saving} onClick={() => setLeave(undefined)}><ArrowLeft/>Continuer l’édition</button></div> :
        error || invalid ? <p role="alert">{error || invalid}</p> :
        removed ? <p>Suppression en attente d’enregistrement.</p> :
        !!impact.length ? <p>{impact.length} semaine(s) déjà planifiée(s) concernée(s).</p> :
        editable && !locked && <p><Info/>{phase ? "Les dates doivent rester dans le bloc parent." :
          "Les modifications seront incluses à la prochaine publication."}</p>}
      <div className={styles.controls}>
        <button disabled={saving} onClick={() => leave ? leave.action() : request(dismiss)}>
          {leave ? "Abandonner" : editable && !locked ? "Annuler" : "Fermer"}</button>
        {editable && !readOnly && !inherited && <button disabled={!canSave} onClick={save}>
          {saving ? "Enregistrement…" : "Enregistrer"}</button>}
      </div>
    </footer>
  </aside>;
}
