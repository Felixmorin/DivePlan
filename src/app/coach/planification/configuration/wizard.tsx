"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, FilePlus, Layers, User } from "lucide-react";
import { useToast } from "@/components/ui/toast-provider";
import { configuration, overrides, seasonWeeks, type Configuration } from "@/lib/annual-plan/contracts";
import { route } from "@/lib/annual-plan/navigation";
import type { configureAnnualPlan, preparationAssessments } from "@/lib/annual-plan/service";
import { importCompetitions, emptyPreparation, preparationError, trainingSlots, type Preparation } from "@/lib/annual-plan/preparation";
import { Schedule, Facilities, type Context } from "./training";
import { Portrait, Objectives, Calendar } from "./objectives";
import { Summary, Checks, Timeline, propose, warnings } from "./planning";
import { days, iso } from "./periods";
import { loadAssessments, loadPreparation, createPlan, review, selectSource } from "./actions";
import { AnnualPlanWizardLayout, Choice } from "./layout-parts";
import { PlanDatePicker, SeasonPeriodPreview } from "./dates";
import { Blocks, type Removal } from "./blocks";
import { AssignmentModeSelector, AthleteSelectionTable, labels } from "./athletes";
import { conflict, initial, matchingPlans, participant, type Props, type Session } from "./draft";
import { copyBlocks, structureError, type Structure } from "./periods";
import { useWizardSession } from "./use-session";

type Preview = Awaited<ReturnType<typeof configureAnnualPlan>>;
const sources = { blank: "Partir de zéro", previous: "Dupliquer la saison", athlete: "Copier un plan existant",
  link: "Rattacher à un modèle", template: "Utiliser un modèle" };

export function ConfigurationWizard(props: Props) {
  const [published, setPublished] = useState(false);
  const storage = useWizardSession(props, published);
  if (!storage.session) return <div className="animate-pulse h-32 rounded-lg bg-white" role="status">Chargement du plan…</div>;
  if (storage.problem) return <div role="alert">
    <p>Le brouillon est illisible ou son contexte a changé.</p>
    <button type="button" className="underline" onClick={() => {
      if (window.confirm("Remplacer le brouillon de cet onglet par un nouveau plan ?")) storage.restart();
    }}>Recommencer</button>
  </div>;
  return <AnnualPlanWizard {...props} session={storage.session} storage={storage} published={published}
    success={() => setPublished(true)}/>;
}

