import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, X } from "lucide-react";
import Link from "@/components/ui/app-link";
import { useToast } from "@/components/ui/toast-provider";
import { toMontrealDateTimeInputValue } from "@/lib/timezone";
import { saveSeason } from "@/app/coach/planification/season-actions";
import { PlanDatePicker } from "@/app/coach/planification/configuration/dates";
import { Blocks, type Removal } from "@/app/coach/planification/configuration/blocks";
import { checkStructure } from "@/lib/annual-plan/structure";
import { structureError } from "@/app/coach/planification/configuration/periods";
import wizard from "@/app/coach/planification/configuration/wizard.module.css";
import type { Goals, SeasonUpdate } from "@/lib/annual-plan/contracts";
import { metrics, date, range, values, number, labels, sectionNames, disciplines, goalKinds } from "./season-format";
import { meetHref, weekLink, type View } from "./season-timeline";
import { planHref, type PlanOption } from "@/lib/annual-plan/navigation";
import styles from "./annual-season.module.css";

export type Panel = { add?: boolean; goalId?: string; publication?: { data: SeasonUpdate; preview: Preview; saved: (revision: number) => void }; kind: "goals" | "edit" | "people" | "tracking"; blockId?: string; phaseId?: string };
type Goal = Goals[number];
type Preview = NonNullable<Extract<Awaited<ReturnType<typeof saveSeason>>, { preview: unknown }>["preview"]>;
type Edit = { blockId: string; phase: NonNullable<SeasonUpdate["structure"]>["blocks"][number]["phases"][number] };

function Tracking({ view }: { view: View }) {
  const { season, plan } = view;
  const { results, absences, initial, completed, planned } = season;
  return <div className={styles.tracking}>
    <h3>Suivi des séances liées</h3>
      {Object.values(metrics).map((name, i) => <p key={name}>{name} · Initial {values(initial)[i]} · Ajusté {values(planned)[i]} · Réalisé {i === 3 ? "indisponible" : values(completed)[i]}</p>)}
      {absences.length > 0 && <p>Absences enregistrées · {absences.map(day => date(day)).join(", ")}</p>}
      {results.map((r, i) => <p key={i}>Simulation du {date(r.date)} · Score {r.score == null ? "incomplet" : number.format(r.score)} · DD total {r.difficulty == null ? "inconnu" : number.format(r.difficulty)}</p>)}
      {!results.length && <p>{plan.athleteId ? "Aucun score ni DD de simulation disponible." : "Scores et DD disponibles en vue Athlète."}</p>}
      <p>Sources · Plan initial et révision {season.revision}, calendrier actuel et séances liées consultés le {toMontrealDateTimeInputValue(new Date(season.checkedAt)).replace("T", " à ")} (Montréal).</p>
      {plan.templateId && <p>Personnalisé · {Object.entries(sectionNames).filter(([k]) => k !== "commonGoals" && !season.inherited.includes(k)).map(([, name]) => name).join(", ") || "Aucune section"}</p>}
      {season.inherited.length > 0 && <p>Hérité du groupe · {Object.entries(sectionNames).filter(([key]) => season.inherited.includes(key)).map(([, name]) => name).join(", ")}</p>}
    </div>;
}

