import type { VolumeWeek } from "./weekly-volume";
import type { Season } from "./season";

export function compareLoad(w:VolumeWeek, today:string) {
  const initial = w.initial.dives;
  const adjusted = w.current.dives;
  const future = w.start > today;
  const ongoing = !future && today <= w.end;
  const actual = future ? null : w.actual.dives;
  const partial = w.partial || w.incompleteDives;
  const status = future ? "À venir" : ongoing ? "En cours"
    : actual == null ? "Données indisponibles" : partial ? "Données partielles" : "Terminée";
  return {
    initial, adjusted, actual, status,
    change:adjusted != null && initial != null ? adjusted - initial : null,
    delta:!ongoing && actual != null && adjusted != null ? actual - adjusted : null,
    rate:actual != null && adjusted != null && adjusted > 0 ? actual / adjusted : null
  };
}

export function loadSummary(rows:VolumeWeek[],today:string) {
  const finished = rows.filter(w => w.end < today);
  // Never silently compare a subset of recorded weeks to a full target.
  function total(read:(w:VolumeWeek)=>number | null) {
    let count = 0;
    for (const w of finished) {
      const value = read(w);
      if (value == null) return null;
      count += value;
    }
    return finished.length ? count : null;
  }
  const initial = total(w => w.initial.dives);
  const adjusted = total(w => w.current.dives);
  const actual = total(w => w.actual.dives);
  return {
    finished, initial, adjusted, actual,
    sessions:total(w => w.actual.sessions), scheduled:total(w => w.current.sessions),
    change:adjusted != null && initial != null ? adjusted - initial : null,
    rate:adjusted != null && adjusted > 0 && actual != null ? actual / adjusted : null,
    partial:finished.some(w => w.partial || w.incompleteDives)
  };
}

export function periodHistory(rows:VolumeWeek[], today:string):Season["history"] {
  const months = new Map<string,Season["history"]["months"][number]>();
  for (const week of rows) {
    for (const item of week.months) {
      const current = months.get(item.month);
      if (!current) months.set(item.month,{...item});
      else {
        current.sessions += item.sessions;
        current.minutes += item.minutes;
        current.dives += item.dives;
        current.manual += item.manual;
        current.absences += item.absences;
      }
    }
  }
  const end = rows.at(-1)?.end ?? today;
  return { start:rows[0]?.start ?? today, end:end < today ? end : today, months:[...months.values()] };
}
