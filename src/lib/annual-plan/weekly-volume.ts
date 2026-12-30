import { countPoolContexts } from "../pool-list";
import { APP_TIME_ZONE } from "../timezone";
import type { Scope, Tx } from "./sources";
import type { blockFacts } from "./block";
import type { Schedule } from "./constraints";
import type { Sections } from "./contracts";
import { inside, type Period, type Week } from "./season";

type Activity = {
  date: string;
  id: string | null;
  minutes: number;
  dives: number | null;
  partial: boolean;
  absences: number;
};

// Use the pool summary's participants and repetitions, regardless of completion.
// Aggregate assignments first so a shared block is read once per section.
export async function calendarPoolVolumes(tx: Tx, scope: Scope, athleteId: string | null, period: Period) {
  const { rows } = await tx.query<{
    day:string; context:string; repetitions:number; participants:number;
  }>(`
    WITH blocks AS (
      SELECT b.id,to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $7,'YYYY-MM-DD') AS day,
        count(DISTINCT a.id) FILTER (WHERE x."athleteId" IS NULL AND c.status::text IS DISTINCT FROM 'SKIPPED')::int AS participants
      FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
      LEFT JOIN "PlanningEvent" e ON e.id=s."planningEventId"
      JOIN "SessionBlock" b ON b."sessionId"=s.id AND b.type='POOL'
      JOIN "SessionBlockAssignment" ba ON ba."sessionBlockId"=b.id
      JOIN "Athlete" a ON a.id=ba."athleteId" AND a."clubId"=w."clubId" AND a."groupId"=w."groupId" AND a.active
      JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId" AND u.role='ATHLETE'
      LEFT JOIN "AthleteSessionAbsence" x ON x."sessionId"=s.id AND x."athleteId"=a.id
      LEFT JOIN "AthleteSessionCompletion" c ON c."sessionId"=s.id AND c."athleteId"=a.id
      WHERE w."clubId"=$1 AND w."groupId"=$2 AND s."coachId"=$3
        AND ($4::text IS NULL OR a.id=$4) AND s."calendarHiddenAt" IS NULL
        AND s.status::text NOT IN ('CANCELLED','NOT_DONE')
        AND (s."planningEventId" IS NULL OR (e."clubId"=$1 AND (e."groupId"=$2 OR e."groupId" IS NULL)
          AND (e."athleteId" IS NULL OR e."athleteId"=a.id) AND e."cancelledAt" IS NULL))
        AND s.date >= ($5::date::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
        AND s.date < (($6::date + 1)::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
      GROUP BY b.id,s.date
    )
    SELECT b.day,b.participants,coalesce(p.label,p.height::text) AS context,
      sum(d.repetitions)::int AS repetitions
    FROM blocks b JOIN "PoolSection" p ON p."poolTrainingId"=b.id
    JOIN "PoolDive" d ON d."poolSectionId"=p.id
    GROUP BY b.day,b.id,b.participants,p.id,p.label,p.height`,
    [scope.clubId,scope.groupId,scope.coachId,athleteId,period.start,period.end,APP_TIME_ZONE]);
  const byDate = new Map<string,number>();
  for (const row of rows) {
    const dives = row.repetitions * Math.max(1,countPoolContexts(row.context)) * row.participants;
    byDate.set(row.day,(byDate.get(row.day) ?? 0) + dives);
  }
  return byDate;
}

