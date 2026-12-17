"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { APP_TIME_ZONE, formatMontrealDate, toMontrealDateTimeInputValue } from "@/lib/timezone";
import { dnaProfiles, replayStart, replayEnd, type Replay2026Athlete, type Replay2026Row, type ReplaySettings } from "@/lib/replay/edition-2026";
import { Replay2026Player } from "@/components/replay/player-2026";
import styles from "@/components/replay/replay.module.css";
import { generateReplay2026, previewReplay2026, updateReplay2026 } from "./edition-actions";

type Preview = Awaited<ReturnType<typeof previewReplay2026>>;

export function Replay2026Studio({ roster, rows }: { roster: Replay2026Athlete[]; rows: Replay2026Row[] }) {
  const router = useRouter();
  const [period, setPeriod] = useState({ start: replayStart, end: replayEnd });
  const [preview, setPreview] = useState<Preview | null>(null);
  const previewOverlay = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState<"native" | "expanded" | null>(null);
  const [reviewed, setReviewed] = useState<{ id: string; revision: number } | null>(null);
  const [schedule, setSchedule] = useState<Pick<Replay2026Row, "id" | "revision" | "status" | "availableAt"> | null>(null);
  const [settingsRow, setSettingsRow] = useState<Replay2026Row | null>(null);
  const [error, setError] = useState("");
  const [pending, transition] = useTransition();

  useEffect(() => {
    function syncFullscreen() {
      const active = previewOverlay.current !== null && document.fullscreenElement === previewOverlay.current;
      setFullscreen(current => active ? "native" : current === "native" ? null : current);
    }

    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  function closePreview() {
    setFullscreen(null);
    setPreview(null);
  }

  async function toggleFullscreen() {
    const overlay = previewOverlay.current;
    if (!overlay) return;

    if (document.fullscreenElement === overlay) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (fullscreen === "expanded") {
      setFullscreen(null);
      return;
    }

    if (document.fullscreenEnabled) {
      try {
        await overlay.requestFullscreen();
        return;
      } catch {
        if (previewOverlay.current !== overlay) return;
      }
    }
    setFullscreen("expanded");
  }

  function run(action: () => Promise<void>) {
    transition(async () => {
      setError("");
      try {
        await action();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Impossible de modifier le Replay.");
      }
    });
  }

  async function openPreview(id: string) {
    const opened = await previewReplay2026(id);
    setPreview(opened);
    setReviewed(opened.frozen ? null : { id, revision: opened.revision });
  }

  async function refreshPreview(id: string, revision: number) {
    await updateReplay2026(id, revision, { type: "refresh" });
    await openPreview(id);
  }

  function schedulePublication(event: FormEvent<HTMLFormElement>, row: NonNullable<typeof schedule>) {
    event.preventDefault();
    const localTime = String(new FormData(event.currentTarget).get("publication"));
    run(async () => {
      await updateReplay2026(row.id, row.revision, { type: row.status === "scheduled" ? "reschedule" : "schedule", localTime });
      setSchedule(null);
    });
  }

  const periodRows = rows.filter(row => row.start === period.start && row.end === period.end);
  const periods = Array.from(new Map(rows.map(row => [row.start + "/" + row.end, { start: row.start, end: row.end }])).values());
  return <section className={styles.studio} aria-labelledby="replay-2026-heading">
    <header className={styles.header}><div><h1 id="replay-2026-heading">DivePlan Replay 2026</h1><p>Choisis la période et génère le Replay de chaque athlète.</p></div></header>
    <div className={styles.toolbar}>
      <label>Début <input type="date" min={replayStart} max={period.end || replayEnd} value={period.start} onChange={e => setPeriod({ ...period, start: e.target.value })}/></label>
      <label>Fin <input type="date" min={period.start || replayStart} max={replayEnd} value={period.end} onChange={e => setPeriod({ ...period, end: e.target.value })}/></label>
      <label>Périodes enregistrées <select value={period.start + "/" + period.end} onChange={e => {
        const [start, end] = e.target.value.split("/");
        setPeriod({ start, end });
      }}>
        <option value={replayStart + "/" + replayEnd}>Année 2026</option>
        {!periods.some(p => p.start === period.start && p.end === period.end) && (period.start !== replayStart || period.end !== replayEnd) && <option value={period.start + "/" + period.end}>Période sélectionnée</option>}
        {periods.filter(p => p.start !== replayStart || p.end !== replayEnd).map(p => <option key={p.start + p.end} value={p.start + "/" + p.end}>{p.start} → {p.end}</option>)}
      </select></label>
    </div>
    {!preview && !schedule && !settingsRow && error && <p role="alert">{error}</p>}
    <div className={styles.roster}>
      {roster.map(athlete => {
        const row = periodRows.find(r => r.athleteId === athlete.id);
        const status = row?.status ?? "create";
        return <article key={athlete.id}>
          <div className={styles.avatar}>{athlete.name.slice(0, 1)}</div>
          <div><b>{athlete.name}</b><small>{athlete.groupName}</small></div>
          <div><b>{{ create: "À créer", draft: "Brouillon", scheduled: "Programmé", published: "Publié" }[status]}</b>
            {row?.availableAt && <small>{formatMontrealDate(row.availableAt, { dateStyle: "medium", timeStyle: "short" })} · {APP_TIME_ZONE}</small>}
          </div>
          {!row ? <button disabled={pending || !period.start || !period.end || period.start > period.end}
            onClick={() => run(async () => openPreview(await generateReplay2026(athlete.id, period)))}>Générer le Replay</button>
            : <>
              <button disabled={pending} onClick={() => run(() => openPreview(row.id))}>{status === "published" ? "Ouvrir le Replay" : "Prévisualiser"}</button>
              {status === "draft" && <>
                <button disabled={pending} onClick={() => run(() => refreshPreview(row.id, row.revision))}>Actualiser les données</button>
                <button disabled={pending} onClick={() => { setError(""); setSettingsRow(row); }}>Réglages</button>
                <button disabled={pending} onClick={() => run(async () => {
                  if (reviewed?.id === row.id && reviewed.revision === row.revision) setSchedule(row);
                  else await openPreview(row.id);
                })}>Programmer la publication</button>
              </>}
              {status === "scheduled" && <>
                <button disabled={pending} onClick={() => { setError(""); setSchedule(row); }}>Modifier la date</button>
                <button disabled={pending} onClick={() => run(async () => {
                  await updateReplay2026(row.id, row.revision, { type: "cancel" });
                  setReviewed(null);
                })}>Annuler la programmation</button>
              </>}
            </>}
        </article>;
      })}
      {!roster.length && <p>Aucun athlète actif dans tes groupes.</p>}
    </div>
    {preview && <div ref={previewOverlay} className={`${styles.overlay}${fullscreen ? ` ${styles.fullscreenPreview}` : ""}`}
      onKeyDown={event => {
        if (event.key === "Escape" && fullscreen === "expanded") setFullscreen(null);
      }}>
      <section className={styles.previewDialog} role="dialog" aria-modal="true" aria-label="Prévisualisation Replay 2026">
        <div className={styles.toolbar}>
          <button onClick={closePreview}>Quitter l’aperçu</button>
          <button type="button" onClick={() => void toggleFullscreen()}>{fullscreen ? "Quitter le plein écran" : "Plein écran"}</button>
          {!preview.frozen && preview.snapshot.attendanceBasis === "group-and-individual" && <button onClick={() => {
            closePreview();
            setSchedule({ id: preview.id, revision: preview.revision, status: "draft", availableAt: null });
          }}>Programmer la publication</button>}
          {!preview.frozen && preview.snapshot.attendanceBasis !== "group-and-individual" && <button disabled={pending}
            onClick={() => run(() => refreshPreview(preview.id, preview.revision))}>Actualiser les données</button>}
        </div>
        {!preview.frozen && preview.snapshot.attendanceBasis !== "group-and-individual" &&
          <p className={styles.dialog}>Actualise le brouillon pour recalculer les présences et leur durée avant de programmer la publication.</p>}
        {error && <p role="alert">{error}</p>}
        <div className={styles.previewPlayer}>
          <Replay2026Player key={preview.id + ":" + preview.revision} snapshot={preview.snapshot} immersive={fullscreen !== null}/>
        </div>
      </section>
    </div>}
    {schedule && <div className={styles.overlay}>
      <form role="dialog" aria-modal="true" aria-labelledby="schedule-heading" className={styles.dialog} onSubmit={event => schedulePublication(event, schedule)}>
        <h2 id="schedule-heading">{schedule.status === "scheduled" ? "Modifier la date" : "Programmer la publication"}</h2>
        <label>Date et heure · {APP_TIME_ZONE}<input name="publication" type="datetime-local" required
          defaultValue={schedule.availableAt ? toMontrealDateTimeInputValue(schedule.availableAt) : ""}/></label>
        <p>La version prévisualisée devient accessible à l’athlète à l’heure choisie.</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={pending} onClick={() => setSchedule(null)}>Fermer</button>
        <button disabled={pending} type="submit">Enregistrer la programmation</button>
      </form>
    </div>}
    {settingsRow && <ReplaySettingsDialog key={settingsRow.id} row={settingsRow} pending={pending} error={error}
      close={() => setSettingsRow(null)}
      save={settings => run(async () => {
        await updateReplay2026(settingsRow.id, settingsRow.revision, { type: "settings", settings });
        setSettingsRow(null);
        await openPreview(settingsRow.id);
      })}/>}
  </section>;
}

function ReplaySettingsDialog({ row, close, save, pending, error }: {
  row: Replay2026Row; close: () => void; save: (settings: ReplaySettings) => void; pending: boolean; error: string;
}) {
  const [settings, setSettings] = useState(row.settings);
  const editResult = (index: number, result: ReplaySettings["results"][number]) => {
    setSettings(current => ({ ...current, results: current.results.map((r, i) => i === index ? result : r) }));
  };
  return <div className={styles.overlay}><form role="dialog" aria-modal="true" aria-labelledby="replay-settings-heading" className={styles.dialog}
    onSubmit={event => { event.preventDefault(); save(settings); }}>
    <h2 id="replay-settings-heading">Réglages du Replay 2026</h2>
    <label>Profil ADN <select value={settings.dnaSettings?.profile ?? ""} onChange={e => {
      const profile = e.target.value as keyof typeof dnaProfiles | "";
      setSettings({ ...settings, dnaSettings: profile ? { profile } : null });
    }}>
      <option value="">Aucun profil</option>
      {Object.entries(dnaProfiles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select></label>
    <label>Direction <select value={settings.directionSettings.family} onChange={e => setSettings({
      ...settings, directionSettings: { ...settings.directionSettings, family: e.target.value as ReplaySettings["directionSettings"]["family"] },
    })}><option value="auto">Automatique</option><option value="1">Avant</option><option value="2">Arrière</option><option value="3">Renversé</option><option value="4">Retourné</option></select></label>
    <label>Blague personnalisée <textarea maxLength={150} value={settings.directionSettings.joke} onChange={e => setSettings({ ...settings, directionSettings: { ...settings.directionSettings, joke: e.target.value } })}/></label>
    <small>Utilise {"{nombre}"} pour insérer le total.</small>
    <fieldset>
      <legend>Résultats officiels validés par le coach</legend>
      <p>Ces scores alimentent la page d’évolution en compétition du Replay. Ajoute au moins deux résultats à des dates différentes pour une même hauteur afin de calculer la variation.</p>
      {settings.results.map((result, index) => <fieldset key={index}>
        <legend>Résultat {index + 1}</legend>
        <label>Date<input type="date" required min={row.start} max={row.end} value={result.date} onChange={e => editResult(index, { ...result, date: e.target.value })}/></label>
        <label>Hauteur (m)<input type="number" required min={0.1} max={30} step="any" value={result.height || ""} onChange={e => editResult(index, { ...result, height: Number(e.target.value) })}/></label>
        <label>Score <input type="number" min={0} max={10000} step="any" value={result.points ?? ""} onChange={e => editResult(index, { ...result, points: e.target.value === "" ? undefined : Number(e.target.value) })}/></label>
        <label><input type="checkbox" checked={result.personalRecord} onChange={e => editResult(index, { ...result, personalRecord: e.target.checked })}/> Record personnel</label>
        <label><input type="checkbox" checked={!!result.bestDive} onChange={e => editResult(index, { ...result, bestDive: e.target.checked ? { code: "", mark: 0 } : undefined })}/> Meilleur plongeon</label>
        {result.bestDive && <>
          <label>Code <input required maxLength={12} value={result.bestDive.code} onChange={e => editResult(index, { ...result, bestDive: { code: e.target.value, mark: result.bestDive!.mark } })}/></label>
          <label>Note sur 10 <input type="number" required min={0} max={10} step="any" value={result.bestDive.mark} onChange={e => editResult(index, { ...result, bestDive: { code: result.bestDive!.code, mark: Number(e.target.value) } })}/></label>
        </>}
        <button type="button" onClick={() => setSettings({ ...settings, results: settings.results.filter((_, i) => index !== i) })}>Retirer le résultat</button>
      </fieldset>)}
      <button type="button" disabled={settings.results.length >= 100} onClick={() => setSettings({ ...settings, results: [...settings.results, { date: "", height: 1, personalRecord: false }] })}>Ajouter un résultat</button>
    </fieldset>
    <label><input type="checkbox" checked={settings.exportEnabled} onChange={e => setSettings({ ...settings, exportEnabled: e.target.checked })}/> Autoriser l’export PNG</label>
    {settings.exportEnabled && <label><input type="checkbox" checked={settings.guardianConsent} onChange={e => setSettings({ ...settings, guardianConsent: e.target.checked })}/> Accord du représentant légal obtenu si l’athlète est mineur</label>}
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={pending} onClick={close}>Fermer</button>
    <button type="submit" disabled={pending}>Enregistrer et prévisualiser</button>
  </form></div>;
}
