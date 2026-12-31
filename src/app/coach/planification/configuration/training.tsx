import type { Props } from "./draft";
import { useState } from "react";
import { equipmentList, trainingRows, typicalWeek, totals, type Preparation, type Training } from "@/lib/annual-plan/preparation";
import type { Configuration } from "@/lib/annual-plan/contracts";
import type { preparationContext } from "@/lib/annual-plan/service";
import { loadSchedule } from "./actions";

export type Context = Awaited<ReturnType<typeof preparationContext>>;
export type Inputs = { draft: Configuration; prep: Preparation; change: (values: Partial<Preparation>) => void;
  patch: (values: Partial<Configuration>) => void; people: Props["roster"]; label: (id: string) => string | undefined };

const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const standard = ["Tremplin 1 m", "Tremplin 3 m", "Plateforme", "Tremplin à sec", "Trampoline", "Salle de musculation"];

function Equipment({ label, row, facilities, update }: {
  label: string; row: Training; facilities: string[]; update: (value: Training) => void;
}) {
  const [extra, setExtra] = useState<string>();
  const selected = equipmentList(row.equipment);
  const options = [...new Set([...standard, ...facilities, ...(row.custom ?? [])])];
  const name = extra?.trim() ?? "";
  const next = [...selected, name].join(", ");
  const invalid = !name || name.includes(",") || options.includes(name) || selected.includes(name)
    || next.length > 200 || selected.length >= 12 || (row.custom?.length ?? 0) >= 40;
  function add() {
    if (invalid) return;
    update({ ...row, equipment: next, custom: [...(row.custom ?? []), name] });
    setExtra(undefined);
  }
  return <details className="sessionGear">
    <summary>Matériel du {label.toLowerCase()}{selected.length > 0 && " ✓"}</summary>
    <label className="field">Matériel et restrictions
      <input maxLength={200} value={row.equipment ?? ""} placeholder="Ex. 1 m seulement, 3 m fermé"
        onChange={e => update({ ...row, equipment: e.target.value })}/>
    </label>
    {selected.length > 12 && <p role="alert">Limitez la liste à 12 éléments séparés par des virgules.</p>}
    <div className="chips" role="group" aria-label={label + " · Matériel"}>
      {options.map(f => {
        const pressed = selected.includes(f);
        const value = (pressed ? selected.filter(item => item !== f) : [...selected, f]).join(", ");
        return <button key={f} type="button" aria-pressed={pressed} disabled={value.length > 200 || (!pressed && selected.length >= 12)}
          onClick={() => update({ ...row, equipment: value })}>{f}</button>;
      })}
      <button type="button" className="gearPlus" aria-label={"Ajouter une contrainte · " + label}
        aria-expanded={extra !== undefined} onClick={() => setExtra(extra === undefined ? "" : undefined)}>+</button>
    </div>
    {extra !== undefined && <div className="lineItem">
      <label className="field">Nouvelle contrainte
        <input autoFocus maxLength={100} value={extra} placeholder="Ex. Trampoline partagé"
          onChange={e => setExtra(e.target.value)} onKeyDown={e => {
            if (e.key === "Enter") { e.preventDefault(); add(); }
            if (e.key === "Escape") setExtra(undefined);
          }}/>
      </label>
      {name.includes(",") && <p role="alert">Ajoutez une seule contrainte à la fois, sans virgule.</p>}
      <button type="button" className="link" disabled={invalid} onClick={add}>Ajouter</button>
    </div>}
  </details>;
}

export function hours(minutes: number) {
  return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") : "");
}

function Duration({ label, value, set }: { label: string; value: number; set: (minutes: number) => void }) {
  return <input aria-label={label + " en minutes"} type="number" min={0} max={360}
    value={value || ""} placeholder="—" onChange={e => set(Math.min(360, Math.max(0, Math.round(Number(e.target.value)))))}/>;
}

