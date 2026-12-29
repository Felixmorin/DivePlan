import type { usePlanningTooltip, weekDetails } from "./planning-element-tooltip";
import { useState } from "react";
import type { VolumeWeek } from "@/lib/annual-plan/weekly-volume";
import type { Period, Season } from "@/lib/annual-plan/season";
import { number, range } from "./season-format";
import css from "./season-dashboard.module.css";

const units = { hours:"Heures", dives:"Plongeons", sessions:"Séances" };
type Unit = keyof typeof units;
type Series = "initial" | "current" | "actual";

const monthLabel = new Intl.DateTimeFormat("fr-CA",{ month:"long",year:"numeric",timeZone:"UTC" });

export function TrainingHistory({ history, group }: { history: Season["history"]; group: boolean }) {
  const { months } = history;
  const totals = months.reduce((sum,m) => ({
    sessions:sum.sessions + m.sessions, minutes:sum.minutes + m.minutes,
    dives:sum.dives + m.dives, manual:sum.manual + m.manual, absences:sum.absences + m.absences
  }), { sessions:0,minutes:0,dives:0,manual:0,absences:0 });
  function values(row: typeof totals) {
    return <>
      <td>{number.format(row.sessions)}</td>
      <td>{number.format(row.minutes / 60)}</td>
      <td>{number.format(row.dives)}</td>
      <td>{number.format(row.manual)}</td>
      <td>{number.format(row.absences)}</td>
    </>;
  }
  return <section className={css.history}>
    <h2>Historique des entraînements</h2>
    <p>{range(history)} · {group ? "Groupe entier" : "Athlète sélectionné"}</p>
    {months.length ? <>
      <div className={css.historyTable}>
        <table aria-label="Charge enregistrée par mois">
          <thead><tr><th scope="col">Mois</th><th scope="col">Séances</th><th scope="col">Heures</th>
            <th scope="col">Plongeons</th><th scope="col">Dont saisies manuelles</th><th scope="col">Absences</th></tr></thead>
          <tbody>{months.map(row => <tr key={row.month}>
            <th scope="row">{monthLabel.format(new Date(row.month + "-01"))}</th>{values(row)}
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th>{values(totals)}</tr></tfoot>
        </table>
      </div>
      <p>Les heures correspondent à la durée des séances terminées ou avec des plongeons enregistrés.
        {group && " Une séance compte une fois pour le groupe. Le tableau cumule les plongeons du groupe et le graphique affiche la moyenne par athlète pour chaque séance et chaque journée de saisie manuelle."}</p>
    </> : <p>Aucune activité enregistrée sur cette période.</p>}
  </section>;
}

export function WeeklyVolume({ trigger, weekHint, rows, position, today, group, open, track }: {
  trigger:ReturnType<typeof usePlanningTooltip>["trigger"];
  weekHint:(week:VolumeWeek)=>ReturnType<typeof weekDetails>;
  rows:VolumeWeek[]; position:(p:Period)=>React.CSSProperties; today:string; group:boolean;
  open:(week:string)=>void; track:()=>void;
}) {
  const [unit, setUnit] = useState<Unit>("hours");
  const changed = rows.some(w => w.initial[unit] !== w.current[unit]);
  const maximum = Math.max(1,...rows.flatMap(w => [w.initial[unit] ?? 0,w.current[unit] ?? 0,w.actual[unit] ?? 0]));
  const step = Math.ceil(maximum / 4);
  const y = (value:number) => 100 - value * 100 / (4 * step);
  const centers = rows.map(w => {
    const box = position(w);
    return parseFloat(String(box.left)) + parseFloat(String(box.width))/2;
  });
  function invalid(w:VolumeWeek) {
    return w.partial || (w.start <= today && today <= w.end && w.actual[unit] != null) || (unit === "dives" && w.incompleteDives);
  }
  function comparison(w:VolumeWeek) {
    const { initial, current, actual } = w;
    const recorded = actual[unit];
    const target = current[unit];
    const delta = recorded != null && target != null && w.end < today && !invalid(w) ? recorded - target : null;
    const value = (n:number|null) => n == null ? "Non renseigné" : number.format(n);
    return ["Initial · " + value(initial[unit]), "Ajusté · " + value(target),
      "Réalisé · " + (w.start > today ? "À venir" : value(recorded)) + (invalid(w) ? " (partiel)" : ""),
      "Écart sur ajusté · " + (delta == null ? "—" : (delta > 0 ? "+" : "") + value(delta))].join("\n");
  }
  function hint(w:VolumeWeek) {
    const status = w.start <= today && w.end >= today ? " · En cours" : "";
    return "S" + w.number + " · " + range(w,false) + status + "\n" + comparison(w);
  }
  function curve(key: Series) {
    const nodes = [];
    let line = "";
    let start = 0;
    for (let i = 0; i < rows.length; i++) {
      const value = rows[i][key][unit];
      if (value == null) continue;
      if (!line) start = centers[i];
      line += (line ? " L" : "M") + centers[i] + " " + y(value);
      if (rows[i+1]?.[key][unit] != null) continue;
      nodes.push(<g key={i}>
        {key === "actual" && <path d={line + " V100 H" + start + " Z"} fill="#16bba022"/>}
        <path d={line} fill="none" vectorEffect="non-scaling-stroke" stroke="currentColor"
          strokeWidth={key === "actual" ? 2.5 : 2} strokeDasharray={key === "actual" ? undefined : key === "current" ? "7 5" : "3 4"}/>
      </g>);
      line = "";
    }
    return <div className={css.series} data-series={key} aria-hidden>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">{nodes}</svg>
      {rows.map((w,i) => {
        const v = w[key][unit];
        return v != null && (key === "actual" || (rows[i-1]?.[key][unit] == null && rows[i+1]?.[key][unit] == null))
          ? <i key={w.key} data-partial={key === "actual" && invalid(w)} style={{left:centers[i]+"%",top:y(v)+"%"}}/> : null;
      })}
    </div>;
  }
  const empty = rows.every(w => w.initial[unit] == null && w.current[unit] == null && w.actual[unit] == null);
  return <>
    <div className={css.legend}>
      <button onClick={track} title="Heures calculées avec la durée des séances terminées ou avec des plongeons enregistrés. Les cercles creux signalent un relevé partiel.">Volume hebdomadaire</button>
      <select aria-label="Unité du volume hebdomadaire" value={unit} onChange={e => setUnit(e.target.value as Unit)}>
        {Object.entries(units).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      <small>{group ? unit === "dives" ? "Moyenne par séance et par athlète" : "Groupe · par créneau" : "Individuel"}</small>
      <span>Réalisé</span><span>{changed ? "Ajusté" : "Planifié"}</span>{changed && <span>Initial</span>}
    </div>
    <div className={css.plot}>
      {[0,1,2,3,4].map(i => <div className={css.tick} key={i} style={{top:y(i*step)+"%"}}><small>{i*step}</small></div>)}
      {changed && curve("initial")}{curve("current")}{curve("actual")}
      {empty && <div className={css.empty}>Volume à renseigner</div>}
      {rows.map(w => <button key={w.key} style={position(w)} aria-label={units[unit]+" · "+hint(w)} onClick={() => open(w.key)}
        {...trigger("volume-"+w.number, () => ({
          ...weekHint(w),
          partial:invalid(w) || w.current[unit] == null || w.current.sessions == null ||
            w.current.hours == null || (w.end < today && w.actual[unit] == null),
          extra:<div style={{whiteSpace:"pre-line"}}>{units[unit]} · {comparison(w)}</div>
        }))}>
        <small>{invalid(w) && "◐"}{w.start <= today && today <= w.end && "S"+w.number}</small>
      </button>)}
    </div>
  </>;
}
