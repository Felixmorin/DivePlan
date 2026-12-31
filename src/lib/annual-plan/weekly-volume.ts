import { countPoolContexts } from "../pool-list";
import { APP_TIME_ZONE } from "../timezone";
import type { Scope, Tx } from "./sources";
import type { blockFacts } from "./block";
import { activeRules, adjustment, slotKey, type Event, type Schedule } from "./constraints";
import type { Sections } from "./contracts";
import { inside, overlap, type Period, type Week } from "./season";

type Activity = {
  date: string;
  id: string | null;
  minutes: number;
  dives: number | null;
  partial: boolean;
  absences: number;
  title?: string;
};

// Use the pool summary's participants and repetitions, regardless of completion.
// Aggregate assignments first so a shared block is read once per section.
export async function calendarPoolVolumes(tx: Tx, scope: Scope, athleteId: string | null, period: Period) {
  const { rows } = await tx.query<{
    id:string; day:string; title:string; context:string; repetitions:number; participants:string[] | null;
  }>(`
    WITH blocks AS (
      SELECT s.id AS session,s.title,b.id,to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $7,'YYYY-MM-DD') AS day,
        array_agg(DISTINCT a.id) FILTER (WHERE x."athleteId" IS NULL AND c.status::text IS DISTINCT FROM 'SKIPPED') AS participants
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
      GROUP BY s.id,s.title,b.id,s.date
    )
    SELECT b.session AS id,b.title,b.day,b.participants,coalesce(p.label,p.height::text) AS context,
      sum(d.repetitions)::int AS repetitions
    FROM blocks b JOIN "PoolSection" p ON p."poolTrainingId"=b.id
    JOIN "PoolDive" d ON d."poolSectionId"=p.id
    GROUP BY b.session,b.title,b.day,b.id,b.participants,p.id,p.label,p.height`,
    [scope.clubId,scope.groupId,scope.coachId,athleteId,period.start,period.end,APP_TIME_ZONE]);
  const sessions = new Map<string,{ date:string; dives:number; title?:string; byAthlete?:Map<string,number> }>();
  for (const row of rows) {
    const dives = row.repetitions * Math.max(1,countPoolContexts(row.context));
    const session = sessions.get(row.id) ?? { date:row.day, title:row.title, dives:0, byAthlete:new Map<string,number>() };
    for (const id of row.participants ?? []) {
      session.dives += dives;
      session.byAthlete!.set(id,(session.byAthlete!.get(id) ?? 0)+dives);
    }
    sessions.set(row.id,session);
  }
  return sessions;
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
      SELECT s.id,s.title,COALESCE(pe.duration,s.duration) AS duration,to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $7,'YYYY-MM-DD') AS day
      FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
      LEFT JOIN "PlanningEvent" pe ON pe.id=s."planningEventId" AND pe."clubId"=w."clubId"
        AND (pe."groupId" IS NULL OR pe."groupId"=w."groupId")
      WHERE ($4::text IS NULL OR pe."athleteId" IS NULL OR pe."athleteId"=$4)
        AND w."clubId"=$1 AND w."groupId"=$2 AND s."coachId"=$3 AND s.status::text NOT IN ('CANCELLED','NOT_DONE')
        AND s.date >= ($5::date::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
        AND s.date < (($6::date + 1)::timestamp AT TIME ZONE $7 AT TIME ZONE 'UTC')
    ), assignments AS (
      SELECT DISTINCT b."sessionId",a."athleteId"
      FROM sessions s JOIN "SessionBlock" b ON b."sessionId"=s.id
      JOIN "SessionBlockAssignment" a ON a."sessionBlockId"=b.id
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
    ), scoped AS (
      SELECT x.* FROM activity x
      WHERE NOT EXISTS (SELECT 1 FROM assignments a WHERE a."sessionId"=x."sessionId")
         OR EXISTS (SELECT 1 FROM assignments a WHERE a."sessionId"=x."sessionId" AND a."athleteId"=x."athleteId")
    ), records AS (
      SELECT "sessionId","athleteId",sum(dives) AS dives,bool_or(done) AS done
      FROM scoped GROUP BY "sessionId","athleteId" HAVING NOT bool_or(absent)
    )
    SELECT s.day AS date,s.id,s.duration AS minutes,sum(r.dives)::float8 AS dives,
      bool_or(NOT r.done) AS partial,0 AS absences,s.title
    FROM records r JOIN sessions s ON s.id=r."sessionId"
    WHERE r.done OR r.dives>0 GROUP BY s.id,s.day,s.duration,s.title
    UNION ALL
    SELECT s.day,NULL,0,NULL,false,count(*)::int,NULL
    FROM scoped x JOIN sessions s ON s.id=x."sessionId"
    WHERE x.absent GROUP BY s.day
    UNION ALL
    SELECT to_char(m.timestamp AT TIME ZONE 'UTC' AT TIME ZONE $7,'YYYY-MM-DD'),NULL,0,
      sum(m."repetitionsCompleted")::float8,false,0,NULL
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
    if (slot.volume === 0) continue;
    const count = participants.get(slot.id);
    if (!count || slot.volume == null) return null;
    total += slot.volume * count;
  }
  return total;
}

