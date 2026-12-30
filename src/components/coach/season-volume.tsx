import type { usePlanningTooltip } from "./planning-element-tooltip";
import type { VolumeWeek } from "@/lib/annual-plan/weekly-volume";
import type { Period, Season } from "@/lib/annual-plan/season";
import { number, range } from "./season-format";
import css from "./season-dashboard.module.css";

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
        {group && " Chaque séance compte une fois. Le planifié additionne les répétitions des blocs Piscine du calendrier pour les athlètes affectés. Les plongeons réalisés incluent les saisies manuelles de tous les membres du groupe."}</p>
    </> : <p>Aucune activité enregistrée sur cette période.</p>}
  </section>;
}

const percent = new Intl.NumberFormat("fr-CA",{ style:"percent", maximumFractionDigits:1 });

function scale(maximum:number) {
  const rough = Math.max(1,maximum / 5);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = Math.ceil(rough / unit) * unit;
  const count = Math.max(1,Math.ceil(maximum / step));
  const height = (value:number) => 100 * value / (count * step);
  const ticks = Array.from({length:count + 1},(_,i) => ({
    value:i * step, top:(100 - height(i * step)) + "%"
  }));
  return { height, ticks };
}

function comparison(w:VolumeWeek, future:boolean) {
  const dives = future ? null : w.actual.dives;
  const target = w.current.dives;
  const delta = dives != null && target != null ? dives - target : null;
  const value = (n:number | null) => n == null ? "—" : number.format(n);
  const recorded = (n:number | null) => future ? "À venir" : value(n);
  return [
    ["Plongeons réalisés", recorded(dives)],
    [w.fromCalendar ? "Plongeons planifiés · Piscine" : "Plongeons planifiés", target == null ? "À définir" : value(target)],
    ["Séances réalisées", recorded(w.actual.sessions)],
    ["Écart", (delta != null && delta > 0 ? "+" : "") + value(delta)],
    ...(target != null && target > 0 && dives != null ? [["Atteinte du volume",percent.format(dives / target)]] : [])
  ];
}

export function WeeklyVolume({ trigger, rows, position, today, group, open, track }: {
  trigger:ReturnType<typeof usePlanningTooltip>["trigger"];
  rows:VolumeWeek[]; position:(p:Period)=>React.CSSProperties; today:string; group:boolean;
  open:(week:string)=>void; track:()=>void;
}) {
  const points = rows.map(week => {
    const box = position(week);
    const width = parseFloat(String(box.width));
    const center = parseFloat(String(box.left)) + width / 2;
    const future = week.start > today;
    return {
      week, box, width, center, future, planned:week.current.dives,
      actual:future ? null : week.actual.dives,
      sessions:future ? null : week.actual.sessions
    };
  });
  const dives = scale(Math.max(0,...points.flatMap(p => [p.planned ?? 0,p.actual ?? 0])));
  const sessions = scale(Math.max(0,...points.map(p => p.sessions ?? 0)));
  const empty = points.every(p => p.planned == null && p.actual == null && p.sessions == null);

  function curve(series:"actual" | "planned") {
    const path = points.map((p,i) => {
      const v = p[series];
      if (v == null) return "";
      const command = points[i-1]?.[series] == null ? "M" : "L";
      return command + p.center + " " + (100 - dives.height(v));
    }).join(" ");
    return <div className={css.series} data-series={series} aria-hidden>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={path} fill="none" vectorEffect="non-scaling-stroke" stroke="currentColor"
          strokeWidth={series === "actual" ? 2.6 : 1.7} strokeDasharray={series === "planned" ? "6 4" : undefined}/>
      </svg>
      {points.map(p => {
        const v = p[series];
        return v == null ? null : <i key={p.week.key} style={{left:p.center+"%",top:(100 - dives.height(v))+"%"}}/>;
      })}
    </div>;
  }

  return <>
    <div className={css.legend}>
      <button type="button" onClick={track}>Volume hebdomadaire</button>
      <small>Plongeons / semaine</small>
      <span>Réalisé</span>
      <span>Planifié</span>
      <span>Séances réalisées</span>
      <div className={css.diveScale} aria-hidden>
        {dives.ticks.map(t => <small key={t.value} style={{top:t.top}}>{number.format(t.value)}</small>)}
      </div>
    </div>
    <div className={css.plot} role="group" aria-label="Volume hebdomadaire en plongeons et séances">
      {dives.ticks.map(t => <div className={css.tick} key={t.value} style={{top:t.top}} aria-hidden/>)}
      <div className={css.sessionScale} aria-hidden>
        {sessions.ticks.map(t => <small key={t.value} style={{top:t.top}}>{t.value}</small>)}
      </div>
      <div className={css.bars} aria-hidden>
        {points.map(p => p.sessions == null ? null : <i key={p.week.key}
          style={{left:p.center+"%",width:p.width * 0.7+"%",height:sessions.height(p.sessions)+"%"}}/>)}
      </div>
      {curve("planned")}{curve("actual")}
      {empty && <div className={css.empty}>Sélectionnez une semaine pour définir le volume prévu</div>}
      {points.map(({ week:w, box, planned, future }) => {
        const ongoing = w.start <= today && today <= w.end;
        const partial = !future && (ongoing || w.partial || w.incompleteDives);
        const values = comparison(w,future);
        const name = "Semaine "+w.number;
        return <button type="button" key={w.key} style={box} onClick={() => open(w.key)}
          aria-label={[name,range(w),...values.map(pair => pair.join(" ")),partial && "Données partielles"].filter(Boolean).join(" · ")}
          {...trigger("volume-"+w.number, () => ({
            type:group ? "Total du groupe" : "Volume individuel",
            name, start:w.start, end:w.end, partial,
            extra:<div className={css.volumeDetails}>{values.map(([label,value]) =>
              <div key={label}>{label}<b>{value}</b></div>)}</div>
          }))}>
          {ongoing && <small aria-hidden>S{w.number}</small>}
          {planned != null && <b className={css.plannedValue} aria-hidden
            style={{top:(100 - dives.height(planned))+"%"}}>{number.format(planned)}</b>}
        </button>;
      })}
    </div>
  </>;
}
