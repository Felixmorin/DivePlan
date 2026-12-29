import type { blockFacts } from "./block";
import type { Schedule } from "./constraints";
import type { Sections } from "./contracts";
import { inside, type Week } from "./season";

type Slot = Sections["slots"][number];
type Fact = Awaited<ReturnType<typeof blockFacts>>[number];
type Volume = { hours: number | null; dives: number | null; sessions: number | null };

function planned(slots: Slot[], targets: Sections["volumes"], week: Week, rest: boolean): Volume {
  const target = targets.find(item => item.week === week.start);
  const known = slots.length > 0 || rest || target?.sessions === 0;
  return {
    hours: known ? slots.reduce((sum, s) => sum + s.duration, 0) / 60 : null,
    dives: rest ? 0 : target?.volume ?? (known && slots.every(s => s.volume != null)
      ? slots.reduce((sum, s) => sum + (s.volume ?? 0), 0) : null),
    sessions: rest ? 0 : target?.sessions ?? (known ? slots.length : null)
  };
}

export function weeklyVolume(plan: Schedule, original: Sections, adjusted: Slot[], facts: Fact[], today: string) {
  const bySession = new Map(facts.map(f => [f.id,f]));
  const applicable = plan.data.slots.flatMap((slot,i) => {
    const match = plan.matches[i];
    return ["CANCELLED","NOT_APPLICABLE"].includes(match.state) ? [] : [{ slot,match }];
  });
  return plan.weeks.map(week => {
    const period = { ...week, start:week.start < plan.effectiveFrom ? plan.effectiveFrom : week.start };
    const base = applicable.filter(s => inside(s.slot.date,period));
    const included = new Set(base.map(item => item.slot.id));
    const slots = adjusted.filter(s => included.has(s.id));
    const baseline = original.slots.filter(s => inside(s.date,period));
    const initial = planned(baseline, original.volumes, week, false);
    const current = planned(slots, plan.data.volumes, week, !!base.length && !slots.length);
    const seen = new Set<string>();
    const done: Fact[] = [];
    let partial = false;
    let absent = false;
    for (const {slot,match} of applicable) {
      const day = match.date ?? slot.date;
      if (!inside(day,period) || period.start > today) continue;
      const fact = match.sessionId && bySession.get(match.sessionId);
      if (!fact || day > today) {
        partial = true;
        continue;
      }
      if (seen.has(fact.id)) continue;
      seen.add(fact.id);
      if (fact.done + fact.absent < fact.people) partial = true;
      if (fact.absent) absent = true;
      if (fact.done) done.push(fact);
    }
    // Count each completed session once, even with multiple group assignments.
    const measured = done.length > 0 || absent;
    const pool = done.filter(f => f.pool > 0);
    // The plan expresses dives per athlete. Sum the mean recorded per session.
    const actual = {
      sessions: measured ? done.length : null,
      hours: measured ? done.reduce((sum,f) => sum + f.minutes,0) / 60 : null,
      dives: pool.some(f => f.recorded > 0) ? pool.reduce((sum,f) => sum + (f.dives ?? 0) / Math.max(1,f.recorded),0) : null
    };
    return { ...period, key:week.start, initial, current, actual, partial,
      incompleteDives: pool.some(f => f.complete < f.pool) };
  });
}

export type VolumeWeek = ReturnType<typeof weeklyVolume>[number];