type Context = {
  collectiveRules?: Map<string,Map<string,number>>;
  initialMatches?: Schedule["matches"];
  events?: Event[];
};

export function weeklyVolume(
  plan: Schedule, original: Sections, adjusted: Slot[], facts: Fact[], today: string,
  history: Activity[] = [], groupSize?: number, calendar: Awaited<ReturnType<typeof calendarPoolVolumes>> = new Map(),
  { initialMatches, events = [], collectiveRules }: Context = {}
) {
  const bySession = new Map(facts.map(f => [f.id,f]));
  const applicable = plan.data.slots.flatMap((slot,i) => {
    const match = plan.matches[i];
    return ["CANCELLED","NOT_APPLICABLE"].includes(match.state) ? [] : [{ slot,match }];
  });
  const rules = activeRules(events);
  const reductions = adjustment(events);
  const reduced = new Map(adjusted.map(s => [s.id,s]));
  function collective(volume:Volume, slots:Slot[], target:number | null | undefined, sessions:Map<string,string | undefined>) {
    if (groupSize == null || !volume.dives) return;
    const counts = new Map(slots.map(slot => {
      const session = sessions.get(slot.id);
      const fact = session ? bySession.get(session) : undefined;
      return [slot.id,session ? fact?.roster?.length ?? fact?.people : groupSize];
    }));
    if (target == null) volume.dives = groupDives(slots,counts);
    else if (!slots.length || slots.every(s => !counts.get(s.id))) volume.dives = groupSize ? target * groupSize : null;
    else {
      // An individual weekly target cannot be distributed across different
      // rosters without a per-session breakdown.
      const sizes = new Set(counts.values());
      const size = counts.get(slots[0].id);
      volume.dives = sizes.size === 1 && size ? target * size : null;
    }
  }
  const currentIds = new Map(plan.data.slots.map((s,i) => [s.id,plan.matches[i].sessionId]));
  const originalIds = new Map(original.slots.map((s,i) => [s.id,initialMatches ? initialMatches[i]?.sessionId : currentIds.get(s.id)]));
  const priorById = new Map(original.slots.map(s => [s.id,s]));
  const calendarSessions = Array.from(calendar);
  const latest = new Map(events.map(e => [e.decision.id,e.decision]));
  return plan.weeks.map(week => {
    const period = { ...week, start:week.start < plan.effectiveFrom ? plan.effectiveFrom : week.start };
    const base = applicable.filter(({slot,match}) => inside(match.date ?? slot.date,period));
    const included = new Set(base.map(item => item.slot.id));
    const slots = adjusted.filter(s => included.has(s.id));
    const baseline = original.slots.filter((s,i) => initialMatches?.[i]?.state !== "NOT_APPLICABLE" && inside(s.date,period));
    const initial = planned(baseline, original.volumes, week, false);
    collective(initial,baseline,original.volumes.find(v => v.week === week.start)?.volume,originalIds);
    const cancelled = plan.matches.some((match,i) => match.state === "CANCELLED" && inside(plan.data.slots[i].date,period));
    const changes = base.filter(({slot}) => reduced.get(slot.id)?.volume !== slot.volume || !reduced.has(slot.id)
      || reductions.get(slotKey(slot)));
    const targets = changes.length || cancelled ? [] : plan.data.volumes;
    const current = planned(slots, targets, week, (!!base.length || cancelled) && !slots.length);
    const daily = calendarSessions.filter(([,entry]) => inside(entry.date,period));
    const fromCalendar = daily.length > 0;
    if (fromCalendar) {
      // Apply a coach-approved adaptation only to its linked session.
      const overrides = new Map(changes.map(item => [item.match.sessionId,item.slot]));
      current.dives = daily.reduce((total,[id,entry]) => {
        const slot = overrides.get(id);
        if (!slot) return total + entry.dives;
        if (!reduced.has(slot.id)) return total;
        const reduction = reductions.get(slotKey(slot)) ?? 0;
        const adapted = Math.round(entry.dives * (100-reduction)/100);
        return total + (reduction ? adapted : reduced.get(slot.id)?.volume ?? entry.dives);
      },0);
      const ids = new Set(daily.map(([id]) => id));
      const removed = new Set(changes.filter(c => !reduced.has(c.slot.id)).map(c => c.match.sessionId));
      current.sessions = daily.filter(([id]) => !removed.has(id)).length
        + slots.filter(slot => !ids.has(currentIds.get(slot.id) ?? "")).length;
    } else {
      collective(current,slots,targets.find(v => v.week === week.start)?.volume,currentIds);
    }
    // Preserve the group schedule and actuals. Subtract each participant's
    // effective reduction once, and only for the exact approved session.
    const groupChanges = base.filter(({slot})=>collectiveRules?.has(slotKey(slot)));
    for (const {slot,match} of groupChanges) {
      const percentages=collectiveRules!.get(slotKey(slot))!;
      const fact=match.sessionId ? bySession.get(match.sessionId) : undefined;
      const source=match.sessionId ? calendar.get(match.sessionId) : undefined;
      if (fromCalendar && !source) continue;
      for (const [id,percent] of percentages) {
        if (source && !source.byAthlete?.has(id)) continue;
        if (!source && match.sessionId && !fact?.roster?.includes(id)) continue;
        const dives=source ? source.byAthlete!.get(id)! : slot.volume;
        if (current.dives==null || dives===0) continue;
        if (dives==null || (!source && targets.some(t=>t.week===week.start && t.volume!=null))) {
          current.dives=null;
          continue;
        }
        const decrease=dives-Math.round(dives*(100-percent)/100);
        current.dives=Math.max(0,current.dives-decrease);
      }
    }
    const seen = new Set<string>();
    const done: Fact[] = [];
    let partial = false;
    let absent = false;
    for (const {slot,match} of base) {
      const day = match.date ?? slot.date;
      if (period.start > today || (!reduced.has(slot.id) && !match.sessionId)) continue;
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
    const reasons = new Set<string>();
    if (groupChanges.length) reasons.add("Adaptations individuelles");
    const previousTarget = original.volumes.find(v => v.week === week.start);
    const newTarget = plan.data.volumes.find(v => v.week === week.start);
    if (previousTarget?.volume !== newTarget?.volume || previousTarget?.sessions !== newTarget?.sessions) {
      reasons.add("Cible modifiée");
    }
    const restrictions = rules.filter(rule => overlap(rule,period)).map(rule => {
      const approved = latest.get(rule.id)?.approved;
      const applied = rule.reduction > 0 && base.some(({slot}) => approved?.includes(slotKey(slot)));
      if (applied) reasons.add(rule.type);
      return { type:rule.type, status:rule.status, applied };
    });
    const adjustments = events.flatMap(event => {
      const impact = event.impact.weeks.find(w => w.start === week.start);
      if (!impact) return [];
      return [{ date:new Date(event.createdAt).toISOString().slice(0,10), label:event.decision.rule?.type ?? "Contrainte retirée",
        before:impact.before.volume, after:impact.after.volume }];
    });
    const sessionsList = plan.data.slots.flatMap((slot,i) => {
      const match = plan.matches[i];
      const date = match.date ?? slot.date;
      if (!inside(date,period) || match.state === "NOT_APPLICABLE") return [];
      if (match.state === "CANCELLED") reasons.add("Séance annulée");
      if (date !== slot.date) reasons.add("Séance déplacée");
      const prior = priorById.get(slot.id);
      if (!prior) reasons.add("Séance ajoutée");
      if (prior && (prior.volume !== slot.volume || prior.duration !== slot.duration || prior.date !== slot.date)) {
        reasons.add("Séance modifiée");
      }
      const removed = !reduced.has(slot.id) && match.state !== "CANCELLED";
      return [{ date, time:slot.time, title:slot.content, state:match.state, id:match.sessionId,
        planned:slot.volume, adjusted:removed ? 0 : reduced.get(slot.id)?.volume,
        dives:activities.find(a => a.id === match.sessionId)?.dives ?? null }];
    });
    const listed = new Set(sessionsList.map(s => s.id));
    for (const row of activities) {
      if (!listed.has(row.id ?? undefined)) sessionsList.push({
        planned:null,adjusted:undefined,date:row.date,time:"",title:row.title || "Séance enregistrée",state:row.partial ? "UNKNOWN" : "COMPLETED",
        id:row.id ?? undefined,dives:row.dives
      });
    }
    for (const [id,entry] of daily) {
      if (!listed.has(id) && !historicalIds.has(id)) sessionsList.push({
        planned:null,adjusted:entry.dives,date:entry.date,time:"",title:entry.title || "Séance piscine",state:"SCHEDULED",id,dives:null
      });
    }
    sessionsList.sort((a,b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    if (absent || recorded.some(row => row.absences)) reasons.add("Absence");
    if (baseline.some(slot => !currentIds.has(slot.id))) reasons.add("Créneau retiré");
    const months = summarizeHistory({ ...period, rows:recorded }).months;
    return { ...period, reasons:[...reasons], restrictions, adjustments, sessionsList, months, key:week.start, initial, current, actual, fromCalendar,
      partial:partial || activities.some(row => row.partial),
      incompleteDives: pool.some(f => f.complete < f.pool) || unlinkedDives || activities.some(a => a.dives == null && a.id && !seen.has(a.id)) };
  });
}

export type VolumeWeek = ReturnType<typeof weeklyVolume>[number];