function AnnualPlanWizard({ roster, options, season, today, session, storage, success, published }: Props & {
  session: Session; storage: ReturnType<typeof useWizardSession>; success: () => void; published: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [reverse, setReverse] = useState(false);
  const [reached, setReached] = useState(session.step);
  const [confirmed, setConfirmed] = useState(false);
  const [removed, setRemoved] = useState<Removal>();
  const sending = useRef(false);
  const { step, draft, manual, edit, expanded } = session;
  const { groupId, group, participants, structure, origin, source } = draft;
  const { start: from, end, name, blocks } = structure;
  const [currentAthlete, inspect] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; data?: Context }>();
  const imports = session.imports ?? { blocks: true, schedule: false, goals: false, facilities: false };
  const prep = structure.preparation ?? emptyPreparation();
  const reference = prep.reference;
  const linking = source === "link";
  const [attempt, retry] = useState(0);
  const [portrait, setPortrait] = useState<{ groupId: string; reference?: string; data?: Awaited<ReturnType<typeof preparationAssessments>> }>();
  const assessments = portrait?.groupId === groupId && portrait.reference === reference ? portrait.data : undefined;
  useEffect(() => {
    if (step !== 1) return;
    let active = true;
    loadAssessments(groupId, reference).then(result => {
      if (active) setPortrait({ groupId, reference, data: result.value });
    }).catch(() => { if (active) setPortrait({ groupId, reference }); });
    return () => { active = false; };
  }, [groupId, reference, step]);

  const calendarStep = !linking && (step === 3 || step === 4);
  const lookup = JSON.stringify([groupId, from, end, reference, attempt]);
  const context = loaded?.key === lookup ? loaded.data : undefined;
  const owner = group ? null : participants[0]?.athleteId;
  const groups = new Map(roster.map(r => [r.groupId, r.name]));
  const people = roster.filter(r => r.groupId === groupId && r.athleteId);
  const plans = options.filter(p => p.groupId === groupId);
  const candidates = plans.filter(p => {
    if (linking || source === "template") return !p.athleteId;
    if (source === "previous") return p.athleteId === owner && p.end < from;
    return p.athleteId !== owner || (!owner && !!p.athleteId);
  });
  const model = plans.find(p => p.planId === origin?.planId);
  const locked = linking && (!participants.length || participants.some(p =>
    !p.custom.includes("structure") || plans.some(o => o.planId === p.planId)));
  const eligible = people.filter(p => !conflict(plans, draft, p.athleteId!));
  const active = options.find(o => o.planId === season);
  const back = active ? route + "?season=" + active.planId : route;
  const loadingCalendar = calendarStep && loaded?.key !== lookup;
  const busy = pending || published;
  const collective = preview?.impacts.some(p => p.revision > 1);
  const label = (id: string | null) => id ? people.find(p => p.athleteId === id)?.label : groups.get(groupId);
  const summary = groups.get(groupId) + (from ? " · " + from.slice(0,4) + (end && end.slice(0,4) !== from.slice(0,4) ? "–" + end.slice(0,4) : "") : "");

  useEffect(() => {
    if (step !== 5 || preview || !configuration.safeParse(draft).success) return;
    let stale = false;
    review(draft).then(result => {
      if (!stale) {
        setPreview(result.value);
        setError(result.error ?? "");
      }
    }).catch(() => { if (!stale) setError("Vérification impossible. Réessayez."); });
    return () => { stale = true; };
  }, [draft, preview, step]);

  useEffect(() => {
    if (storage.recovered) notify("Brouillon restauré dans cet onglet.", "info");
  }, [storage.recovered, notify]);

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(undefined), 5000);
    return () => clearTimeout(timer);
  }, [removed]);

  function patch(values: Partial<Configuration>, ui: Partial<Omit<Session, "draft">> = {}) {
    const next = { ...draft, ...values };
    if (next.source !== "link" && values.participants && next.structure.preparation) {
      const ids = new Set(values.participants.map(p => p.athleteId));
      const currentPrep = next.structure.preparation;
      next.structure = { ...next.structure, preparation: { ...currentPrep,
        meets: currentPrep.meets.map(m => ({ ...m, entries: m.entries.filter(e => ids.has(e.athleteId)) })) } };
    }
    storage.update({ ...session, ...ui, draft: next });
    setReached(step);
    setError("");
    setPreview(undefined);
    setConfirmed(false);
  }

  function change(values: Partial<Preparation>) {
    patch({ structure: { ...structure, preparation: { ...prep, ...values } }, ...(values.week && { importSchedule: false }) });
  }
  const onCalendar = useEffectEvent((data: Context) => {
    const updated = importCompetitions(prep, data.meets);
    if (updated !== prep) change({ meets: updated.meets });
  });
  useEffect(() => {
    if (!calendarStep) return;
    let active = true;
    loadPreparation(groupId, from, end, reference).then(result => {
      if (!active) return;
      setLoaded({ key: lookup, data: result.value });
      if (result.value) onCalendar(result.value);
    }).catch(() => { if (active) setLoaded({ key: lookup }); });
    return () => { active = false; };
  }, [groupId,from,end,reference,lookup,calendarStep]);

  function navigate(target: number, next = session) {
    if (step !== target) {
      setReverse(target < step);
      window.scrollTo({ top: 0 });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".steps [aria-current=step]")?.focus({ preventScroll: true }));
    }
    setError("");
    setReached(Math.max(reached, target));
    storage.update({ ...next, step: target });
    if (target !== 4) setRemoved(undefined);
  }

  function exit() {
    if (storage.dirty && !window.confirm("Quitter la configuration ? Votre brouillon sera conservé dans cet onglet si la sauvegarde réussit.")) return;
    if (storage.dirty && !storage.retry() &&
      !window.confirm("La sauvegarde a échoué. Quitter et perdre les changements récents ?")) return;
    router.push(back);
  }

  function switchContext(id: string, individual?: string) {
    if ((participants.length || origin || edit) &&
      !window.confirm("Changer de contexte retire la source, les rattachements et les réglages individuels. Les blocs sont conservés. Continuer ?")) return;
    const next = initial(id, individual);
    inspect("");
    patch({ ...next.draft, objectives: [], importSchedule: false, structure: { ...structure, preparation: undefined, draft: undefined }, participants: next.draft.participants.map(p => ({ ...p, effectiveFrom: from })) },
      { manual: next.manual, edit: undefined });
    setReached(0);
  }

  function dates(start: string, finish: string) {
    const outside = (d: string) => d < start || d > finish;
    if (blocks.some(b => b.start < start || b.end > finish) && !window.confirm("Des blocs sortiront de la saison. Leurs dates seront conservées et devront être corrigées avant la création. Continuer ?")) return;
    const affected = participants.filter(p => p.effectiveFrom !== from && outside(p.effectiveFrom));
    if (affected.length && !window.confirm("Les dates de rattachement hors période seront ramenées au début du plan. Continuer ?")) return;
    const generated = (a: string, b: string) => groups.get(groupId) + " · " + a.slice(0,4) + (b && b.slice(0,4) !== a.slice(0,4) ? "–" + b.slice(0,4) : "");
    const auto = !name || name === generated(from,end);
    patch({ structure: { ...structure, name: auto && start ? generated(start,finish) : name, start, end: finish }, participants: participants.map(p =>
      p.effectiveFrom === from || outside(p.effectiveFrom) ? { ...p, effectiveFrom: start } : p) });
  }

  function select(kind: Configuration["source"], planId = "") {
    if ((blocks.length || edit || draft.objectives?.length || structure.preparation || participants.some(p => p.effectiveFrom !== from || p.custom.length || plans.some(o => o.planId === p.planId))) &&
      !window.confirm("Cette source remplacera les blocs, phases et réglages de rattachement du brouillon. Continuer ?")) return;
    function apply(target: Structure, origin: Configuration["origin"], objectives: Configuration["objectives"] = []) {
      const date = kind === "link" && today > target.start && today <= target.end ? today : target.start;
      patch({ source: kind, origin, structure: target, objectives, importSchedule: !!origin && kind !== "link" && imports.schedule, participants: participants.map(p => ({ ...participant(p.athleteId, date), portrait: p.portrait, objectives: p.objectives })) },
        { expanded: "", edit: undefined });
      setRemoved(undefined);
    }
    if (planId && kind !== "link" && (!from || !end || from > end)) return setError("Indiquez les dates de la nouvelle saison avant la copie.");
    if (!planId) return apply({ ...structure, preparation: origin ? undefined : structure.preparation, blocks: [] }, null);
    start(async () => {
      try {
        const result = await selectSource(groupId, planId);
        if (!result.value) return setError(result.error!);
        const { structure: base, revision } = result.value;
        const target = kind === "link" ? base : { ...structure, weekStartsOn: base.weekStartsOn,
          blocks: imports.blocks ? copyBlocks(base, from) : [],
          preparation: { ...emptyPreparation(), week: imports.schedule ? base.preparation?.week ?? emptyPreparation().week : emptyPreparation().week,
            dryStart: imports.schedule ? base.preparation?.dryStart : undefined,
            waterStart: imports.schedule ? base.preparation?.waterStart : undefined,
            facilities: imports.facilities ? base.preparation?.facilities ?? [] : [] } };
        apply(target, { planId, revision }, kind !== "link" && imports.goals ? result.value.objectives.map(g => ({
          ...g, id: crypto.randomUUID(), baseline: null, status: "PLANNED", due: iso(from, days(base.start, g.due)-1)
        })) : []);
        if (kind !== "link") notify("Saison dupliquée.");
      } catch { setError("Modèle indisponible ou dates incompatibles. Réessayez."); }
    });
  }

  function validateStep(target: number) {
    if (!groups.has(groupId) || (!group && !owner)) return "Sélectionnez un groupe et, en mode individuel, un athlète.";
    if (!name.trim() || !from || !end || end < from) return "Indiquez une saison et une fin égale ou postérieure au début.";
    try { seasonWeeks(structure); } catch { return "La saison dépasse la durée autorisée."; }
    if (group && !linking && matchingPlans(plans, draft, null).length) return "Une saison du groupe couvre déjà cette période. Modifiez les dates ou utilisez le modèle existant.";

    if (structure.name.length > 200) return "Nom de saison trop long.";
    if (source !== "blank" && (!origin || !candidates.includes(model!))) return "Choisissez une source compatible avec le propriétaire et les dates.";
    if (prep.reference && prep.reference > today) return "La date de référence doit être passée ou actuelle.";
    if (target === 1) return;
    if (target === 5 && edit) return "Enregistrez ou annulez la phase en cours dans Périodisation.";
    if (target === 5) {
      const problem = structureError(structure);
      if (problem) return problem;
    }
    if (target >= 3) {
      const problem = preparationError({ ...prep, meets: target < 4 ? [] : prep.meets }, structure);
      if (problem) return problem;
    }
    if (target === 3 && !linking && prep.week.some(d => d.dry || d.water)) {
      try { trainingSlots(prep, structure); }
      catch (e) { return e instanceof Error ? e.message : "Horaire invalide."; }
    }
    if (target >= 4 && [...draft.objectives ?? [], ...participants.flatMap(p => p.objectives ?? [])]
      .some(g => !g.title.trim() || !g.unit.trim() || g.due < from || g.due > end))
      return "Vérifiez les titres, unités et échéances des objectifs.";
    if (group && !manual && (participants.length !== eligible.length || eligible.some(person =>
      !participants.some(p => p.athleteId === person.athleteId)))) return "Actualisez la sélection à l’étape Athlètes.";
    if (linking && !participants.length) return "Sélectionnez au moins un athlète à rattacher.";
    for (const p of participants) {
      const problem = conflict(plans, draft, p.athleteId);
      if (problem) return label(p.athleteId) + " · " + problem;
      const prior = matchingPlans(plans, draft, p.athleteId)[0];
      if (prior && p.planId !== prior.planId) return "Confirmez le rattachement du plan de " + label(p.athleteId) + ".";
      if (p.effectiveFrom < from || p.effectiveFrom > end) return "Vérifiez la date de rattachement de " + label(p.athleteId) + ".";
    }
    if (target === 5 && !configuration.safeParse(draft).success) return "Vérifiez les noms, les périodes et la sélection.";
  }

  function go(target: number) {
    if (busy || target === step) return;
    if (target < step) {
      return navigate(target);
    }
    if (step === 0 && target > 1) target = 1;
    const issue = validateStep(target);
    if (issue) return setError(issue);
    if (!linking && step < 3 && target >= 3) {
      setLoaded(undefined);
      return navigate(3);
    }
    if (loadingCalendar) return;
    if (target === 5) return verify();
    if (step === 0 && target === 1 && group && !manual) {
      const date = linking && today > from && today <= end ? today : from;
      const included = eligible.map(person => participants.find(p => p.athleteId === person.athleteId) ?? participant(person.athleteId!, date));
      if (participants.some(p => !included.includes(p)) &&
        !window.confirm("Retirer les rattachements incompatibles avec les nouvelles dates ?")) return;
      setPreview(undefined);
      setConfirmed(false);
      const ids = new Set(included.map(p => p.athleteId));
      const next = !linking && structure.preparation ? { ...structure, preparation: { ...prep,
        meets: prep.meets.map(m => ({ ...m, entries: m.entries.filter(e => ids.has(e.athleteId)) })) } } : structure;
      return navigate(1, { ...session, draft: { ...draft, structure: next, participants: included } });
    }
    navigate(target);
  }

  function verify() {
    setError("");
    start(async () => {
      const result = await review(draft).catch(() => ({ value: undefined, error: "Connexion interrompue. Relancez la vérification." }));
      if (!result.value) return setError(result.error!);
      setPreview(result.value);
      setConfirmed(false);
      navigate(5);
    });
  }

  function commit() {
    if (sending.current || busy) return;
    const issue = validateStep(5);
    if (issue) return setError(issue);
    if (!preview) return verify();
    if (collective && !confirmed) return setError("Confirmez le rattachement des plans individuels existants.");
    sending.current = true;
    setError("");
    start(async () => {
      const result = await createPlan(draft, preview.confirmation).catch(() => ({
        value: undefined, error: "Réponse indisponible. Réessayez avec la même confirmation."
      }));
      if (!result.value) {
        sending.current = false;
        return setError(result.error!);
      }
      success();
      if (!storage.clear()) notify("Impossible de supprimer le brouillon de cet onglet.", "error");
      notify(linking ? "Rattachement enregistré." : "Plan annuel créé avec succès.");
      router.replace(result.value);
    });
  }

  function changeBlocks(next: Structure["blocks"]) {
    patch({ structure: { ...structure, blocks: next } });
  }

  function remove(item: Removal) {
    const { phase, block } = item;
    setRemoved(item);
    patch({ structure: { ...structure, blocks: phase ?
      blocks.map(b => b.id === block.id ? { ...b, phases: b.phases.filter(p => p.id !== phase.id) } : b) :
      blocks.filter(b => b.id !== block.id) } },
      { edit: edit?.blockId === block.id && (!phase || phase.id === edit.phase.id) ? undefined : edit });
  }

  function restoreRemoved() {
    if (!removed) return;
    const { block, phase, index } = removed;
    const next = [...blocks];
    if (phase) {
      const at = next.findIndex(b => b.id === block.id);
      if (at < 0) return;
      const phases = [...next[at].phases];
      phases.splice(index, 0, phase);
      next[at] = { ...next[at], phases };
    } else next.splice(index, 0, block);
    changeBlocks(next);
    setRemoved(undefined);
  }

  const editor = <Blocks timeline={<Timeline structure={structure} prep={prep}/>} structure={structure} change={changeBlocks} locked={locked}
    expanded={expanded} expand={id => {
      storage.view({ expanded: id });
    }} remove={remove} edit={edit} setEdit={value => { setError(""); storage.view({ edit: value }); }}/>;
  const datesFields = <>
    <div className="datePair">
      <PlanDatePicker label="Début du plan" value={from} fallback={today} invalid={!!error && !from}
        change={value => dates(value, end)}/>
      <PlanDatePicker label="Fin du plan" value={end} fallback={from || today} invalid={!!end && end < from || !!error && !end}
        change={value => dates(from, value)}/>
    </div>
    <SeasonPeriodPreview start={from} end={end}/>
  </>;
  const mode = <label className="field">Type de plan
    <select value={group ? "group" : "individual"} onChange={e => switchContext(groupId, e.target.value === "group" ? undefined : people[0].athleteId!)}>
      <option value="group">Groupe</option><option value="individual" disabled={!people.length}>Athlète</option>
    </select>
  </label>;
  const seasonFields = <>
    <label className="field">Nom du plan<input maxLength={200} value={name}
      onChange={e => patch({ structure: { ...structure, name: e.target.value } })}/></label>
    {datesFields}
    <details className="week"><summary>Options avancées</summary>
      <label className="field">Date de référence historique<input type="date" min={from} max={end > today ? today : end}
        value={prep.reference ?? ""} onChange={e => change({ reference: e.target.value || undefined })}/></label>
      <label className="field">Premier jour de la semaine<select value={structure.weekStartsOn}
        onChange={e => patch({ structure: { ...structure, weekStartsOn: Number(e.target.value) as 0 | 1 } })}>
        <option value="1">Lundi</option><option value="0">Dimanche</option>
      </select></label>
    </details>
  </>;
  const inputs = { draft, prep, patch, change, label: (id: string) => label(id), people };
  const calendarStatus = loadingCalendar ? <p role="status">Chargement du calendrier…</p> :
    loaded?.key === lookup && !context && <p role="alert">Calendrier indisponible. Saisie manuelle possible.{" "}
      <button className="link" onClick={() => retry(n => n + 1)}>Réessayer</button></p>;
  let left, right;
  if (step === 0) {
    left = <>
      <h2>Informations générales</h2>
      <label className="field">Groupe<select value={groupId} onChange={e => switchContext(e.target.value, group ? undefined : roster.find(r => r.groupId === e.target.value)?.athleteId ?? undefined)}>
        {Array.from(groups, ([id,text]) => <option key={id} value={id}>{text}</option>)}
      </select></label>
      {mode}
      {!group && <label className="field">Athlète<select value={owner ?? ""}
        onChange={e => switchContext(groupId, e.target.value)}>
        {people.map(p => <option key={p.athleteId} value={p.athleteId!}>{p.label}</option>)}
      </select></label>}

      {linking && origin ? <p>{name} · {from} – {end} · Version {origin.revision}</p> : seasonFields}
      {group && !linking && from && end && matchingPlans(plans,draft,null).length > 0 && <p className="warning">Une saison de ce groupe couvre déjà cette période.</p>}
    </>;
    right = <>
      <h2>Point de départ</h2>
      {(["blank", "previous", "template", "athlete"] as const).map((key, index) => <div key={key}>
        <Choice icon={[FilePlus, Copy, Layers, User][index]} name="source" title={sources[key]}
          description={["Créer une structure vide.", "Reprendre un plan existant.", "Choisir dans la bibliothèque.", "Reprendre un plan individuel."][index]}
          checked={source === key || (key === "template" && linking)} choose={() => select(key)}/>
        {(source === key || (key === "template" && linking)) && key !== "blank" && <>
          {key === "template" && <label className="consent"><input type="checkbox" checked={linking} onChange={e => select(e.target.checked ? "link" : "template")}/>Rattacher à la saison existante avec héritage</label>}
          <label className="field">{candidates.length ? "Saison source" : "Aucune saison compatible"}
            <select disabled={!candidates.length} value={origin?.planId ?? ""} onChange={e => select(source, e.target.value)}>
              <option value="">Choisir une saison</option>
              {candidates.map(p => <option key={p.planId} value={p.planId}>{p.label} · {p.name} · {p.start} – {p.end}</option>)}
            </select>
          </label>
          <p className="hint">{linking ? "Rattacher les athlètes au modèle en conservant leurs personnalisations." : "Les dates sont décalées. Les résultats et évaluations restent dans la saison d’origine."}</p>
        </>}
      </div>)}

      {source !== "blank" && !linking && <>
        <fieldset className="imports"><legend>Données à importer</legend>
          {Object.entries({ blocks: "Blocs et phases", schedule: "Horaire prévu et cibles hebdomadaires", goals: "Objectifs communs", facilities: "Installations" }).map(([k,text]) =>
            <label key={k}><input type="checkbox" checked={imports[k as keyof typeof imports]} disabled={!!origin}
              onChange={e => patch({}, { imports: { ...imports, [k]: e.target.checked } })}/> {text}</label>)}
        </fieldset>
        {origin && <button className="link" onClick={() => select(source)}>Changer les données importées</button>}
      </>}
    </>;
  } else if (step === 1) {
    left = <AthleteSelectionTable inspect={inspect} historical={!!reference} draft={draft} people={people} plans={plans} today={today}
      change={(next, manual) => {
        if (!group && next[0]?.athleteId !== owner && source !== "blank") return setError("Changez d’athlète à l’étape 1 pour vérifier la source.");
        patch({ participants: next }, { manual });
      }}/>;

    right = <>
      <Portrait {...inputs} assessments={assessments} selected={currentAthlete} inspect={inspect}/>
    {group ? <>
      <AssignmentModeSelector manual={manual} total={people.length} choose={value => {
        const next = eligible.map(p => participants.find(m => m.athleteId === p.athleteId) ?? participant(p.athleteId!, from));
        if (!value && participants.some(p => !next.includes(p)) && !window.confirm("Retirer les rattachements en conflit ?")) return;
        patch({ participants: value ? participants : next }, { manual: value });
      }}/>
      {eligible.length < people.length && <p className="hint">Les athlètes en conflit sont exclus de la sélection globale.</p>}
    </> : <><h2>Plan individuel</h2><p>{label(owner ?? null)}</p>
      {!linking && <button type="button" className="link" onClick={() => go(0)}>Choisir un modèle de groupe</button>}</>}
    </>;
  } else if (step === 2) {
    left = linking ? <><h2>Horaire du modèle</h2><p>Les séances suivent les réglages de rattachement de chaque athlète.</p></> : <Schedule {...inputs} run={start}/>;
    right = linking ? <p>{prep.facilities.join(" · ") || "Installations héritées"}</p> : <Facilities {...inputs}/>;
  } else if (step === 3) {
    left = linking ? <><h2>Calendrier du modèle</h2>{prep.meets.map((m,i) => <p key={i}>{m.start} · {m.name}</p>)}</> : <><Calendar {...inputs}/>{calendarStatus}</>;
    right = <Objectives {...inputs}/>;
  } else if (step === 4) {
    left = <>
      {!locked && <button className="outline suggest" onClick={() => {
        if (!blocks.length || window.confirm("Remplacer les blocs actuels par une proposition modifiable ?")) {
          patch({ structure: { ...structure, blocks: propose(draft,prep) } }, { edit: undefined, expanded: "" });
          setRemoved(undefined);
        }
      }}>Proposer une structure</button>}

      {editor}
      {structureError(structure) && <p role="alert">{structureError(structure)}</p>}
      {edit && expanded !== edit.blockId && <button type="button" className="link"
        onClick={() => storage.view({ expanded: edit.blockId })}>Reprendre la phase en cours</button>}
      {warnings(draft,prep).filter(w => /planifier|préparation|disponibilité/.test(w)).map((w,i) => <p key={i} className="warning">{w}</p>)}
    </>;
  } else {
    left = <Summary draft={draft} prep={prep} subtitle={summary} go={go}/>;
    right = <>
      <Checks draft={draft} prep={prep}/>
      {preview ? <>
        <details><summary>Consulter les effets sur les {preview.impacts.length} plans concernés</summary>
          {preview.impacts.map(p => <div className="impact" key={p.planId}>
            <strong>{label(p.athleteId)} · {p.from} – {p.end}</strong>
            {overrides.options.map(k => <p key={k}>{labels[k]} ({p.counts[k]}) · {p.custom.includes(k) ? "Personnalisé" : "Hérité"}</p>)}
          </div>)}
        </details>
        {collective && <label className="consent"><input type="checkbox" checked={confirmed}
          onChange={e => setConfirmed(e.target.checked)}/>Je confirme le rattachement des plans existants avec conservation des personnalisations de
          {" "}{preview.impacts.filter(p => p.revision > 1).map(p => label(p.athleteId)).join(", ")}.</label>}
      </> : <button type="button" className="outline" onClick={verify}>Vérifier de nouveau les rattachements</button>}
    </>;
  }

  return <AnnualPlanWizardLayout step={step} subtitle={summary} left={left} right={right} go={go}
    reached={reached} back={() => step ? go(step - 1) : exit()} exit={exit}
    next={() => step === 5 ? commit() : go(step + 1)}
    busy={busy} disabled={loadingCalendar || step === 5 && (!preview || (!!collective && !confirmed))}
    reverse={reverse} error={error}
    status={published ? <><Check/>Plan annuel créé</> : removed ? <>{removed.phase ? "Phase supprimée." : "Bloc supprimé."}
      <button type="button" className="link" onClick={restoreRemoved}>Annuler</button></> :
      storage.saved === false ? <>Échec de l’enregistrement · <button type="button" onClick={storage.retry}>Réessayer</button></> :
        storage.saved ? <><Check/>Brouillon enregistré dans cet onglet.</> : "Enregistrement…"}/>;
}