export async function trainingHistory(tx: Tx, scope: Scope, athleteId: string | null, season: Period, today: string) {
  const end = season.end < today ? season.end : today;
  const september = Number(end.slice(0,4)) - Number(end.slice(5,7) < "09");
  const start = season.start < september + "-09-01" ? season.start : september + "-09-01";
  // One record per athlete and session, including simulations without a pool assignment.
  // Manual entries have no session or duration and use their local recording date.
  const { rows } = await tx.query<Activity>(`
    WITH roster AS (
      SELECT a.id FROM "Athlete" a JOIN "User" u ON u.id=a."userId"
      JOIN "TrainingGroup" g ON g.id=a."groupId" AND g."clubId"=$1 AND g."coachId"=$3
      WHERE a."clubId"=$1 AND a."groupId"=$2 AND a.active AND u."clubId"=$1 AND u.role='ATHLETE'
        AND ($4::text IS NULL OR a.id=$4)
    ), sessions AS (
      SELECT s.id,COALESCE(pe.duration,s.duration) AS duration,to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $7,'YYYY-MM-DD') AS day
      FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
      LEFT JOIN "PlanningEvent" pe ON pe.id=s."planningEventId" AND pe."clubId"=w."clubId"
        AND (pe."groupId" IS NULL OR pe."groupId"=w."groupId")
      WHERE w."clubId"=$1 AND w."groupId"=$2 AND s."coachId"=$3 AND s.status::text NOT IN ('CANCELLED','NOT_DONE')
        AND s.date >= ($5::date::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
        AND s.date < (($6::date + 1)::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
    ), activity AS (
      SELECT r."sessionId",r."athleteId",sum(r."repetitionsCompleted") AS dives, false AS done, false AS absent
      FROM "AthleteDiveRepetition" r JOIN roster a ON a.id=r."athleteId" JOIN sessions s ON s.id=r."sessionId"
      GROUP BY r."sessionId",r."athleteId"
      UNION ALL
      SELECT c."sessionId",c."athleteId",NULL,true,false
      FROM "AthleteSessionCompletion" c JOIN roster a ON a.id=c."athleteId" JOIN sessions s ON s.id=c."sessionId"
      WHERE c.status='COMPLETED'
      UNION ALL
      SELECT x."sessionId",x."athleteId",NULL,false,true
      FROM "AthleteSessionAbsence" x JOIN roster a ON a.id=x."athleteId" JOIN sessions s ON s.id=x."sessionId"
    ), records AS (
      SELECT "sessionId","athleteId",sum(dives) AS dives,bool_or(done) AS done
      FROM activity GROUP BY "sessionId","athleteId" HAVING NOT bool_or(absent)
    )
    SELECT s.day AS date,s.id,s.duration AS minutes,sum(r.dives)::float8 AS dives,
      bool_or(NOT r.done) AS partial,0 AS absences
    FROM records r JOIN sessions s ON s.id=r."sessionId"
    WHERE r.done OR r.dives>0 GROUP BY s.id,s.day,s.duration
    UNION ALL
    SELECT s.day,NULL,0,NULL,false,count(*)::int
    FROM activity x JOIN sessions s ON s.id=x."sessionId"
    WHERE x.absent GROUP BY s.day
    UNION ALL
    SELECT to_char(m.timestamp AT TIME ZONE 'UTC' AT TIME ZONE $7,'YYYY-MM-DD'),NULL,0,
      sum(m."repetitionsCompleted")::float8,false,0
    FROM "AthleteDiveRepetition" m JOIN roster a ON a.id=m."athleteId"
    WHERE m."sessionId" IS NULL AND m."repetitionsCompleted">0
      AND m.timestamp >= ($5::date::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
      AND m.timestamp < (($6::date + 1)::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
    GROUP BY 1 ORDER BY 1,2`,
    [scope.clubId,scope.groupId,scope.coachId,athleteId,start,end,APP_TIME_ZONE]);
  return { start,end,rows };
}

export function summarizeHistory({ start,end,rows }: Awaited<ReturnType<typeof trainingHistory>>) {
  const months = new Map<string, { sessions:number; minutes:number; dives:number; manual:number; absences:number }>();
  for (const row of rows) {
    const month = row.date.slice(0,7);
    const totals = months.get(month) ?? { sessions:0, minutes:0, dives:0, manual:0, absences:0 };
    if (row.id) totals.sessions++;
    else totals.manual += row.dives ?? 0;
    totals.absences += row.absences;
    totals.minutes += row.minutes;
    totals.dives += row.dives ?? 0;
    months.set(month,totals);
  }
  return { start,end,months:Array.from(months,([month,totals]) => ({ month,...totals })) };
}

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

function groupDives(slots: Slot[], participants: Map<string,number | undefined>) {
  let total = 0;
  for (const slot of slots) {
    const count = participants.get(slot.id);
    if (!count || slot.volume == null) return null;
    total += slot.volume * count;
  }
  return total;
}

