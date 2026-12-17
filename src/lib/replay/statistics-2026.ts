import "server-only";
import type { PoolClient } from "pg";
import { APP_TIME_ZONE, addMontrealDays, startOfMontrealDay, parseMontrealSessionDate, toMontrealDateInputValue } from "@/lib/timezone";
import { profileAttendanceRules } from "@/lib/athlete-attendance";
import { progression, type RatingObservation } from "./calculations";
import { replayEdition, replay2026Schema, type ReplaySettings } from "./edition-2026";

function heightInMeters(height: string, label: string | null) {
  if (height === "ONE_METER") return 1;
  if (height === "THREE_METER") return 3;
  return Number((label ?? height).trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:m(?:[eè]tres?)?)?$/i)?.[1].replace(",", ".")) || null;
}

const families = ["Avant", "Arriere", "Renverse", "Retourne"];

export async function calculateReplay2026(
  tx: PoolClient,
  subject: { id: string; firstName: string; lastName: string; clubName: string; groupId: string; clubId: string },
  start: string, end: string, settings: ReplaySettings,
) {
  const from = startOfMontrealDay(parseMontrealSessionDate(start));
  const until = addMontrealDays(startOfMontrealDay(parseMontrealSessionDate(end)), 1);
  const args = [subject.id, from.toISOString(), until.toISOString(), APP_TIME_ZONE];
  const today = toMontrealDateInputValue();
  const { seasonStart, excludedTitles } = profileAttendanceRules(end < today ? end : today, subject.firstName, subject.lastName);
  const sessions = await tx.query<{ date: string; plannedMinutes: number | null }>(`
    SELECT to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS date,
           COALESCE(pe.duration,s.duration) AS "plannedMinutes"
    FROM "TrainingSession" s
    JOIN "TrainingWeek" w ON w.id=s."weekId"
    LEFT JOIN "PlanningEvent" pe ON pe.id=s."planningEventId"
    LEFT JOIN "AthleteSessionCompletion" c ON c."sessionId"=s.id AND c."athleteId"=$1
    WHERE w."clubId"=$5 AND s.status NOT IN ('DRAFT','NOT_DONE','CANCELLED')
      AND s.date >= ($2::timestamptz AT TIME ZONE 'UTC') AND s.date < ($3::timestamptz AT TIME ZONE 'UTC')
      AND c.status IS DISTINCT FROM 'SKIPPED'
      AND NOT EXISTS (
        SELECT 1 FROM "AthleteSessionAbsence" a WHERE a."athleteId"=$1 AND a."sessionId"=s.id
      )
      AND (
        c.status='COMPLETED'
        OR (
          s.status='COMPLETED' AND (
            pe."athleteId"=$1
            OR (pe."athleteId" IS NULL AND (
              (w."groupId"=$6 AND s.date >= ($7::timestamptz AT TIME ZONE 'UTC')
                AND lower(trim(s.title))<>ALL($8::text[]))
              OR EXISTS (
                SELECT 1 FROM "SessionBlock" b
                JOIN "SessionBlockAssignment" assignment ON assignment."sessionBlockId"=b.id
                WHERE b."sessionId"=s.id AND assignment."athleteId"=$1
              )
            ))
          )
        )
      )
    ORDER BY s.date
  `, [...args, subject.clubId, subject.groupId, seasonStart.toISOString(), excludedTitles]);
  const repetitions = await tx.query<{ code: string; height: string; label: string | null; family: string | null; total: string }>(`
    SELECT r."diveCode" AS code, r.height, r."heightLabel" AS label, r."familyOverride" AS family,
           sum(r."repetitionsCompleted") AS total
    FROM "AthleteDiveRepetition" r
    WHERE r."athleteId"=$1 AND r.timestamp >= ($2::timestamptz AT TIME ZONE 'UTC')
      AND r.timestamp < ($3::timestamptz AT TIME ZONE 'UTC') AND r."repetitionsCompleted">0
    GROUP BY 1,2,3,4 ORDER BY 1,2,3,4
  `, args.slice(0, 3));
  const group = await tx.query<{ total: string }>(`
    SELECT coalesce(sum(r."repetitionsCompleted"),0) AS total
    FROM "AthleteDiveRepetition" r JOIN "Athlete" a ON a.id=r."athleteId"
    WHERE a."groupId"=$1 AND a."clubId"=$4 AND r.timestamp >= ($2::timestamptz AT TIME ZONE 'UTC')
      AND r.timestamp < ($3::timestamptz AT TIME ZONE 'UTC')
  `, [subject.groupId, args[1], args[2], subject.clubId]);
  const ratings = await tx.query<RatingObservation>(`
    SELECT r."diveCode" AS code,r.height,
           to_char(r."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS date,
           avg(score.rating)::float AS rating
    FROM "CompetitionSimulationRepetition" r
    JOIN "CompetitionSimulationScore" score ON score."simulationId"=r."simulationId" AND score."turnIndex"=r."turnIndex"
    WHERE r."athleteId"=$1 AND r."completedAt" >= ($2::timestamptz AT TIME ZONE 'UTC')
      AND r."completedAt" < ($3::timestamptz AT TIME ZONE 'UTC')
    GROUP BY r."simulationId",r."turnIndex",r."diveCode",r.height,r."completedAt"
    ORDER BY r."completedAt",r."simulationId",r."turnIndex"
  `, args);
  const comparable = ratings.rows.filter(r => heightInMeters(r.height, null) !== null);
  const progress = progression(comparable, "halves");
  const plannedMinutes = sessions.rows.reduce((total, row) => total + Math.max(0, row.plannedMinutes ?? 0), 0);
  return replay2026Schema.parse({
    edition: replayEdition, start, end, firstName: subject.firstName, clubName: subject.clubName,
    trainingMinutes: plannedMinutes || null,
    trainingTimeBasis: "planned",
    attendanceBasis: "group-and-individual",
    completedSessions: sessions.rows.length,
    attendanceDates: [...new Set(sessions.rows.map(row => row.date))],
    groupDives: Number(group.rows[0].total),
    repetitions: repetitions.rows.map(row => {
      const code = row.code.trim().toUpperCase();
      const family = row.family ? families.indexOf(row.family) + 1 : Number(/^([1-4])[01]\d[ABCD]?$/.exec(code)?.[1]);
      return { code, height: heightInMeters(row.height, row.label), total: Number(row.total), family: family || null };
    }),
    progress: progress ? {
      height: heightInMeters(progress.points[0].height, null), code: progress.points[0].code,
      dates: [progress.points[0].date, progress.points.at(-1)!.date],
      scores: [progress.initial, progress.final],
    } : null,
    settings,
  });
}
