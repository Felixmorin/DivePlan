import type { Props } from "./draft";
import { useState } from "react";
import { equipmentList, startTime, typicalWeek, totals, type Preparation } from "@/lib/annual-plan/preparation";
import type { Configuration } from "@/lib/annual-plan/contracts";
import type { preparationContext } from "@/lib/annual-plan/service";
import { loadSchedule } from "./actions";

export type Context = Awaited<ReturnType<typeof preparationContext>>;
export type Inputs = { draft: Configuration; prep: Preparation; change: (values: Partial<Preparation>) => void;
  patch: (values: Partial<Configuration>) => void; people: Props["roster"]; label: (id: string) => string | undefined };

const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const sessions = [
  { kind: "dry", name: "À sec", start: "dryStart", gear: "dryEquipment" },
  { kind: "water", name: "Piscine", start: "waterStart", gear: "waterEquipment" }
] as const;

export function hours(minutes: number) {
  return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") : "");
}

function Duration({ label, value, set }: { label: string; value: number; set: (minutes: number) => void }) {
  return <input aria-label={label + " en minutes"} type="number" min={0} max={360}
    value={value || ""} placeholder="—" onChange={e => set(Math.min(360, Math.max(0, Math.round(Number(e.target.value)))))}/>;
}

export function Schedule({ draft, prep, change, run }: Inputs & { run: (work: () => Promise<void>) => void }) {
  const { week } = prep;
  const total = totals(week);
  const choices = prep.facilities.filter(f => !f.includes(","));
  const [message, setMessage] = useState("");
  async function importWeek() {
    setMessage("Lecture de l’horaire du groupe…");
    const { start, end } = draft.structure;
    const result = await loadSchedule(draft.groupId, start, end, prep.reference).catch(() => undefined);
    if (!result?.value) return setMessage("Impossible de lire l’horaire du groupe. Réessayez.");
    const best = typicalWeek(result.value);
    if (!best) return setMessage("Aucun horaire de groupe avec durée pour cette période.");
    if (best.week.some(d => d.dry > 360 || d.water > 360)) return setMessage("Vérifiez les durées dans le calendrier.");
    if (!total.minutes || window.confirm("Reprendre la semaine du " + best.monday + " et remplacer l’horaire saisi ?")) {
      change({ week: best.week.map((day, i) => ({
        ...day, dryEquipment: week[i].dryEquipment, waterEquipment: week[i].waterEquipment
      })) });
      setMessage("Semaine du " + best.monday + " importée. Vérifiez la répartition à sec et en piscine.");
    } else setMessage("Importation annulée.");
  }
  return <>
    <h2>Horaire hebdomadaire</h2>
    <p>Indiquez la durée en minutes, puis l’heure de début à Montréal. Laissez la durée vide les jours de repos.</p>
    <div className="training">
      <strong>Jour</strong><strong>À sec</strong><strong>Piscine</strong>
      {week.map((day, i) => {
        function setDay(next: typeof day) {
          change({ week: week.map((item, index) => index === i ? next : item) });
        }
        const active = sessions.filter(s => day[s.kind]);
        const hasGear = active.some(s => day[s.gear]?.trim());
        return <div className="trainingDay" key={i}>
          <button title="Mettre au repos" aria-label={days[i] + " · Mettre au repos"}
            onClick={() => setDay({ dry: 0, water: 0 })}>
            {days[i]}{!active.length && <small>Repos</small>}
          </button>
          {sessions.map(({ kind, name, start }) => <div className="trainingSession" key={kind}>
            <Duration label={days[i] + " · " + name} value={day[kind]} set={v => setDay({ ...day, [kind]: v })}/>
            {day[kind] > 0 && <input type="time" aria-label={days[i] + " · " + name + " · Heure de début"}
              value={startTime(prep, day, kind)} onChange={e => setDay({ ...day, [start]: e.target.value || undefined })}/>}
          </div>)}
          {active.length > 0 && <details className="sessionGear">
            <summary>Matériel du {days[i].toLowerCase()}{hasGear && " ✓"}</summary>
            {active.map(({ kind, name, gear }) => {
              const selected = equipmentList(day[gear]);
              return <div key={kind}>
                <label className="field">{name} · Matériel et restrictions
                  <input maxLength={200} value={day[gear] ?? ""} placeholder={kind === "dry" ? "Ex. un seul trampoline" : "Ex. 1 m seulement, 3 m fermé"}
                    onChange={e => setDay({ ...day, [gear]: e.target.value })}/>
                </label>
                {selected.length > 12 && <p role="alert">Limitez la liste à 12 éléments séparés par des virgules.</p>}
                {choices.length > 0 && <div className="chips" role="group" aria-label={days[i] + " · " + name + " · Installations"}>
                  {choices.map(f => {
                    const pressed = selected.includes(f);
                    const next = (pressed ? selected.filter(item => item !== f) : [...selected, f]).join(", ");
                    return <button key={f} type="button" aria-pressed={pressed} disabled={next.length > 200 || (!pressed && selected.length >= 12)}
                      onClick={() => setDay({ ...day, [gear]: next })}>{f}</button>;
                  })}
                </div>}
              </div>;
            })}
          </details>}
        </div>;
      })}
      <b>{total.days} j · {hours(total.minutes)}</b><b>{hours(total.dry)}</b><b>{hours(total.water)}</b>
    </div>
    <button className="link" onClick={() => run(importWeek)}>Importer l’horaire du groupe</button>
    <p role="status">{message}</p>
  </>;
}

export function Facilities({ draft, prep, change }: Inputs) {
  const { start, end } = draft.structure;
  const options = ["Tremplin 1 m", "Tremplin 3 m", "Plateforme", "Tremplin à sec", "Trampoline", "Salle de musculation"];
  const [extra, setExtra] = useState("");
  const { facilities, breaks } = prep;
  return <>
    <h2>Contraintes et installations</h2>
    <p>Les installations sélectionnées sont proposées dans « Matériel » pour chaque entraînement.</p>
    <div className="chips">{[...new Set([...options, ...facilities])].map(f =>
      <button key={f} aria-pressed={facilities.includes(f)} onClick={() => change({
        facilities: facilities.includes(f) ? facilities.filter(x => x !== f) : [...facilities, f]
      })}>{facilities.includes(f) && "✓ "}{f}</button>)}</div>
    <div className="lineItem"><label className="field">Autre installation<input value={extra} maxLength={100}
      onChange={e => setExtra(e.target.value)}/></label>
      <button className="link" disabled={!extra.trim() || facilities.includes(extra.trim())}
        onClick={() => { change({ facilities: [...facilities, extra.trim()] }); setExtra(""); }}>Ajouter</button></div>
    <h2 className="subheading">Périodes d’interruption</h2>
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
