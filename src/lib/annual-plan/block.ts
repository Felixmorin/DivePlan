import { APP_TIME_ZONE } from "../timezone";
import type { Scope, Tx } from "./sources";
import type { Goals, Sections } from "./contracts";
import { activeRules, adjusted, adjustment, applicable, scheduledLoad, slotKey, type Event, type Schedule } from "./constraints";
import { inside, overlap, type Meet, type Period } from "./season";

type Block = Sections["structure"]["blocks"][number];
type Fact = {
  id: string; date: string; minutes: number; people: number; done: number; absent: number;
  pool: number; dryland: number; dives: number | null; recorded: number; complete: number;
  responses: number; points: number; test: boolean; coveredDives: number | null; contributors?: string[]; roster?: string[];
};

// One row per session. Reduce assignments, logs and ratings independently before
// joining them. In particular a second pool block must not multiply feedback.
export async function blockFacts(tx: Tx, scope: Scope, athleteId: string | null, ids: string[]) {
  if (!ids.length) return [];
  const { rows } = await tx.query<Fact>(`
    WITH assigned AS (
      SELECT s.id, COALESCE(pe.duration,s.duration) AS minutes, to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $6,'YYYY-MM-DD') AS date,
        a.id AS athlete, bool_or(b.type='POOL') AS pool, bool_or(b.type='DRYLAND') AS dryland,
        bool_or(b.type='DRYLAND' AND concat_ws(' ',s.title,b.title) ~* '\\m(tests?|testing)\\M') AS test,
        count(DISTINCT d.id)::int AS expected, count(DISTINCT d.id) FILTER (WHERE log.id IS NOT NULL)::int AS logged
      FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
      LEFT JOIN "PlanningEvent" pe ON pe.id=s."planningEventId" AND pe."clubId"=w."clubId"
        AND (pe."groupId" IS NULL OR pe."groupId"=w."groupId")
      JOIN "SessionBlock" b ON b."sessionId"=s.id
      JOIN "SessionBlockAssignment" x ON x."sessionBlockId"=b.id
      JOIN "Athlete" a ON a.id=x."athleteId" AND a."groupId"=w."groupId" AND a."clubId"=w."clubId" AND a.active
      JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId" AND u.role='ATHLETE'
      LEFT JOIN "PoolSection" p ON p."poolTrainingId"=b.id
      LEFT JOIN "PoolDive" d ON d."poolSectionId"=p.id
      LEFT JOIN "AthleteDiveLog" log ON log."poolDiveId"=d.id AND log."sessionId"=s.id AND log."athleteId"=a.id
      WHERE s.id=ANY($1::text[]) AND w."clubId"=$2 AND w."groupId"=$3 AND s."coachId"=$4
        AND ($5::text IS NULL OR a.id=$5)
      GROUP BY s.id,s.duration,pe.duration,a.id
    ), logs AS (
      SELECT r."sessionId",r."athleteId",sum(r."repetitionsCompleted") AS dives
      FROM "AthleteDiveRepetition" r JOIN assigned a ON a.id=r."sessionId" AND a.athlete=r."athleteId"
      GROUP BY r."sessionId",r."athleteId"
    ), records AS (
      SELECT a.*, x."athleteId" IS NOT NULL AS absent,
        c.status='COMPLETED' AND x."athleteId" IS NULL AS done,
        array_position(ARRAY['pas bien','difficile','moyen','bien','très bien'],lower(trim(c.rating))) AS score,
        l.dives, a.logged = a.expected AS covered
      FROM assigned a
      LEFT JOIN "AthleteSessionCompletion" c ON c."sessionId"=a.id AND c."athleteId"=a.athlete
      LEFT JOIN "AthleteSessionAbsence" x ON x."sessionId"=a.id AND x."athleteId"=a.athlete
      LEFT JOIN logs l ON l."sessionId"=a.id AND l."athleteId"=a.athlete
    )
    SELECT id,date,max(minutes)::int AS minutes,count(*)::int AS people,count(*) FILTER (WHERE done)::int AS done,
      count(*) FILTER (WHERE absent)::int AS absent,
      count(*) FILTER (WHERE done AND pool)::int AS pool,
      count(*) FILTER (WHERE done AND dryland)::int AS dryland,
      sum(dives) FILTER (WHERE done AND pool)::float8 AS dives,
      sum(dives) FILTER (WHERE done AND pool AND covered)::float8 AS "coveredDives",
      coalesce(array_agg(athlete) FILTER (WHERE done AND pool AND dives IS NOT NULL), '{}') AS "contributors",
      coalesce(array_agg(athlete) FILTER (WHERE pool), '{}') AS roster,
      count(dives) FILTER (WHERE done AND pool)::int AS recorded,
      count(dives) FILTER (WHERE done AND pool AND covered)::int AS complete,
      count(score) FILTER (WHERE done)::int AS responses,
      coalesce(sum(score) FILTER (WHERE done),0)::int AS points, bool_or(test) AS test
    FROM records GROUP BY id,date ORDER BY date,id`,
    [ids, scope.clubId, scope.groupId, scope.coachId, athleteId, APP_TIME_ZONE]);
  return rows;
}

