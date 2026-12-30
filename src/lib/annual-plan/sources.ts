import type { PoolClient } from "pg";
import { APP_TIME_ZONE } from "../timezone";
import type { Goals, Sections } from "./contracts";

export type Scope = { clubId: string; coachId: string; userId: string; groupId: string };
export type Tx = Pick<PoolClient, "query">;
// Earlier installations have evaluator but no coachId on the evaluation.
// Only athlete self-ratings may be read without a verified coach author.
// Keep the separate session and roster checks at both call sites.
export const visibleRating = (coachParam: "$2" | "$4") =>
  `coalesce((to_jsonb(v)->>'coachId')=${coachParam}, v.evaluator='ATHLETE')`;

type SourcePlan = { athleteId: string | null; sections: Partial<Sections>; goals: Goals };
type Event = { title: string; location: string | null; end: string; id: string; athleteId: string | null; type: string; date: string; cancelled: boolean; linked: boolean };
type Session = {
  id: string; date: string; planningEventId: string | null; status: string;
  absent: boolean; completion: string | null;
};

// One batch per kind of external reference, even for a group publication.
// Historical IDs are evidence of the plan, not authorization to load live data.
export async function sources(tx: Tx, scope: Scope, plans: SourcePlan[], readAthlete?: string | null) {
  if (plans.some(p => !p.athleteId && p.sections.dives)) throw new Error("Plongeons individuels uniquement.");
  const slots = plans.flatMap(p => p.sections.slots ?? []);
  const events = new Set(plans.flatMap(p => p.sections.competitions ?? []));
  const sessions = new Set<string>();
  for (const slot of slots) {
    if (slot.sessionId) sessions.add(slot.sessionId);
    if (slot.planningEventId) events.add(slot.planningEventId);
  }
  const evaluations = new Set(plans.flatMap(p => p.goals.flatMap(g => g.evaluationId ? [g.evaluationId] : [])));
  const { clubId, groupId, coachId } = scope;
  const sessionRows = sessions.size || events.size ? (await tx.query<Session>(`
    SELECT s.id,s."planningEventId",s.status,
      to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $5,'YYYY-MM-DD') AS date,
      EXISTS (SELECT 1 FROM "AthleteSessionAbsence" x WHERE x."sessionId"=s.id AND x."athleteId"=$6) AS absent,
      (SELECT c.status FROM "AthleteSessionCompletion" c WHERE c."sessionId"=s.id AND c."athleteId"=$6) AS completion
    FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
    WHERE (s.id=ANY($1::text[]) OR s."planningEventId"=ANY($2::text[]))
      AND w."clubId"=$3 AND w."groupId"=$4 AND s."coachId"=$7
    FOR SHARE OF s,w`, [[...sessions], [...events], clubId, groupId, APP_TIME_ZONE, readAthlete ?? null, coachId])).rows : [];
  // Lock and validate the same event whichever end of the link was supplied.
  // A linked session outside this scope is not a free-standing schedule.
  for (const s of sessionRows) if (s.planningEventId) events.add(s.planningEventId);
  const eventRows = events.size ? (await tx.query<Event>(`
    SELECT e.id, e.title, e.location, e."athleteId", e.type, e."cancelledAt" IS NOT NULL AS cancelled,
      EXISTS (SELECT 1 FROM "TrainingSession" s WHERE s."planningEventId"=e.id) AS linked,
      to_char(e."startsAt" AT TIME ZONE 'UTC' AT TIME ZONE $4, 'YYYY-MM-DD') AS date,
      to_char(coalesce(e."endsAt",e."startsAt" + coalesce(e.duration,0)*interval '1 minute')
        AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS "end"
    FROM "PlanningEvent" e
    WHERE e.id=ANY($1::text[]) AND e."clubId"=$2 AND (e."groupId"=$3 OR e."groupId" IS NULL)
    FOR SHARE OF e`, [[...events], clubId, groupId, APP_TIME_ZONE])).rows : [];
  const subjects = plans.flatMap(p => p.athleteId ? [p.athleteId] : []);
  const assignments = subjects.length && sessionRows.length ? (await tx.query<{ sessionId: string; athleteId: string }>(`
    SELECT b."sessionId", a."athleteId" FROM "SessionBlock" b
    JOIN "SessionBlockAssignment" a ON a."sessionBlockId"=b.id
    WHERE b."sessionId"=ANY($1::text[]) AND a."athleteId"=ANY($2::text[]) FOR SHARE OF b,a`,
    [sessionRows.map(s => s.id), subjects])).rows : [];
  const assigned = new Map<string, Set<string>>();
  for (const { sessionId, athleteId } of assignments) {
    if (!assigned.has(sessionId)) assigned.set(sessionId, new Set());
    assigned.get(sessionId)!.add(athleteId);
  }
  const evaluationRows = evaluations.size ? (await tx.query<{ id: string; athleteId: string }>(`
    SELECT v.id,v."athleteId" FROM "AthleteCompetitionDiveEvaluation" v
    JOIN "Athlete" a ON a.id=v."athleteId"
    WHERE v.id=ANY($1::text[]) AND a."clubId"=$2 AND a."groupId"=$3
      AND ${visibleRating("$4")}
      AND (v."sessionId" IS NULL OR EXISTS (
        SELECT 1 FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
        WHERE s.id=v."sessionId" AND w."clubId"=$2 AND w."groupId"=$3 AND s."coachId"=$4))
    FOR SHARE OF v`, [[...evaluations], clubId, groupId, coachId])).rows : [];
  const byEvent = new Map(eventRows.map(e => [e.id, e]));
  const bySession = new Map(sessionRows.map(s => [s.id, s]));
  const scheduled = new Map(sessionRows.filter(s => s.planningEventId).map(s => [s.planningEventId, s]));
  const byEvaluation = new Map(evaluationRows.map(e => [e.id, e.athleteId]));

  function check(data: Sections, plan: SourcePlan & { effectiveFrom: string }, mode: "read" | "write" | "detach") {
    const strict = mode !== "read";
    const { goals, athleteId, effectiveFrom } = plan;
    const invalid = () => { if (strict) throw new Error("Référence inaccessible ou incohérente."); };
    for (const g of goals) {
      if (g.evaluationId && byEvaluation.get(g.evaluationId) !== athleteId) {
        invalid();
        delete g.evaluationId;
      }
    }
    data.competitions = data.competitions.filter(id => {
      const e = byEvent.get(id);
      if (e && !plan.sections.competitions && e.date < effectiveFrom) return false;
      if (!e || e.type !== "COMPETITION" || (e.athleteId && e.athleteId !== athleteId)
        || (strict && (e.cancelled || e.date < data.structure.start || e.date > data.structure.end))) {
        invalid();
        return false;
      }
      return mode === "write" || e.date >= effectiveFrom;
    });
    // A personal calendar override can legitimately exclude a group target.
    // Never expose a stale reference or accept a foreign goal association.
    for (const g of [...goals, ...data.commonGoals]) {
      if (!g.competitionId || data.competitions.includes(g.competitionId)) continue;
      if (strict && (goals.includes(g) || !athleteId || plan.sections.commonGoals)) invalid();
      if (!strict || mode === "detach") delete g.competitionId;
    }
    const seen = new Set<string>();
    const matches = data.slots.map(slot => {
      const s = slot.sessionId ? bySession.get(slot.sessionId) : scheduled.get(slot.planningEventId ?? "");
      const eventId = slot.planningEventId ?? s?.planningEventId;
      const event = eventId ? byEvent.get(eventId) : undefined;
      const badEvent = eventId && (!event || event.type !== "TRAINING_SCHEDULE" || (event.linked && !s)
        || (event.athleteId && event.athleteId !== athleteId)
        || (strict ? event.cancelled || event.date !== slot.date : event.date < effectiveFrom));
      if (badEvent || (slot.sessionId && !s) || (s && (seen.has(s.id)
        || (strict ? s.status === "CANCELLED" || s.date !== slot.date : s.date < effectiveFrom)))) {
        invalid();
        delete slot.sessionId;
        delete slot.planningEventId;
        return { slotId: slot.id, state: "UNAVAILABLE" };
      }
      if (!s) return { slotId: slot.id, state: event?.cancelled ? "CANCELLED" : event ? "SCHEDULED" : "UNLINKED" };
      seen.add(s.id);
      if (athleteId && !assigned.get(s.id)?.has(athleteId)) {
        // A group slot may be intended for only part of the roster. It is
        // never proof that a particular athlete participated.
        if (plan.sections.slots) invalid();
        if (mode !== "write") {
          delete slot.sessionId;
          delete slot.planningEventId;
        }
        return { slotId: slot.id, state: "NOT_APPLICABLE" };
      }
      const cancelled = event?.cancelled || s.status === "CANCELLED";
      const state = athleteId ? s.completion ?? "UNKNOWN" : s.status;
      return { slotId: slot.id, sessionId: s.id, date: s.date, status: s.status,
        state: s.absent ? "ABSENT" : cancelled && state !== "COMPLETED" ? "CANCELLED" : state };
    });
    return matches;
  }
  return Object.assign(check, {
    // Only consult these after check() has removed inaccessible references.
    competitions(ids: string[]) {
      return ids.flatMap(id => {
        const e = byEvent.get(id);
        return e && !e.cancelled ? [{ id: e.id, date: e.date, end: e.end, title: e.title, location: e.location, type: e.type }] : [];
      });
    }
  });
}