export function weeklyVolume(
  plan: Schedule, original: Sections, adjusted: Slot[], facts: Fact[], today: string,
  history: Activity[] = [], groupSize?: number, calendar: ReadonlyMap<string,number> = new Map()
) {
  const bySession = new Map(facts.map(f => [f.id,f]));
  const applicable = plan.data.slots.flatMap((slot,i) => {
    const match = plan.matches[i];
    return ["CANCELLED","NOT_APPLICABLE"].includes(match.state) ? [] : [{ slot,match }];
  });
  const participants = groupSize == null ? undefined : new Map(plan.data.slots.map((slot,i) => {
    const id = plan.matches[i].sessionId;
    return [slot.id,id ? bySession.get(id)?.people : groupSize];
  }));
  const calendarDays = Array.from(calendar);
  return plan.weeks.map(week => {
    const period = { ...week, start:week.start < plan.effectiveFrom ? plan.effectiveFrom : week.start };
    const base = applicable.filter(s => inside(s.slot.date,period));
    const included = new Set(base.map(item => item.slot.id));
    const slots = adjusted.filter(s => included.has(s.id));
    const baseline = original.slots.filter(s => inside(s.date,period));
    const initial = planned(baseline, original.volumes, week, false);
    const current = planned(slots, plan.data.volumes, week, !!base.length && !slots.length);
    // A programmed session is counted by its calendar day, including when
    // already linked to an annual slot. Manual targets only fill empty weeks.
    const daily = calendarDays.filter(([date]) => inside(date,period));
    const fromCalendar = daily.length > 0;
    if (fromCalendar) {
      current.dives = daily.reduce((total,[,count]) => total + count,0);
    } else if (participants && current.dives != null && current.dives > 0) {
      const target = plan.data.volumes.find(item => item.week === week.start)?.volume;
      current.dives = target == null ? groupDives(slots,participants) : groupSize ? target * groupSize : null;
    }
    const seen = new Set<string>();
    const done: Fact[] = [];
    let partial = false;
    let absent = false;
    for (const {slot,match} of applicable) {
      const day = match.date ?? slot.date;
      if (!inside(day,period) || period.start > today) continue;
      const fact = match.sessionId && bySession.get(match.sessionId);
      if (!fact || fact.date > today || day > today) {
        partial = true;
        continue;
      }
      if (seen.has(fact.id)) continue;
      seen.add(fact.id);
      if (fact.done + fact.absent < fact.people) partial = true;
      if (fact.absent) absent = true;
      if (fact.done) done.push(fact);
    }
    // Session history also covers training before a slot was linked. Use each
    // session once, even when the plan already contains its completion.
    const recorded = history.filter(row => row.date <= today && inside(row.date,period));
    const activities = recorded.filter(row => row.id !== null);
    const unlinkedDives = activities.some(row => row.dives != null && row.id !== null && !seen.has(row.id));
    const historicalIds = new Set(activities.map(row => row.id));
    const linkedOnly = done.filter(f => !historicalIds.has(f.id));
    const sessions = activities.length + linkedOnly.length;
    const measured = sessions > 0 || absent || recorded.some(row => row.absences > 0);
    const pool = done.filter(f => f.pool > 0);
    const volumes = recorded.flatMap(row => row.dives == null ? [] : [row.dives]);
    for (const f of linkedOnly) {
      if (f.pool && f.recorded && f.dives != null) volumes.push(f.dives);
    }
    const minutes = activities.reduce((sum,row) => sum + row.minutes,0)
      + linkedOnly.reduce((sum,f) => sum + f.minutes,0);
    const actual = {
      sessions: measured ? sessions : null,
      hours: measured ? minutes / 60 : null,
      dives: volumes.length ? volumes.reduce((sum,n) => sum + n,0) : null
    };
    return { ...period, key:week.start, initial, current, actual, fromCalendar,
      partial:partial || activities.some(row => row.partial),
      incompleteDives: pool.some(f => f.complete < f.pool) || unlinkedDives };
  });
}

export type VolumeWeek = ReturnType<typeof weeklyVolume>[number];