type Slot = Sections["slots"][number];
function planned(slots: Slot[], removed = false) {
  const load = scheduledLoad(slots);
  return slots.length || removed ? load : { sessions: 0, volume: null };
}

export function blockMetrics(block: Block, plan: Schedule, first: Schedule, events: Event[],
  facts: Fact[], meets: Meet[], goals: Goals, individual: boolean, selectedWeek: number, full = false, types = new Map<string,{pool:boolean; dryland:boolean}>()) {
  const range = { start: plan.effectiveFrom > block.start ? plan.effectiveFrom : block.start, end: block.end };
  const weeks = plan.weeks.filter(w => overlap(w, range));
  const base = applicable(plan);
  const initial = applicable(first);
  const changes = adjustment(events);
  const rules = activeRules(events);
  const current = adjusted(base, changes);
  const bySlot = new Map(plan.matches.map((m, i) => [plan.data.slots[i].id, m]));
  const byId = new Map(facts.map(f => [f.id, f]));
  const competitions = meets.filter(m => overlap({ start:m.date,end:m.end ?? m.date },range));
  function summarize(period: Period) {
    const entries = facts.filter(f => inside(f.date, period));
    const rows = entries.filter(f => f.done);
    const slots = current.filter(s => inside(s.date, period));
    const original = initial.filter(s => inside(s.date, period));
    const published = base.filter(s => inside(s.date, period));
    const load = planned(slots, published.length > 0);
    const linked = new Set(slots.map(s => bySlot.get(s.id)?.sessionId));
    const kinds = Array.from(linked,session => session ? types.get(session) : undefined);
    const classified = kinds.length > 0 && kinds.every(k => k?.pool || k?.dryland);
    const absences = entries.reduce((n, f) => n + f.absent, 0);
    // Published group volumes are per athlete. A missing roster prevents
    // comparison with the group's aggregate actual, even with known volumes.
    let target = load.volume;
    if (!individual && target !== null) {
      target = 0;
      for (const slot of slots) {
        const id = bySlot.get(slot.id)?.sessionId;
        const count = id && byId.get(id)?.people;
        if (!count || slot.volume === null) {
          target = null;
          break;
        }
        target += slot.volume * count;
      }
    }
    const sum = (key: "pool" | "dryland" | "points" | "responses" | "done" | "recorded" | "complete") =>
      rows.reduce((n, f) => n + f[key], 0);
    const practices = sum("pool");
    const complete = sum("complete");
    const recorded = sum("recorded");
    const dives = recorded ? rows.reduce((n, f) => n + (f.dives ?? 0), 0) : null;
    // Count a participant once across sessions. Only coverage leaves this service.
    const contributors = new Set(rows.flatMap(f => f.contributors ?? [])).size;
    const assigned = new Set(slots.flatMap(s => {
      const id = bySlot.get(s.id)?.sessionId;
      return id ? byId.get(id)?.roster ?? [] : [];
    })).size;
    const missing = slots.filter(s => {
      const id = bySlot.get(s.id)?.sessionId;
      return !id || !byId.has(id);
    }).length;
    const active = rules.filter(r => overlap(r, period));
    const status = active.some(r => r.status === "Repos") ? "Repos" :
      active.some(r => r.status === "Adaptation légère") ? "Adaptation légère" : null;
    const pending = entries.reduce((n, f) => n + f.people - f.absent - f.done, 0);
    const responses = sum("responses");
    const moved = plan.matches.filter((m, i) => m.date && m.date !== plan.data.slots[i].date &&
      (inside(m.date, period) || inside(plan.data.slots[i].date, period))).length;
    const partial = missing > 0 || pending > 0 || complete < practices || (recorded > 0 && contributors < assigned);
    const coveredDives = rows.reduce((n, f) => n + (f.coveredDives ?? 0), 0);
    return {
      initialHours: original.length ? original.reduce((n,s) => n+s.duration,0)/60 : null,
      hours: published.length ? published.reduce((n,s) => n+s.duration,0)/60 : null,
      adjustedHours: published.length ? slots.reduce((n,s) => n+s.duration,0)/60 : null,
      actualHours: rows.length && rows.every(r => r.minutes != null) ? rows.reduce((n,r) => n+r.minutes,0)/60 : null,
      ratings: entries.filter(f => f.responses).map(f => ({ date:f.date, session:f.id, count:f.responses, mean:f.points/f.responses })),
      plannedPool: classified ? kinds.filter(k => k?.pool).length : null,
      plannedDryland: classified ? kinds.filter(k => k?.dryland).length : null,
      plannedDays: new Set(slots.map(s => s.date)).size,
      initial: planned(original), published: planned(published), adjusted: load, target,
      days: rows.length ? new Set(rows.map(f => f.date)).size : null,
      sessions: rows.length > 0 || (absences > 0 && !pending && !missing) ? rows.length : null,
      pool: rows.length ? rows.filter(f => f.pool).length : null,
      dryland: rows.length ? rows.filter(f => f.dryland).length : null,
      contributors, assigned, meanDives: contributors && dives !== null ? dives / contributors : null,
      practices, recorded, complete, dives, partial, pending, missing, absences, status,
      variance: dives !== null && target !== null && !partial ? dives - target : null,
      average: complete ? coveredDives / complete : null,
      denominator: complete, responses, participants: sum("done"), wellness: responses ? sum("points") / responses : null,
      changes: published.filter(s => changes.get(slotKey(s))).length,
      cancelled: plan.matches.filter((m, i) => m.state === "CANCELLED" && inside(plan.data.slots[i].date, period)).length,
      moved
    };
  }
  // A block can span hundreds of weeks. Only serialize a window of columns.
  const pageSize = full ? Math.max(weeks.length,1) : 26;
  const offset = Math.max(0, Math.floor(weeks.findIndex(w => w.number === selectedWeek) / pageSize) * pageSize);
  const columns = weeks.slice(offset, offset + pageSize).map(w => {
    const start = w.start < range.start ? range.start : w.start;
    const end = w.end > range.end ? range.end : w.end;
    const period = { start, end };
    const tests = base.flatMap(s => {
      const id = bySlot.get(s.id)?.sessionId;
      if (!inside(s.date, period) || !(id && byId.get(id)?.test || /\btests?\b|\btesting\b/i.test(s.content))) return [];
      return [{ date: s.date, title: s.content, sessionId: id && byId.has(id) ? id : undefined, slot: s.id }];
    });
    return {
      number: w.number, weekStart:w.start, start, end, ...summarize(period),
      phases: block.phases.filter(p => overlap(p, period)).map(p => p.name),
      meets: competitions.filter(m => inside(m.date, period)).map(m => m.title),
      focus: plan.data.strength.find(s => s.week === w.start)?.focus ?? null,
      reference: start === w.start && end === w.end ? plan.data.volumes.find(v => v.week === w.start)?.volume ?? null : null,
      tests
    };
  });
  return {
    ...range, id: block.id, columns, total: summarize(range), weeks: weeks.length,
    previous: weeks[offset - pageSize]?.number, next: weeks[offset + pageSize]?.number,
    phases: block.phases.filter(p => overlap(p, range)).length, competitions,
    goals: goals.filter(g => block.goalIds?.includes(g.id) || (g.blockId ? g.blockId === block.id :
      g.week ? weeks.some(w => w.start === g.week) : inside(g.due, range)))
      .map(({ title, baseline, target, unit, due, status, evidence, indicator, evaluationId }) => ({ title, baseline, target, unit, due, status, evidence, indicator, evaluationId }))
  };
}
