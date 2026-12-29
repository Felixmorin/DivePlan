import { useEffect, useRef, useState, useTransition } from "react";
import { Check, CircleAlert, Info, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { competitionChoices, consultPublication, saveSeason, updatePublication } from "@/app/coach/planification/season-actions";
import { useToast } from "@/components/ui/toast-provider";
import type { View } from "./season-timeline";
import type { Panel } from "./season-editor";
import { date, range } from "./season-format";
import styles from "./annual-season.module.css";

export type Modal = "history" | "publish" | "competition";

export function PublicationDialog({ view, mode, close, show }: {
  view: View; mode: Modal; close: () => void; show: (panel:Panel) => void
}) {
  const { plan, season } = view;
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
          if (result.preview) {
            close();
            show({ kind:"edit", publication:{ data, preview:result.preview, saved:() => {} } });
            return;
          }
          notify("Compétition associée au plan.");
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
