import "server-only";
import type { PoolClient } from "pg";
import { APP_TIME_ZONE, addMontrealDays, startOfMontrealDay, parseMontrealSessionDate } from "@/lib/timezone";
import { progression, sessionStatistics, type RatingObservation, type SessionObservation } from "./calculations";
import { replayEdition, replay2026Schema, type ReplaySettings } from "./edition-2026";

function heightInMeters(height: string, label: string | null) {
  if (height === "ONE_METER") return 1;
  if (height === "THREE_METER") return 3;
  return Number((label ?? height).trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:m(?:[eè]tres?)?)?$/i)?.[1].replace(",", ".")) || null;
}

const families = ["Avant", "Arriere", "Renverse", "Retourne"];

export async function calculateReplay2026(
  tx: PoolClient,
  subject: { id: string; firstName: string; clubName: string; groupId: string; clubId: string },
  start: string, end: string, settings: ReplaySettings,
) {
  const from = startOfMontrealDay(parseMontrealSessionDate(start));
  const until = addMontrealDays(startOfMontrealDay(parseMontrealSessionDate(end)), 1);
  const args = [subject.id, from.toISOString(), until.toISOString(), APP_TIME_ZONE];
  const sessions = await tx.query<SessionObservation>(`
    SELECT to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS date,
           to_char(c."startedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startedAt",
           to_char(c."completedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "completedAt",
           c.status
    FROM "AthleteSessionCompletion" c
    JOIN "TrainingSession" s ON s.id=c."sessionId"
    WHERE c."athleteId"=$1 AND c.status='COMPLETED' AND s.status<>'CANCELLED'
      AND s.date >= ($2::timestamptz AT TIME ZONE 'UTC') AND s.date < ($3::timestamptz AT TIME ZONE 'UTC')
      AND NOT EXISTS (
        SELECT 1 FROM "AthleteSessionAbsence" a WHERE a."athleteId"=c."athleteId" AND a."sessionId"=c."sessionId"
      )
    ORDER BY s.date
  `, args);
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
  const stats = sessionStatistics(sessions.rows);
  return replay2026Schema.parse({
    edition: replayEdition, start, end, firstName: subject.firstName, clubName: subject.clubName,
    trainingMinutes: stats.minutes === null ? null : Math.round(stats.minutes),
    completedSessions: stats.completed,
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
