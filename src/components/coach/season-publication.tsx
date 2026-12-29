import { useEffect, useRef, useState, useTransition } from "react";
import { AlertTriangle, ShieldCheck, ChevronRight, ChevronDown, CircleCheck, Layers, Check, CircleAlert, Info, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { sectionNames } from "./season-format";
import { useDraftNotice } from "./use-season-editor";
import { reviewPublication, competitionChoices, consultPublication, saveSeason, updatePublication } from "@/app/coach/planification/season-actions";
import { useToast } from "@/components/ui/toast-provider";
import type { View } from "./season-timeline";
import { date, range } from "./season-format";
import styles from "./annual-season.module.css";

export type Modal = "history" | "publish" | "competition";

type Review = NonNullable<Awaited<ReturnType<typeof reviewPublication>>["preview"]>;
type Person = Review["impacts"][number];

function Avatars({ people }: { people:Person[] }) {
  return <div className={styles.faces} aria-hidden="true">
    {people.slice(0,6).map(p => <span key={p.planId} title={p.label}>
      {p.label.split(" ").filter(Boolean).slice(0,2).map(n => n[0]).join("").toUpperCase()}
    </span>)}
    {people.length > 6 && <span>+{people.length-6}</span>}
  </div>;
}

function Summary({ review, submit, choices, busy }: {
  review:Review; busy:boolean; choices:Record<string,string[]>; submit:(next:Record<string,string[]>)=>void
}) {
  const [expanded,expand] = useState<"athletes"|"issues"|"weeks">();
  const { impacts, count, changeCount, conflicts, compatibleDrafts, weekCount, canPublish } = review;
  const people = impacts.filter(p => p.applied);
  const blocked = impacts.filter(p => p.unresolved.length);
  const visible = canPublish ? people : blocked;
  const panel = canPublish ? "athletes" : "issues";
  const total = compatibleDrafts || count;
  const replacements = Object.values(choices).some(list => list.some(c => c.endsWith(":group")));
  const plural = total === 1 ? "" : "s";
  const modifications = changeCount === 1 ? "1 modification" : changeCount+" modifications";
  return <>
    <div className={styles.numbers} data-blocked={!canPublish}>
      <span><b>{count}</b>{count === 1 ? "Athlète" : "Athlètes"}</span>
      <span><b>{changeCount}</b>{changeCount === 1 ? "Modification" : "Modifications"}</span>
      <span><b>{conflicts}</b>{conflicts === 1 ? "Conflit" : "Conflits"}</span>
    </div>
    <section className={styles.athletes} data-blocked={!canPublish}>
      <div className={styles.line}>
        {canPublish ? <ShieldCheck/> : <AlertTriangle/>}
        <div><strong>{canPublish ? total+" "+(compatibleDrafts ? "brouillon"+plural+" individuel"+plural : "plan"+plural+" individuel"+plural)+" compatible"+plural :
          conflicts+(conflicts === 1 ? " conflit à résoudre" : " conflits à résoudre")}</strong>
          <p>{canPublish ? replacements ? "Les valeurs choisies seront reprises du groupe. Les autres personnalisations seront conservées." : "Les modifications personnelles seront conservées." :
            "Vérifiez les valeurs incompatibles avant de publier."}</p></div>
      </div>
      {!!visible.length && <div className={styles.rosterLine}>
        <Avatars people={visible}/>
        <button type="button" aria-expanded={expanded === panel} onClick={() => expand(expanded === panel ? undefined : panel)}>
          {canPublish ? "Voir les athlètes" : "Examiner les conflits"}<ChevronRight size={16}/>
        </button>
      </div>}
      {expanded === "athletes" && canPublish && people.map(p => <article key={p.planId}>
        <strong>{p.label}</strong> · {p.draft ? "Brouillon conservé" : "Mise à jour prévue"}
        {!!p.custom.length && <p>Personnalisations · {p.custom.map(k => sectionNames[k]).join(", ")}</p>}
        {!!p.preserved.length && <p>Conservé · {p.preserved.join(", ")}</p>}
        {p.updates.map(d => <p key={d.id}>{d.kind} · {sectionNames[d.section]} · {d.label}</p>)}
      </article>)}
      {expanded === "issues" && blocked.map(p => <article key={p.planId}>
        <strong>{p.label}</strong>
        {p.unresolved.map(o => <div key={o.id} className={styles.issue}>
          <b>{o.element} · {o.field}</b>
          {p.draft && <p>{o.id.startsWith("draft:") ? "Brouillon personnel" : "Version officielle"}</p>}
          <p>Individuel · {o.current}</p>
          <p>Groupe · {o.incoming}</p>
          {!o.local && !o.group && <p>Corrigez le plan ou son verrouillage, puis actualisez l’aperçu.</p>}
          {(["local","group"] as const).map(option => o[option] && <button key={option} disabled={busy}
            onClick={() => submit({ ...choices,[p.planId]:[...(choices[p.planId] ?? []),o.id+":"+option] })}>
            <strong>{option === "local" ? "Conserver la personnalisation individuelle" : "Utiliser la valeur du groupe"}</strong>
            {o[option]}
          </button>)}
        </div>)}
      </article>)}
      {Object.keys(choices).length > 0 && <button disabled={busy} onClick={() => submit({})}>Réinitialiser les choix</button>}
    </section>
    <section className={styles.plannedRow}>
      <div className={styles.line}>
        <CircleCheck/>
        <div><strong>{weekCount} {weekCount === 1 ? "semaine déjà planifiée" : "semaines déjà planifiées"}</strong>
          <p>Les séances existantes sont conservées.</p></div>
        <button aria-expanded={expanded === "weeks"} onClick={() => expand(expanded === "weeks" ? undefined : "weeks")}>
          Détails<ChevronRight size={16}/>
        </button>
      </div>
      {expanded === "weeks" && <><p>{weekCount ? review.weeks.map(n => "S"+n).join(" · ") : "Aucune semaine touchée."}</p>
        {review.sessions?.map(text => <p key={text}>{text}</p>)}</>}
    </section>
    <details className={styles.changes}>
      <summary><Layers size={21}/><strong>Changements du groupe</strong><span>{modifications}</span><ChevronDown size={16}/></summary>
      {review.changes.map(d => <article key={d.id}>
        <strong>{d.kind} · {d.section === "competitions" ? d.label : sectionNames[d.section]+" · "+d.label}</strong>
        {d.fields.map(v => <div key={v.field}><b>{v.field}</b><p>Avant · {v.before}</p><p>Après · {v.after}</p></div>)}
      </article>)}
      {!changeCount && <p>Aucune différence avec la dernière version publiée.</p>}
    </details>
  </>;
}

export function GroupPublication({ view, close }: { view:View; close:(blocked?:boolean)=>void }) {
  const { plan, season } = view;
  const ref = useRef<HTMLDialogElement>(null);
  const [review,setReview] = useState<Review>();
  const [choices,choose] = useState<Record<string,string[]>>({});
  const [publishing,setPublishing] = useState(false);
  const [busy,start] = useTransition();
  const [error,report] = useState("");
  const { notify } = useToast();
  const router = useRouter();
  const { planId,groupId } = plan;
  const revision = season.revision;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    let active = true;
    reviewPublication({ planId,groupId },revision,{}).then(answer => {
      if (!active) return;
      if (answer.preview) {
        report("");
        choose({});
        setReview(answer.preview);
      }
      else report(answer.error);
    }).catch(() => { if (active) report("Impossible de charger l’aperçu."); });
    return () => { active = false; dialog.close(); };
  },[planId,groupId,revision]);

  function submit(next: typeof choices, token?: string) {
    if (busy) return;
    report("");
    setPublishing(!!token);
    start(async () => {
      try {
        const result = await reviewPublication({ planId,groupId },revision,next,token);
        if (!result.preview) return report(result.error);
        if (!token) {
          choose(next);
          setReview(result.preview);
          return;
        }
        const n = result.preview.count;
        close();
        notify("Plan de groupe publié avec succès. " + (n === 0 ? "Aucun plan individuel à actualiser." : n === 1 ? "Le plan d’un athlète a été actualisé." :
          "Les plans de "+n+" athlètes ont été actualisés."));
        router.refresh();
      } catch { report("Connexion interrompue. Réessayez."); }
      finally { setPublishing(false); }
    });
  }
  const blocked = !!review && !review.canPublish;
  return <dialog ref={ref} className={styles.groupDialog} aria-labelledby="release-title" aria-busy={busy}
    onCancel={e => { e.preventDefault(); if (!busy) close(blocked); }}>
    <header>
      <Send size={23} aria-hidden="true"/>
      <div><h2 id="release-title">Publier les modifications</h2>{plan.label} · {season.structure.name}</div>
      <button disabled={busy} aria-label="Fermer" onClick={() => close(blocked)}><X size={18}/></button>
    </header>
    <section className={styles.review} tabIndex={0} aria-label="Aperçu de publication">
      {!review && !error && <p role="status">Analyse des plans liés…</p>}
      {review && <Summary review={review} choices={choices} submit={submit} busy={busy}/>}
      {error && <p role="alert">{error} <button disabled={busy} onClick={() => submit({})}>Actualiser l’aperçu</button></p>}
    </section>
    <footer>
      <span role="status" data-blocked={blocked || !!error}>{error ? "Analyse à reprendre" : busy || !review ? "Vérification…" :
        blocked ? "Publication bloquée" : "Prêt à publier"}</span>
      <button autoFocus disabled={busy} onClick={() => close(blocked)}>Annuler</button>
      <button className={styles.publish} disabled={busy || !!error || !review?.canPublish}
        onClick={() => submit(choices,review?.confirmation)}>{publishing ? "Publication…" : "Publier"}</button>
    </footer>
  </dialog>;
}

