import 'server-only';
import { directionTotals } from './direction';
import { query } from '@/lib/db';
import { sessionStatistics, progression, type SessionObservation, type RatingObservation } from './calculations';
import type { Story, StoryConfig } from './model';
export async function calculateReplay(athleteId: string, start: string, end: string, config?: StoryConfig): Promise<Partial<Record<Story['type'], string | null>>> {
    const args = [athleteId, start, end];
    const [dives, sessions, golden, observations, ratings] = await Promise.all([
        query<{
            code: string;
            height: string;
            total: string;
        }>(`SELECT r."diveCode" AS code,r.height,sum(r."repetitionsCompleted") AS total FROM "AthleteDiveRepetition" r WHERE r."athleteId"=$1 AND (r.timestamp AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $2::date AND $3::date GROUP BY r."diveCode",r.height ORDER BY sum(r."repetitionsCompleted") DESC,r."diveCode",r.height`, args),
        query<{
            total: string;
        }>(`SELECT count(*) AS total FROM "AthleteSessionCompletion" c JOIN "TrainingSession" s ON s.id=c."sessionId" WHERE c."athleteId"=$1 AND c.status='COMPLETED' AND (s.date AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $2::date AND $3::date`, args),
        query<{
            total: string | null;
            code: string;
        }>(`WITH entries AS (SELECT coalesce(l."actualDiveCode",d."diveCode") AS code,l."goldenRepetitions" AS reps FROM "AthleteDiveLog" l JOIN "PoolDive" d ON d.id=l."poolDiveId" WHERE l."athleteId"=$1 AND (l.timestamp AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $2::date AND $3::date) SELECT sum(reps) AS total,(SELECT code FROM entries GROUP BY code HAVING sum(reps)>0 ORDER BY sum(reps) DESC,code LIMIT 1) AS code FROM entries`, args),
        query<SessionObservation>(`SELECT to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto','YYYY-MM-DD') AS date,(c."startedAt" AT TIME ZONE 'UTC')::text AS "startedAt",(c."completedAt" AT TIME ZONE 'UTC')::text AS "completedAt",c.status FROM "AthleteSessionCompletion" c JOIN "TrainingSession" s ON s.id=c."sessionId" WHERE c."athleteId"=$1 AND (s.date AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $2::date AND $3::date ORDER BY s.date`, args),
        query<RatingObservation>(`SELECT r."diveCode" AS code,r.height,r."completedAt"::text AS date,avg(score.rating)::float AS rating FROM "CompetitionSimulationRepetition" r JOIN "CompetitionSimulationScore" score ON score."simulationId"=r."simulationId" AND score."turnIndex"=r."turnIndex" WHERE r."athleteId"=$1 AND (r."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $2::date AND $3::date GROUP BY r."simulationId",r."turnIndex",r."diveCode",r.height,r."completedAt" ORDER BY r."completedAt"`, args)
    ]);
    const filtered = dives.rows.filter(r => (!config?.diveCode || r.code === config.diveCode) && (!config?.height || r.height === config.height));
    const total = filtered.reduce((n, r) => n + Number(r.total), 0);
    const observed = sessionStatistics(observations.rows);
    const improved = config?.dataSource === 'coach' || config?.dataSource === 'manual' ? null : progression(ratings.rows, config?.comparison ?? 'halves', config?.diveCode, config?.height);
    const top = filtered.slice(0, config?.topCount ?? 5).map((r, i) => `${i + 1}. ${r.code} · ${r.height} · ${r.total}`).join('\n');
    return { direction: directionTotals(dives.rows), dives: filtered.length ? `${total}${observed.completed?` · ${(total/observed.completed).toFixed(1)} / séance complétée`:''}` : null, time: observed.minutes === null ? null : `${(observed.minutes / 60).toFixed(1)} h observées · ${observed.timed}/${observed.completed} séances chronométrées`, consistency: Number(sessions.rows[0].total) > 0 ? `${sessions.rows[0].total} séances\nSérie : ${observed.best} · Mois actif : ${observed.month}` : null, top: top || null, signature: filtered[0] ? `${filtered[0].code} · ${filtered[0].height}` : null, progress: improved ? `${improved.label} · simulations uniquement\n${improved.initial.toFixed(1)} → ${improved.final.toFixed(1)} (${improved.delta >= 0 ? '+' : ''}${improved.delta.toFixed(1)})` : null, golden: golden.rows[0].total === null ? null : `${golden.rows[0].total}${golden.rows[0].code ? ` · ${golden.rows[0].code}` : ''}`, final: filtered.length ? `${total} plongeons enregistrés` : null };
}
