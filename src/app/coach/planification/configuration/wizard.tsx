"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { configuration, moveBlocks, overrides, sections, validate, type Configuration } from "@/lib/annual-plan/contracts";
import { route, type PlanOption } from "@/lib/annual-plan/navigation";
import type { configurationRoster, configureAnnualPlan } from "@/lib/annual-plan/service";
import { Blocks } from "./blocks";
import { publish, review, selectSource } from "./actions";

type Props = Awaited<ReturnType<typeof configurationRoster>> & { options: PlanOption[]; today: string; season?: string };
type Preview = Awaited<ReturnType<typeof configureAnnualPlan>>;
type Member = Configuration["participants"][number];
const labels = { structure: "Dates et blocs", competitions: "Compétitions cibles", volumes: "Volume par semaine",
  strength: "Focus S&C", slots: "Séances P1/P2" };
const sources = { blank: "Partir de zéro", previous: "Dupliquer une saison précédente",
  athlete: "Copier un autre athlète", link: "Lier au modèle du groupe" };

function blank(groupId: string): Configuration {
  return { groupId, group: false, source: "blank", origin: null, participants: [],
    structure: { name: "", start: "", end: "", weekStartsOn: 1, blocks: [] },
    requestId: crypto.randomUUID(), planId: crypto.randomUUID() };
}

function checkStructure(structure: Configuration["structure"]) {
  const parsed = sections.shape.structure.safeParse(structure);
  if (!parsed.success) return "Complétez les noms et les dates de chaque bloc et phase.";
  validate({ structure: parsed.data, competitions: [], volumes: [], strength: [], slots: [], commonGoals: [] },
    [], structure.start);
}

function restoreDraft(storage: string, roster: Props["roster"], options: PlanOption[]) {
  try {
    const raw = sessionStorage.getItem(storage);
    if (!raw) return null;
    const { draft, step } = JSON.parse(raw) as { draft: Configuration; step: number };
    if (!Number.isInteger(step) || step < 0 || step > 3 || !Array.isArray(draft.structure.blocks)
      || !roster.some(r => r.groupId === draft.groupId)
      || !draft.participants.every(p => roster.some(r => r.groupId === draft.groupId && r.athleteId === p.athleteId))
      || (draft.origin && !options.some(o => o.planId === draft.origin?.planId && o.groupId === draft.groupId))) return null;
    return { draft, step: Math.min(2, step) };
  } catch { return null; }
}