function FormGoal({ value, change, view, id }: {
  value: Goal; change: (next: Goal) => void; view: View; id: string;
}) {
  const { season, state } = view;
  function field(key: "title"|"unit"|"due"|"baseline"|"target"|"evidence", text: string, type = "text") {
    const numeric = type === "number";
    return <label>{text}<input type={type} name={key} required={key !== "baseline" && key !== "evidence"}
      min={key === "due" ? season.planned.start : undefined} max={key === "due" ? season.planned.end : undefined}
      maxLength={200} step={numeric ? "any" : undefined} defaultValue={value[key] ?? ""}/></label>;
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const str = (name: string) => String(data.get(name) ?? "").trim();
    const next: Goal = { ...value, title: str("title"), target: Number(str("target")), unit: str("unit"),
      due: str("due"), baseline: str("baseline") ? Number(str("baseline")) : null,
      category: str("category") as Goal["category"], status: str("status") as Goal["status"] };
    for (const key of ["description","indicator","domain"] as const) {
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
  return <form id={id} className={styles.form} onSubmit={submit}>
    {field("title","Objectif")}
    <label>Description<textarea name="description" maxLength={2000} defaultValue={value.description}/></label>
    <label>Indicateur de réussite<input name="indicator" maxLength={200} defaultValue={value.indicator}/></label>
    <label>Domaine<input name="domain" maxLength={200} defaultValue={value.domain}/></label>
    {choices("priority","Priorité",{ "":"Non définie", A:"A", B:"B", C:"C" },value.priority)}
    <div className={styles.pair}>
      {choices("kind","Type",{ "": "Non précisé", ...goalKinds },value.kind)}
      {choices("category","Catégorie",disciplines,value.category)}
      {field("baseline","Départ","number")}{field("target","Cible","number")}
      {field("unit","Unité")}{field("due","Échéance","date")}
    </div>
    {choices("blockId","Bloc",{ "": "Toute la saison", ...Object.fromEntries(season.blocks.map(b => [b.id,b.name])) },value.blockId)}
    {choices("competitionId","Compétition",{ "": "Aucune", ...Object.fromEntries(season.meets.map(e => [e.id,e.title + " · " + date(e.date)])) },value.competitionId)}
    {choices("week","Semaine",{ "": "Toutes", ...Object.fromEntries(state.weeks.map(w => [w.start,"S" + w.number + " · " + range(w)])) },value.week)}
    {choices("status","Statut",labels,value.status)}
    <label>Preuve de réalisation<textarea name="evidence" maxLength={2000} defaultValue={value.evidence}
      placeholder="Requise si atteint sans évaluation"/></label>
  </form>;
}

export function SeasonSheet({ view, options, panel, dismiss, locked, committed }: { view: View; options: PlanOption[];
  panel: Panel; locked: boolean; committed: (next: SeasonUpdate) => void; dismiss: () => void }) {
  const { plan, season, state } = view;
  const isGroup = !plan.athleteId;
  const common = season.goals.slice(season.personalGoals.length);
  const followers = options.filter(o => o.templateId === plan.planId);
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, transition] = useTransition();
  const [structure, setStructure] = useState(season.structure);
  const [expanded, expand] = useState(panel.blockId ?? "");
  const [editing, setEditing] = useState<Edit | undefined>(() => {
    const phase = season.structure.blocks.find(b => b.id === panel.blockId)?.phases.find(p => p.id === panel.phaseId);
    return phase && panel.blockId ? { blockId: panel.blockId, phase } : undefined;
  });
  function newGoal(): Goal {
    return {
            id: crypto.randomUUID(), title: "", status:"PLANNED", due:season.planned.end, baseline:null, target:1, unit:"", category:"TECHNICAL"
          };
  }
  const [goal, setGoal] = useState<Goal | undefined>(() => (panel.goalId && !locked ? (isGroup ? common : season.personalGoals).find(g => g.id === panel.goalId) : undefined) ?? (panel.add && !locked ? newGoal() : undefined));
  const [request, setRequest] = useState<SeasonUpdate | undefined>(panel.publication?.data);
  const [preview, setPreview] = useState<Preview | undefined>(panel.publication?.preview);
  const [error, setError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [undo, setUndo] = useState<Removal>();
  const router = useRouter();
  const { notify } = useToast();
  const dirty = structure !== season.structure || !!goal || !!editing;
  const [closing, setClosing] = useState(false);
  const title = preview ? "Confirmer les modifications du groupe" : goal ? "Objectif de saison" :
    { goals: "Objectifs de saison", edit: "Modifier le plan", people: "Athlètes liés", tracking: "Suivi de la saison" }[panel.kind];
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(undefined),5000);
    return () => clearTimeout(timer);
  }, [undo]);

  function close() {
    if (closing || status || (dirty && !window.confirm("Abandonner les modifications en cours ?"))) return;
    setClosing(true);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) dismiss();
    else setTimeout(dismiss,200);
  }
  function save(data: SeasonUpdate, token?: string) {
    if (status || locked) return;
    setError("");
    setRequest(data);
    transition(async () => {
      const result = await saveSeason(data,token).catch(() => ({ error:"Connexion interrompue. Réessayez." }));
      if ("error" in result) {
        notify("Impossible d'enregistrer les modifications. Réessayez.","error");
        setError(result.error);
        requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>("[role=alert]")?.scrollIntoView({ block:"nearest" }));
        return;
      }
      if ("preview" in result && result.preview) {
        setAgreed(false);
        setPreview(result.preview);
        dialog.current?.scrollTo(0,0);
        return;
      }
      if (panel.publication) panel.publication.saved(result.saved.revision);
      else committed(data);
      notify("Plan annuel mis à jour");
      dismiss();
      router.refresh();
    });
  }
  function submit(update: Pick<SeasonUpdate,"structure"|"goals">) {
    if (update.structure && update.structure.blocks !== season.structure.blocks) {
      try {
        const impacted = checkStructure(season,update.structure,state.weeks);
        if (impacted.length && !window.confirm("Semaines déjà planifiées · " + impacted.map(n => "S" + n).join(", ") +
          ". Les activités et les compétitions conserveront leurs dates. Continuer ?")) return;
      } catch (e) {
        setError((e as Error).message);
        return;
      }
    }
    save({ groupId:plan.groupId, planId:plan.planId, expected:season.revision, requestId:crypto.randomUUID(), ...update });
  }
  function changeGoal(next?: Goal) {
    setRequest(undefined);
    if (next && (!next.title || !next.unit || (next.status === "ACHIEVED" && !next.evidence && !next.evaluationId)))
      return setError("Renseignez le titre, l’unité et une preuve pour un objectif atteint.");
    const local = isGroup ? common : season.personalGoals;
    const modified = local.filter(g => g.id !== goal?.id);
    if (next) {
      const index = local.findIndex(g => g.id === next.id);
      modified.splice(index < 0 ? modified.length : index, 0, next);
      setGoal(next);
    }
    submit({ goals: modified });
  }
  function change(blocks: typeof structure.blocks) {
    setError("");
    setStructure({ ...structure, blocks });
  }
  function remove(item: Removal) {
    if (!window.confirm("Confirmer la suppression de cet élément ?")) return;
    const { block, phase } = item;
    setUndo(item);
    if (editing?.blockId === block.id && (!phase || editing.phase.id === phase.id)) setEditing(undefined);
    change(phase ? structure.blocks.map(b => b === block ? { ...b, phases:b.phases.filter(p => p !== phase) } : b)
      : structure.blocks.filter(b => b !== block));
  }
  function restore() {
    if (!undo) return;
    const blocks = [...structure.blocks];
    const { phase, block, index } = undo;
    if (phase) {
      const i = blocks.findIndex(b => b.id === block.id);
      if (i < 0) return;
      const phases = [...blocks[i].phases];
      phases.splice(index,0,phase);
      blocks[i] = { ...blocks[i], phases };
    } else blocks.splice(index,0,block);
    change(blocks);
    setUndo(undefined);
  }

  function entry(g: Goal, personal: boolean) {
    const block = season.blocks.find(b => b.id === g.blockId);
    const meet = season.meets.find(e => e.id === g.competitionId);
    const week = state.weeks.find(w => w.start === g.week);
    const editable = !locked && (personal || isGroup);
    return <article key={g.id} className={styles.goal}>
      <h3>{g.title}</h3>
      <p>{g.kind ? goalKinds[g.kind] + " · " : ""}{disciplines[g.category]} · {labels[g.status]}</p>
      <p>{g.baseline ?? "Départ inconnu"} → {g.target} {g.unit} · {date(g.due)}</p>
      {g.evidence && <p>{g.evidence}</p>}
      {g.evaluationId && <p>Évaluation associée</p>}
      <div className={styles.goalLinks}>
        {block && <Link href={planHref(plan,"block",block.weeks[0],block.id)}>{block.name}</Link>}
        {meet && <Link href={meetHref(view,meet)}>{meet.title}</Link>}
        {week && <Link href={weekLink(view,week.number,block?.id)}>Semaine {week.number}</Link>}
        {editable ? <button type="button" onClick={() => { setError(""); setGoal(g); }}><Pencil size={15}/>Modifier</button> :
          <span>Hérité du groupe</span>}
      </div>
    </article>;
  }

  const invalid = panel.kind === "edit" && (!structure.name.trim() ? "Nommez la saison." : structureError(structure));
  const canSave = !status && !editing && !invalid && structure !== season.structure;
  return <dialog className={styles.sheet} data-wide={panel.kind === "edit" || !!preview} ref={dialog}
    data-closing={closing} aria-labelledby="season-sheet-title" onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === dialog.current) close(); }}>
    <div className={styles.sheetBody}>
      <header><h2 id="season-sheet-title">{title}</h2>
        <button type="button" aria-label="Fermer" disabled={status} onClick={close}><X/></button>
      </header>
      <fieldset disabled={status || closing} onChange={() => { if (!preview && error) { setError(""); setRequest(undefined); } }}>
        {preview ? <>
          <p>{preview.impacts.length} athlète(s) concerné(s). Les réglages individuels sont conservés.</p>
          {preview.impacts.map(impact => <article className={styles.goal} key={impact.planId}>
            <h3>{options.find(p => p.planId === impact.planId)?.label ?? "Athlète du groupe"}</h3>
            <p>{range({start:impact.effectiveFrom,end:impact.end})}</p>
            <p>Personnalisations conservées · {impact.custom.map(key => sectionNames[key]).join(", ") || "Aucune"}</p>
            {impact.problem && <p role="alert">{impact.problem}</p>}
          </article>)}
          <label className={styles.consent}><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)}/>
            Je confirme les modifications pour le groupe et les athlètes indiqués.</label>
          <div className={styles.controls}>
            <button type="button" onClick={() => { if (panel.publication) return dismiss(); setPreview(undefined); setRequest(undefined); setError(""); }}>Précédent</button>
            <button type="button" className={styles.primary} disabled={!agreed || preview.impacts.some(p => p.problem)}
              onClick={() => save(request!, preview.confirmation)}>Enregistrer</button>
          </div>
        </> : panel.kind === "goals" ? goal ? <>
          <FormGoal view={view} value={goal} change={changeGoal} id="season-goal"/>
          <div className={styles.controls}>
            {(isGroup ? common : season.personalGoals).some(g => g.id === goal.id) && <button type="button" className={styles.remove}
              onClick={() => { if (window.confirm("Supprimer cet objectif de saison ?")) changeGoal(); }}><Trash2 size={16}/>Supprimer</button>}
            <button type="button" onClick={() => { setGoal(undefined); setRequest(undefined); setError(""); }}>Annuler</button>
            <button type="submit" form="season-goal" className={styles.primary}>{isGroup ? "Prévisualiser" : "Enregistrer"}</button>
          </div>
        </> : <>
          <p>{season.goals.filter(g => g.status === "ACHIEVED").length} atteint(s) sur {season.goals.filter(g => g.status !== "CANCELLED").length} actifs</p>
          <button type="button" disabled={locked} className={styles.primary} onClick={() => setGoal(newGoal())}><Plus size={18}/>Ajouter un objectif</button>
          {season.personalGoals.map(g => entry(g,true))}
          {common.map(g => entry(g,false))}
          {!isGroup && !!common.length && <p>Les objectifs communs se modifient dans le modèle du groupe.</p>}
          <Tracking view={view}/>
        </> : panel.kind === "people" ? <>
          <p>Les séances du modèle sont comptées une seule fois. Les présences se consultent sur chaque plan individuel.</p>
          {followers.map(p => <div key={p.planId} className={styles.goal}>
            <Link href={planHref(p,"season",state.week.number,state.block?.id)}>{p.label} · {p.name}</Link>
          </div>)}
          {!followers.length && <p>Aucun athlète rattaché.</p>}
        </> : panel.kind === "tracking" ? <Tracking view={view}/> : <>
          <div className={wizard.wizard} data-season-editor>
            <p>Les dates doivent couvrir les créneaux, les compétitions et les objectifs déjà planifiés.</p>
            <label className="field">Nom de la saison<input required maxLength={200} value={structure.name}
              onChange={e => setStructure({ ...structure,name:e.target.value })}/></label>
            <div className="datePair">{(["start","end"] as const).map(key =>
              <PlanDatePicker key={key} label={key === "start" ? "Début de saison" : "Fin de saison"}
                value={structure[key]} fallback={season.planned.start} change={value => setStructure({ ...structure,[key]:value })}/>)}</div>
            <label className="field">Premier jour de la semaine
              <select value={structure.weekStartsOn} onChange={e => setStructure({ ...structure, weekStartsOn: e.target.value === "0" ? 0 : 1 })}>
                <option value={1}>Lundi</option><option value={0}>Dimanche</option>
              </select>
            </label>
            {season.inherited.includes("structure") && <p>La modification des blocs personnalisera cette section pour cet athlète.</p>}
            <Blocks structure={structure} embedded change={change} expanded={expanded} expand={expand} locked={false}
              remove={remove} edit={editing} setEdit={setEditing}/>
            {undo && <button type="button" className="link" onClick={restore}>Annuler la suppression</button>}
            {invalid && <p role="alert">{invalid}</p>}
          </div>
          {isGroup && <p>La prévisualisation vérifie les dates et les surcharges des plans liés avant enregistrement.</p>}
          <div className={styles.controls}><button type="button" className={styles.primary} disabled={!canSave}
            onClick={() => submit({ structure })}>{isGroup ? "Prévisualiser les effets" : "Enregistrer"}</button></div>
        </>}
      </fieldset>
      {status && <p role="status">Vérification en cours…</p>}
      {error && <p role="alert">{error} {request && !status && <button type="button" onClick={() => save(request!,preview?.confirmation)}>Réessayer</button>}</p>}
    </div>
  </dialog>;
}