export function PublicationDialog({ view, mode, close }: {
  view: View; mode: Modal; close: () => void
}) {
  const { plan, season } = view;
  const recorded = useDraftNotice();
  const key = { groupId:plan.groupId, planId:plan.planId };
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, start] = useTransition();
  const [error, report] = useState("");
  const [version, inspect] = useState<Awaited<ReturnType<typeof consultPublication>>>();
  const [choices, setChoices] = useState<Awaited<ReturnType<typeof competitionChoices>>>();
  const { notify } = useToast();
  const router = useRouter();
  const publishing = mode === "publish";
  const title = publishing ? "Publier le plan de saison" : mode === "history" ? "Historique des versions" : "Ajouter une compétition";
  const { structure, publications, revision } = season;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (mode === "competition") {
      competitionChoices(plan.groupId,season.planned.start,season.planned.end)
        .then(items => setChoices(items.filter(m => !season.competitionIds.includes(m.id))))
        .catch(() => report("Impossible de charger le calendrier."));
    }
    return () => element.close();
  },[mode,plan.groupId,season.planned.start,season.planned.end,season.competitionIds]);

  function submit(eventId?: string) {
    if (busy) return;
    report("");
    start(async () => {
      try {
        if (eventId) {
          const data = { ...key, expected:revision, requestId:crypto.randomUUID(), competitions:[...season.competitionIds,eventId] };
          const result = await saveSeason(data);
          if ("error" in result) return report(result.error);
          if (plan.athleteId) notify("Plan annuel mis à jour");
          else recorded(data);
        } else {
          const result = await updatePublication(key,revision,"publish");
          if (!result.state) return report(result.error ?? "Publication impossible.");
          notify("Plan de saison publié avec succès.");
        }
        close();
        router.refresh();
      } catch { report("Connexion interrompue. Réessayez."); }
    });
  }
  return <dialog ref={dialog} className={styles.publication} aria-labelledby="season-confirm" aria-busy={busy}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header>
      <Send size={24}/>
      <div><h2 id="season-confirm">{title}</h2>{plan.label} · {plan.name}</div>
      <button disabled={busy} onClick={close} aria-label="Fermer"><X size={18}/></button>
    </header>
    {publishing && <>
      {["Dates de saison définies",season.blocks.length === 1 ? "1 bloc de planification" : season.blocks.length + " blocs de planification",
        season.meets.length === 1 ? "1 compétition associée" : season.meets.length + " compétitions associées",
        season.goals.length === 1 ? "1 objectif de saison défini" : season.goals.length + " objectifs de saison définis"].map(text =>
        <p key={text}>{text.startsWith("0 ") ? <CircleAlert color="#ad6300" aria-label="Facultatif"/> : <Check/>}{text}</p>)}
      <aside><Info size={20}/>Ce plan deviendra la version officielle de la saison. Tu pourras continuer à le modifier au fil de l’année.</aside>
    </>}
    {mode === "competition" && <div>
      {!choices && !error && <p role="status">Chargement du calendrier…</p>}
      {choices?.length === 0 && <p>Aucune autre compétition disponible dans le calendrier du groupe.</p>}
      {choices?.map(m => <button key={m.id} disabled={busy} onClick={() => submit(m.id)}>{m.title} · {date(m.date)}</button>)}
    </div>}
    {mode === "history" && <div>
      {!publications.length && <p>Aucune version publiée.</p>}
      {publications.map((p,i) => <button key={p.revision} disabled={busy} onClick={() => start(async () => {
        report("");
        try { inspect(await consultPublication(key,p.revision)); }
        catch { report("Impossible de consulter cette version."); }
      })}>Version {publications.length-i} · {new Date(p.publishedAt).toLocaleString("fr-CA")} · {p.author}</button>)}
      {version && <article aria-live="polite">
        <h3>{version.structure.name} · {range(version.structure)}</h3>
        {version.templateRevision && <p>Révision du modèle de groupe · {version.templateRevision}</p>}
        {version.structure.blocks.map(b => <p key={b.id}>{b.name} · {range(b)} · {b.objective}</p>)}
        <details><summary>Objectifs ({version.goals.length})</summary>
          {version.goals.map((g,i) => <p key={i}>{g.title} · {g.target} {g.unit} · {date(g.due)}</p>)}
        </details>
        <details><summary>Volumes hebdomadaires ({version.volumes.length})</summary>
          {version.volumes.map(w => <p key={w.week}>{date(w.week)} · {w.volume ?? "—"} plongeons</p>)}
        </details>
        <details><summary>Créneaux ({version.slots.length})</summary>
          {version.slots.map(s => <p key={s.id}>{date(s.date)} · {s.time} · {s.content}</p>)}
        </details>
        <details><summary>Compétitions et préparation physique</summary>
          {version.meets.map(m => <p key={m.id}>{date(m.date)} · {m.title}</p>)}
          {version.strength.map(w => <p key={w.week}>{date(w.week)} · {w.focus}</p>)}
        </details>
      </article>}
    </div>}
    {error && <p role="alert">{error}</p>}
    <footer><button disabled={busy} onClick={close}>{publishing ? "Annuler" : "Fermer"}</button>
      {publishing && <button className={styles.publish} disabled={busy || !structure.start || !structure.end} onClick={() => submit()}>
        {busy ? "Publication…" : "Confirmer la publication"}</button>}
    </footer>
  </dialog>;
}