export function ConfigurationWizard({ roster, options, today, season, coachId }: Props) {
  const router = useRouter();
  const { notify } = useToast();
  const active = options.find(o => o.planId === season);
  const storage = "annual-configuration-v1-" + coachId;
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const [preview, setPreview] = useState<Preview>();
  const [saved, setSaved] = useState<boolean>();
  const [confirmed, setConfirmed] = useState(false);
  const [published, setPublished] = useState(false);
  const [draft, setDraft] = useState<Configuration>(() => ({
    groupId: active?.groupId ?? roster[0].groupId, group: false, source: "blank", origin: null, participants: [],
    structure: { name: "", start: "", end: "", weekStartsOn: 1, blocks: [] }, planId: "", requestId: ""
  }));
  const { group, groupId, participants, structure, source, origin } = draft;
  const linking = source === "link";
  const people = roster.filter(r => r.groupId === groupId && r.athleteId);
  const groups = new Map(roster.map(r => [r.groupId, r.name]));
  const current = participants[0]?.athleteId;
  const owner = group ? null : current;
  const plans = options.filter(p => p.groupId === groupId);
  const candidates = plans.filter(p => {
    if (linking) return !p.athleteId;
    if (source === "previous") return p.athleteId === owner && p.end < structure.start;
    return p.athleteId && p.athleteId !== owner;
  });
  const stages = [group ? "Groupe et dates" : "Athlète et dates", "Modèle et blocs",
    group ? "Rattacher les athlètes" : "Groupe optionnel", "Vérification"];
  const label = (id: string | null) => id ? people.find(p => p.athleteId === id)?.label : groups.get(groupId);
  const back = active ? route + "?season=" + active.planId : route;

  // A Server Action can refresh page props. Restore only on the first mount.
  const [initialContext] = useState({ roster, options, active });
  const [resume, setResume] = useState<{ draft: Configuration; step: number } | null>();
  useEffect(() => {
    const timer = setTimeout(() => {
      const { roster, options, active } = initialContext;
      const entry = restoreDraft(storage, roster, options);
      setResume(entry);
      const initial = blank(active?.groupId ?? roster[0].groupId);
      if (active?.athleteId) initial.participants.push({ athleteId: active.athleteId, planId: crypto.randomUUID(),
        effectiveFrom: "", custom: [] });
      setDraft(initial);
    }, 0);
    return () => clearTimeout(timer);
  }, [storage, initialContext]);

  useEffect(() => {
    if (resume !== null || !draft.planId || published) return;
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem(storage, JSON.stringify({ draft, step }));
        setSaved(true);
      } catch { setSaved(false); }
    }, 0);
    return () => clearTimeout(timer);
  }, [draft, step, resume, storage, published]);

  function patch(values: Partial<Configuration>) {
    setDraft(old => ({ ...old, ...values }));
    setSaved(undefined);
    setError("");
    setPreview(undefined);
    setConfirmed(false);
  }

  function participant(athleteId: string, date = structure.start): Member {
    return { athleteId, planId: crypto.randomUUID(), effectiveFrom: date, custom: [] };
  }

  function adjust(target: Member, changes: Partial<Member>) {
    patch({ participants: participants.map(m => m === target ? { ...m, ...changes } : m) });
  }

  function reset(groupId: string, group: boolean, athleteId?: string) {
    patch({ ...blank(groupId), group, structure: { ...structure, blocks: [] },
      participants: athleteId ? [participant(athleteId)] : [] });
  }

  function select(planId: string, attach = linking) {
    patch({ source: attach ? "link" : source, origin: null, structure: { ...structure, blocks: [] } });
    if (!planId) return;
    start(async () => {
      const result = await selectSource(groupId, planId).catch(() => ({ value: undefined, error: "Modèle indisponible. Réessayez." }));
      if (!result.value) return setError(result.error!);
      const { structure: model, revision } = result.value;
      const target = attach ? model : { ...structure, weekStartsOn: model.weekStartsOn,
        blocks: moveBlocks(model.blocks, model.start, structure.start) };
      patch({ origin: { planId, revision }, structure: target,
        participants: participants.map(p => ({ ...p, custom: [],
          effectiveFrom: attach && today > target.start && today <= target.end ? today : target.start })) });
    });
  }

  function advance() {
    setError("");
    if (!group && !current) return setError("Choisissez un athlète.");
    if (!structure.name.trim() || !structure.start || !structure.end || structure.end < structure.start)
      return setError("Indiquez une saison et une date de fin égale ou postérieure au début.");
    if (step > 0 || linking) {
      if (source !== "blank" && !origin) return setError("Sélectionnez un modèle accessible.");
      try {
        const issue = checkStructure(structure);
        if (issue) return setError(issue);
      } catch (e) {
        return setError(e instanceof Error ? e.message : "Vérifiez les périodes.");
      }
    }
    if (step < 2) {
      if (!step && !linking) patch({ participants: participants.map(p => ({ ...p, effectiveFrom: structure.start })) });
      setStep(step + 1);
      return;
    }
    if (linking && !participants.length) return setError("Sélectionnez au moins un membre.");
    if (!configuration.safeParse(draft).success) return setError("Vérifiez les dates et la sélection.");
    start(async () => {
      const result = await review(draft).catch(() => ({ value: undefined, error: "Connexion interrompue. Relancez la vérification." }));
      if (!result.value) return setError(result.error!);
      setPreview(result.value);
      setConfirmed(false);
      setStep(3);
    });
  }

  function commit() {
    if (!preview || !confirmed) return;
    start(async () => {
      const result = await publish(draft, preview.confirmation).catch(() => ({
        value: undefined, error: "Réponse indisponible. Réessayez avec la même confirmation."
      }));
      if (!result.value) return setError(result.error!);
      setPublished(true);
      try { sessionStorage.removeItem(storage); } catch { /* Session storage disabled. */ }
      notify(linking ? "Rattachement enregistré" : "Saison publiée");
      router.replace(result.value);
    });
  }

  const locked = linking && (!participants.length || participants.some(p => !p.custom.includes("structure")));
  const fields = <div className="grid gap-3 sm:grid-cols-2">
    <label>Nom de la saison<input required maxLength={200} value={structure.name}
      onChange={e => patch({ structure: { ...structure, name: e.target.value } })} /></label>
    <label>Premier jour de la semaine<select value={structure.weekStartsOn}
      onChange={e => patch({ structure: { ...structure, weekStartsOn: e.target.value === "0" ? 0 : 1 } })}>
      <option value={1}>Lundi</option><option value={0}>Dimanche</option>
    </select></label>
    <label>Début de saison<input required type="date" value={structure.start}
      onChange={e => patch({ structure: { ...structure, start: e.target.value },
        participants: participants.map(p => ({ ...p, effectiveFrom: e.target.value })) })} /></label>
    <label>Fin de saison<input required type="date" min={structure.start} value={structure.end}
      onChange={e => patch({ structure: { ...structure, end: e.target.value } })} /></label>
  </div>;

  function memberFields(id: string, name: string) {
    const member = participants.find(p => p.athleteId === id);
    const existing = plans.find(p => p.athleteId === id && p.start <= structure.end && p.end >= structure.start);
    const already = existing && existing.templateId;
    return <div key={id} className="space-y-3 rounded-xl border p-3">
      {group ? <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" disabled={!!already} checked={!!member} onChange={e => {
          const from = linking && today > structure.start && today <= structure.end ? today : structure.start;
          patch({ participants: e.target.checked ? [...participants, participant(id, from)] :
            participants.filter(m => m.athleteId !== id) });
        }} />{name}</label> : <strong>{name}</strong>}
      {already && <p>Déjà lié à une saison de groupe.</p>}
      {existing && !already && <p>Plan individuel existant · {existing.name} · {existing.start} – {existing.end}</p>}
      {member && <>
        <label>Rattachement à partir du<input required type="date" min={structure.start} max={structure.end}
          value={member.effectiveFrom} onChange={e => adjust(member, { effectiveFrom: e.target.value })} /></label>
        {existing && linking && !already && <label className="flex items-center gap-2">
          <input required type="checkbox" checked={member.planId === existing.planId}
            onChange={e => adjust(member, { planId: e.target.checked ? existing.planId : crypto.randomUUID(), custom: [] })} />
          Lier ce plan en préservant les sections locales et les objectifs personnels</label>}
        {linking && !existing && <details open={!group}>
          <summary className="cursor-pointer py-2 font-semibold">Héritage par section</summary>
          {overrides.options.map(key => <label key={key} className="grid items-center gap-2 py-1 sm:grid-cols-2">
            {labels[key]}<select value={member.custom.includes(key) ? "custom" : "inherit"}
              onChange={e => adjust(member, { custom: e.target.value === "custom" ?
                [...member.custom, key] : member.custom.filter(k => k !== key) })}>
              <option value="inherit">Hérité</option><option value="custom">Personnalisé</option>
            </select></label>)}
          <p className="text-xs">Personnalisé conserve une copie indépendante. Les compétitions et liens de réalisation sont exclus.</p>
        </details>}
      </>}
    </div>;
  }

  return <div className="annual-shell mx-auto max-w-4xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-black sm:text-3xl">Configurer le plan annuel</h1>
      <Link className="text-sm font-bold underline" href={back}>Retour au plan</Link>
    </div>
    {resume ? <Card className="space-y-4 p-5">
      <h2 className="font-bold">Brouillon dans cet onglet · {resume.draft.structure.name}</h2>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { setDraft(resume.draft); setStep(resume.step); setResume(null); }}>Reprendre</Button>
        <Button variant="outline" onClick={() => setResume(null)}>Recommencer</Button>
      </div>
    </Card> : <>
      <ol className="grid grid-cols-4 gap-1.5 text-xs font-bold sm:text-sm">
        {stages.map((title, i) => <li key={title} aria-current={i === step ? "step" : undefined}
          className={"border-t-4 pt-2 " + (i <= step ? "border-[var(--color-navy)]" : "border-slate-200 text-slate-600")}>
          <span className="sm:hidden">{i + 1}/4</span><span className="hidden sm:inline">{title}</span></li>)}
      </ol>
      <Card className="p-4 sm:p-7">
        <form onSubmit={e => { e.preventDefault(); if (busy || published) return; if (step === 3) commit(); else advance(); }}
          className="space-y-5 text-sm [&_label]:font-semibold [&_input:not([type=checkbox])]:block [&_input:not([type=checkbox])]:w-full
            [&_input]:min-w-0 [&_input]:rounded-xl [&_input]:border [&_input]:p-2 [&_input]:font-normal
            [&_input]:min-h-11 [&_select]:min-h-11 [&_select]:w-full [&_select]:rounded-xl [&_select]:border [&_select]:p-2
            [&_select]:font-normal [&_input[type=checkbox]]:size-5 [&_input[type=checkbox]]:shrink-0">
          <h2 className="text-xl font-black">{stages[step]}</h2>
          <fieldset disabled={busy || resume === undefined} className="min-w-0 space-y-4">
            {step === 0 && <>
              <div className="flex flex-wrap gap-2">
                {[false, true].map(value => <Button key={String(value)} type="button" aria-pressed={group === value}
                  variant={group === value ? "default" : "outline"} onClick={() => { if (value !== group) reset(groupId, value); }}>
                  {value ? "Groupe" : "Athlète"}</Button>)}
              </div>
              <label className="block">Groupe d’entraînement<select value={groupId} onChange={e => reset(e.target.value, group)}>
                {Array.from(groups, ([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
              {!group && <label className="block">Athlète<select required value={current ?? ""}
                onChange={e => reset(groupId, false, e.target.value)}>
                <option value="">Choisir un athlète</option>
                {people.map(p => <option key={p.athleteId} value={p.athleteId!}>{p.label}</option>)}
              </select></label>}
              {plans.some(p => !p.athleteId) && <label className="block">
                {group ? "Ajouter des membres à une saison existante" : "Rattacher à une saison de groupe"}
                <select value={linking ? origin?.planId ?? "" : ""} onChange={e => {
                  if (e.target.value) select(e.target.value, true);
                  else reset(groupId, group, owner ?? undefined);
                }}>
                  <option value="">Nouvelle saison</option>
                  {plans.filter(p => !p.athleteId).map(p => <option key={p.planId} value={p.planId}>
                    {p.name} · {p.start} – {p.end}</option>)}
                </select>
              </label>}
              {linking && origin ? <p>{structure.name} · {structure.start} – {structure.end} · Dates du modèle</p> : fields}
            </>}
            {step === 1 && <>
              <label className="block">Point de départ<select value={source}
                onChange={e => patch({ source: e.target.value as Configuration["source"], origin: null,
                  structure: { ...structure, blocks: [] },
                  participants: participants.map(p => participant(p.athleteId)) })}>
                {Object.entries(sources).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select></label>
              {source !== "blank" && <label className="block">{candidates.length ? "Saison source" : "Aucune saison compatible"}
                <select required value={origin?.planId ?? ""} onChange={e => select(e.target.value)}>
                  <option value="">Choisir une saison</option>
                  {candidates.map(p => <option key={p.planId} value={p.planId}>{p.label} · {p.name} · {p.start} – {p.end}</option>)}
                </select></label>}
              {source !== "blank" && !linking && <p>Copie du travail prévu selon le décalage de dates. Les objectifs, compétitions et réalisations sont exclus.</p>}
              {linking && origin && <p>{structure.name} · {structure.start} – {structure.end} · Version {origin.revision}</p>}
              {linking && !locked && fields}
              {locked ? structure.blocks.map(b => <p key={b.id}>{b.name} · {b.start} – {b.end}</p>) :
                <Blocks blocks={structure.blocks} change={blocks => patch({ structure: { ...structure, blocks } })} />}
            </>}
            {step === 2 && <>
              {!group && !linking && <>
                <p>{label(current)} · Plan individuel autonome</p>
                <Button type="button" variant="outline" onClick={() => { patch({ source: "link", origin: null }); setStep(1); }}>
                  Choisir un modèle de groupe</Button>
              </>}
              {(linking || group) && <>
                <p>{participants.length} membre(s) sélectionné(s) · {structure.start} – {structure.end}</p>
                {group ? people.map(p => memberFields(p.athleteId!, p.label)) : memberFields(current, label(current) ?? "")}
              </>}
            </>}
            {step === 3 && preview && <>
              <h3 className="text-lg font-bold">{label(owner)} · {structure.name}</h3>
              <p>{sources[source]} · {structure.start} – {structure.end}</p>
              {origin && <p>Source · {plans.find(p => p.planId === origin.planId)?.label} · {plans.find(p => p.planId === origin.planId)?.name} · Version {origin.revision}</p>}
              {!!structure.blocks.length && <details>
                <summary className="cursor-pointer py-2 font-semibold">Calendrier des blocs et phases</summary>
                {structure.blocks.map(block => <div key={block.id} className="py-1">
                  <strong>{block.name} · {block.start} – {block.end}</strong>
                  {block.phases.map(phase => <p key={phase.id}>{phase.name} · {phase.start} – {phase.end}</p>)}
                </div>)}
              </details>}
              <p>{preview.impacts.length} plan(s) concerné(s) · {participants.length} athlète(s)</p>
              {preview.impacts.map(impact => <div key={impact.planId} className="space-y-2 rounded-xl border p-3">
                <strong>{label(impact.athleteId)} · {impact.from} – {impact.end}</strong>
                {impact.revision > 1 && <p>Plan rattaché · Personnalisations conservées · Révision {impact.revision}</p>}
                <dl className="divide-y">
                  {overrides.options.map(key => <div key={key} className="flex flex-wrap justify-between gap-1 py-2">
                    <dt>{labels[key]} ({impact.counts[key]})</dt>
                    <dd className="font-semibold">{impact.custom.includes(key) ? "Personnalisé" : "Hérité"}</dd>
                  </div>)}
                </dl>
              </div>)}
              <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={confirmed}
                onChange={e => setConfirmed(e.target.checked)} />Je confirme la publication et les rattachements indiqués.</label>
            </>}
          </fieldset>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 font-medium text-red-900">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            {step > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setError(""); setStep(step - 1);
            }}>Précédent</Button>}
            <span className="text-xs text-slate-600">{saved === undefined ? "" : saved ? "Brouillon enregistré dans cet onglet" : "Reprise locale indisponible"}</span>
            <Button key={step} type="submit" disabled={busy || published || !draft.planId || (step === 3 && !confirmed)}>
              {busy ? "Traitement…" : ["Continuer", "Continuer", "Vérifier", "Publier"][step]}</Button>
          </div>
        </form>
      </Card>
    </>}
  </div>;
}
