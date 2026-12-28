import type { Props } from "./draft";
import { useState } from "react";
import { emptyWeek, totals, type Preparation } from "@/lib/annual-plan/preparation";
import type { Configuration } from "@/lib/annual-plan/contracts";
import type { preparationContext } from "@/lib/annual-plan/service";
import { iso } from "./periods";

export type Context = Awaited<ReturnType<typeof preparationContext>>;
export type Inputs = { draft: Configuration; prep: Preparation; change: (values: Partial<Preparation>) => void;
  patch: (values: Partial<Configuration>) => void; people: Props["roster"]; context?: Context; label: (id: string) => string | undefined };

const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
export function hours(minutes: number) {
  return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") : "");
}

function Duration({ label, value, set }: { label: string; value: number; set: (minutes: number) => void }) {
  return <input aria-label={label + " en minutes"} type="number" min={0} max={360}
    value={value || ""} placeholder="—" onChange={e => set(Math.min(360, Math.max(0, Math.round(Number(e.target.value)))))}/>;
}

export function Schedule({ prep, change, context }: Inputs) {
  const { week } = prep;
  const total = totals(week);
  const [message, setMessage] = useState("");
  function importWeek() {
    const weeks = new Map<string, Preparation["week"]>();
    for (const entry of context?.schedule ?? []) {
      if (!entry.duration || entry.duration < 1) continue;
      const index = (new Date(entry.date).getUTCDay() + 6) % 7;
      const monday = iso(entry.date, -index);
      const values = weeks.get(monday) ?? emptyWeek();
      const field = /sec|muscul|trampo|dryland/i.test(entry.title) ? "dry" : "water";
      values[index][field] += entry.duration;
      weeks.set(monday, values);
    }
    const counts = new Map<string, number>();
    const choices = [...weeks].reverse();
    for (const [, value] of choices) {
      const key = JSON.stringify(value);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const best = choices.sort((a,b) => counts.get(JSON.stringify(b[1]))! - counts.get(JSON.stringify(a[1]))!)[0];
    if (!best) return setMessage("Aucun horaire de groupe avec durée pour cette période.");
    if (best[1].some(d => d.dry > 360 || d.water > 360)) return setMessage("Vérifiez les durées dans le calendrier.");
    if (window.confirm("Reprendre la semaine du " + best[0] + " et remplacer l’horaire saisi ?")) {
      change({ week: best[1] });
      setMessage("Semaine du " + best[0] + " importée. Vérifiez la répartition à sec et en piscine.");
    }
  }
  return <>
    <h2>Horaire hebdomadaire</h2>
    <p>Durées en minutes</p>
    <div className="training">
      <strong>Jour</strong><strong>À sec</strong><strong>Piscine</strong>
      {week.map((d, i) => <div className="trainingDay" key={i}>
        <button title="Mettre au repos" onClick={() => change({ week: week.map((v, n) => i === n ? { dry: 0, water: 0 } : v) })}>
          {days[i]}{!d.dry && !d.water && <small>Repos</small>}</button>
        {(["dry","water"] as const).map(k => <Duration key={k} label={days[i] + (k === "dry" ? " à sec" : " en piscine")}
          value={d[k]} set={v => change({ week: week.map((a,n) => i === n ? { ...d, [k]: v } : a) })}/>)}
      </div>)}
      <b>{total.days} j · {hours(total.minutes)}</b><b>{hours(total.dry)}</b><b>{hours(total.water)}</b>
    </div>
    <button className="link" disabled={!context} onClick={importWeek}>Importer l’horaire du groupe</button>
    <p role="status">{message}</p>
    {total.days > 0 && <div className="pair">
      <label className="field">Début à sec<input type="time" value={prep.dryStart ?? "06:00"}
        onChange={e => change({ dryStart: e.target.value || undefined })}/></label>
      <label className="field">Début en piscine<input type="time" value={prep.waterStart ?? "08:00"}
        onChange={e => change({ waterStart: e.target.value || undefined })}/></label>
    </div>}
  </>;
}

export function Facilities({ draft, prep, change }: Inputs) {
  const { start, end } = draft.structure;
  const options = ["Tremplin 1 m", "Tremplin 3 m", "Plateforme", "Tremplin à sec", "Trampoline", "Salle de musculation"];
  const [extra, setExtra] = useState("");
  const { facilities, breaks } = prep;
  return <>
    <h2>Contraintes et installations</h2>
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