type ScheduleInputs = Pick<Inputs,"prep"|"change"> & {draft:Pick<Configuration,"groupId"|"structure">};
export function Schedule({ draft, prep, change, run }: ScheduleInputs & { run: (work: () => Promise<void>) => void }) {
  const { week } = prep;
  const total = totals(week);
  const choices = prep.facilities.filter(f => !f.includes(","));
  const [message, setMessage] = useState("");
  async function importWeek() {
    setMessage("Lecture de l’horaire du groupe…");
    const { start, end } = draft.structure;
    const result = await loadSchedule(draft.groupId, start, end, prep.reference).catch(() => undefined);
    if (!result?.value) return setMessage("Impossible de lire l’horaire du groupe. Réessayez.");
    let best: ReturnType<typeof typicalWeek>;
    try { best = typicalWeek(result.value); }
    catch (error) { return setMessage(error instanceof Error ? error.message : "Vérifiez le calendrier."); }
    if (!best) return setMessage("Aucun horaire de groupe avec durée pour cette période.");
    if (best.week.some(d => trainingRows(prep, d).some(row => row.dry > 360 || row.water > 360))) return setMessage("Vérifiez les durées dans le calendrier.");
    if (!total.minutes || window.confirm("Reprendre la semaine du " + best.monday + " et remplacer l’horaire saisi ?")) {
      change({ week: best.week.map((day, i) => {
        const previous = trainingRows(prep, week[i]);
        function restoreGear(row: Training) {
          const match = previous.find(s => s.start === row.start) ?? (previous.length === 1 && !day.second ? previous[0] : undefined);
          return { ...row, equipment: match?.equipment, custom: match?.custom };
        }
        const [first, second] = trainingRows(prep, day).map(restoreGear);
        return first ? { ...first, second } : day;
      }) });
      setMessage("Semaine du " + best.monday + " importée. Vérifiez la répartition à sec et en piscine.");
    } else setMessage("Importation annulée.");
  }
  return <>
    <h2>Horaire hebdomadaire</h2>
    <p>Heure de début à Montréal et durées en minutes. Le bouton Repos retire tous les entraînements du jour.</p>
    <div className="training">
      <div className="trainingHead"><strong>Jour</strong><strong>Début</strong><strong>À sec</strong><strong>Piscine</strong></div>
      {week.map((day, i) => {
        function replaceDay(next: typeof day) {
          change({ week: week.map((item, index) => index === i ? next : item) });
        }
        function save(first: Training, second?: Training) {
          replaceDay({ ...first, second });
        }
        const empty = { dry: 0, water: 0, start: prep.dryStart ?? "06:00" };
        if (day.rest) return <div className="trainingDay restDay" key={i}>
          <strong>{days[i]}</strong>
          <span>Repos</span>
          <button type="button" className="link" aria-label={"Ajouter un entraînement · " + days[i]}
            onClick={() => save(empty)}>+ Ajouter un entraînement</button>
        </div>;
        const rows = trainingRows(prep, day);
        if (!rows.length) rows.push(empty);
        return <div className="trainingDay" key={i}>
          {rows.map((row, index) => {
            const label = days[i] + (index ? " · 2" : " · 1");
            const update = (value: Training) => index ? save(rows[0], value) : save(value, rows[1]);
            return <div className="trainingSession" key={index}>
              <div className="trainingName">
                <strong>{index ? "Séance 2" : days[i]}</strong>
                {!index && rows.length === 1 && <button type="button" className="link"
                  aria-label={"Ajouter un deuxième entraînement · " + days[i]} title="Ajouter un deuxième entraînement"
                  onClick={() => save(row, { dry: 0, water: 0, start: "16:00" })}>+</button>}
                {index === 1 && <button type="button" className="link" aria-label={"Retirer le deuxième entraînement · " + days[i]}
                  title="Retirer le deuxième entraînement" onClick={() => save(rows[0])}>×</button>}
              </div>
              <input type="time" aria-label={label + " · Début"} value={row.start}
                onChange={e => e.target.value && update({ ...row, start: e.target.value })}/>
              <Duration label={label + " · À sec"} value={row.dry} set={dry => update({ ...row, dry })}/>
              <Duration label={label + " · Piscine"} value={row.water} set={water => update({ ...row, water })}/>
              <div className="sessionTools">
                <Equipment label={days[i] + (rows.length > 1 ? " · " + row.start : "")}
                  row={row} facilities={choices} update={update}/>
                {!index && <button type="button" className="link" aria-label={"Mettre au repos · " + days[i]}
                  onClick={() => replaceDay({ rest: true, dry: 0, water: 0 })}>Repos</button>}
              </div>
            </div>;
          })}
        </div>;
      })}
      <div className="trainingTotal"><b>{total.days} j · {hours(total.minutes)}</b><b>{hours(total.dry)}</b><b>{hours(total.water)}</b></div>
    </div>
    <button className="link" onClick={() => run(importWeek)}>Importer l’horaire du groupe</button>
    <p role="status">{message}</p>
  </>;
}

export function Interruptions({ draft, prep, change }: ScheduleInputs) {
  const { start, end } = draft.structure;
  const { breaks } = prep;
  return <>
    <h2>Périodes d’interruption</h2>
    {breaks.map((b,i) => {
      const update = (v: Partial<typeof b>) => change({ breaks: breaks.map(item => item === b ? { ...b, ...v } : item) });
      return <details key={i} >
        <summary>{b.name || "Interruption"} · {b.start} – {b.end}</summary>
        <label className="field">Nom<input list="breakTypes" maxLength={200} value={b.name} onChange={e => update({ name: e.target.value })}/></label>
        <div className="pair">{(["start","end"] as const).map(k => <label className="field" key={k}>{k === "start" ? "Début" : "Fin"}
          <input type="date" min={start} max={end} value={b[k]} onChange={e => e.target.value && update({ [k]: e.target.value })}/></label>)}</div>
        <label className="consent"><input type="checkbox" checked={!!b.reduced} onChange={e => update({ reduced: e.target.checked ? { dry: 0, water: 0 } : undefined })}/>Horaire réduit</label>
        {b.reduced && <div className="pair">{(["dry","water"] as const).map(k => <label className="field" key={k}>
          {k === "dry" ? "À sec" : "Piscine"} · min/jour<Duration label={k} value={b.reduced![k]}
            set={v => update({ reduced: { ...b.reduced!, [k]: v } })}/></label>)}</div>}
        <button className="link" onClick={() => change({ breaks: breaks.filter(a => a !== b) })}>Supprimer</button>
      </details>;
    })}
    <datalist id="breakTypes">{["Vacances","Fermeture de piscine","Congé","Camp d’entraînement","Indisponibilité"].map(n => <option key={n}>{n}</option>)}</datalist>
    <button className="link" onClick={() => change({ breaks: [...breaks, { name: "Vacances", start, end: start }] })}>+ Ajouter une interruption</button>
  </>;
}
