import { useEffect, useRef, useState, useTransition } from "react";
import { Users, Check, CircleAlert, Info, Send, X } from "lucide-react";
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

function describe(value: unknown): string {
  if (value == null) return "Absent";
  if (typeof value !== "object") return String(value);
  return Object.entries(value).filter(([k]) => !["id","blockId"].includes(k))
    .map(([k,v]) => (k === "volume" ? "Volume " : "") + describe(v)).join(" · ");
}

export function GroupPublication({ view, close }: { view:View; close:()=>void }) {
  const { plan, season } = view;
  const ref = useRef<HTMLDialogElement>(null);
  const [review,setReview] = useState<Review>();
  const [choices,choose] = useState<Record<string,string[]>>({});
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
      if (answer.preview) setReview(answer.preview);
      else report(answer.error);
    }).catch(() => { if (active) report("Impossible de charger l’aperçu."); });
    return () => { active = false; dialog.close(); };
  },[planId,groupId,revision]);

  function submit(next: typeof choices, token?: string) {
    if (busy) return;
    report("");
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
    });
  }
  const people = review?.impacts ?? [];
  const conflicts = people.filter(p => p.problem || p.overlaps.length);
  const count = review?.count ?? 0;
  const changed = Object.values(choices).some(v => v.length);
  const issues = conflicts.reduce((n,p) => n + p.overlaps.length + Number(!!p.problem),0);
  return <dialog ref={ref} className={`${styles.publication} ${styles.groupDialog}`}
    aria-labelledby="release-title" aria-busy={busy} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header>
      <Users/>
      <div><h2 id="release-title">Publier les modifications</h2>{plan.label} · {season.structure.name}</div>
      <button type="button" disabled={busy} aria-label="Fermer" onClick={close}><X size={18}/></button>
    </header>
    <section className={styles.review}>
      {!review && !error && <p role="status">Analyse des plans liés…</p>}
      {review && <>
        <div className={styles.numbers}>
          <span><b>{count}</b>{count === 1 ? "Athlète concerné" : "Athlètes concernés"}</span>
          <span><b>{review.changes.length}</b>{review.changes.length === 1 ? "Élément modifié" : "Éléments modifiés"}</span>
          <span><b>{issues}</b>{issues === 1 ? "Conflit détecté" : "Conflits détectés"}</span>
        </div>
        {!people.some(p => p.problem) && !changed &&
          <p className={styles.preserved}><Check size={17}/>Les personnalisations individuelles seront conservées.</p>}
        {changed && <p>Seules les sections dont vous avez choisi le remplacement reprendront toutes les valeurs du groupe.</p>}
        {!!review.weeks.length && <p>Semaines déjà planifiées · {review.weeks.map(w => "S"+w).join(", ")}. Les séances existantes sont conservées.</p>}
        {conflicts.map(p => <article key={p.planId}>
          <strong>{p.label}</strong>{!p.applied && " · Plan individuel conservé"}
          {p.problem && <p role="alert">{p.problem}</p>}
          {[...new Set(p.overlaps.map(o => o.section))].map(k => <div key={k}>
            <b>{sectionNames[k]}</b>
            {p.overlaps.filter(o => o.section === k).map(o => <div key={o.id}>
              <strong>{o.label}</strong>
              <p>Individuel · {describe(o.current)}</p>
              <p>Groupe · {describe(o.incoming)}</p>
            </div>)}
            <select disabled={busy} aria-label={p.label+" · "+sectionNames[k]}
                value={choices[p.planId]?.includes(k) ? "group" : "local"}
                onChange={e => {
                  const list = (choices[p.planId] ?? []).filter(v => v !== k);
                  if (e.target.value === "group") list.push(k);
                  submit({ ...choices,[p.planId]:list });
                }}>
                <option value="local">Conserver la section individuelle</option>
                <option value="group">Remplacer toute la section par celle du groupe</option>
              </select>
          </div>)}
        </article>)}
        {!!count && <details><summary>Voir {count === 1 ? "l’athlète concerné" : "les "+count+" athlètes concernés"}</summary>
          {people.filter(p => p.applied).map(p => <div className={styles.member} key={p.planId}>
            <b>{p.label.split(" ").filter(Boolean).map(n => n[0]).slice(0,2).join("")}</b>
            <div><strong>{p.label}</strong> · {p.problem ? "Bloqué" : p.overlaps.length ? "Conflit traité" : "Mise à jour prévue"}
              {!!p.custom.length && <p>{p.custom.length} section(s) personnalisée(s) conservée(s) · {p.custom.map(k => sectionNames[k]).join(", ")}</p>}
              {p.updates.map(d => <p key={d.id}>{d.kind} · {sectionNames[d.section]} · {d.label}</p>)}
            </div>
          </div>)}
        </details>}
        {!!review.changes.length && <details><summary>Changements du groupe</summary>
          {review.changes.map(d => <p key={d.id}>{d.kind} · {sectionNames[d.section]} · {d.label}</p>)}
        </details>}
      </>}
      {error && <p role="alert">{error} <button disabled={busy} onClick={() => submit({})}>Actualiser l’aperçu</button></p>}
    </section>
    <footer>
      <button disabled={busy} onClick={close}>Annuler</button>
      <button className={styles.publish} disabled={busy || !!error || !review || people.some(p => p.problem)}
        onClick={() => submit(choices,review?.confirmation)}>Confirmer la publication</button>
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
