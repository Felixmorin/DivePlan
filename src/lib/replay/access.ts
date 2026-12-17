import "server-only";
import { query } from "@/lib/db";
import { replay2026Schema, replayEdition } from "./edition-2026";

export async function getReplay2026Preview(id: string, clubId: string, coachId: string) {
  const row = (await query<{ snapshot: unknown; revision: number; frozen: boolean }>(`
    SELECT coalesce(p.snapshot,r.stories) AS snapshot,r.revision,(p.id IS NOT NULL) AS frozen
    FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId"
    JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId"
    LEFT JOIN "ReplayPublication" p ON p."replayId"=r.id AND p."withdrawnAt" IS NULL
    WHERE r.id=$1 AND c."clubId"=$2 AND a."clubId"=$2 AND c."coachId"=$3 AND g."coachId"=$3 AND c.edition=$4
  `, [id, clubId, coachId, replayEdition])).rows[0];
  return row ? { ...row, snapshot: replay2026Schema.parse(row.snapshot) } : null;
}

const activePublications = `
  FROM "ReplayPublication" p JOIN "AthleteReplay" r ON r.id=p."replayId"
  JOIN "ReplayCampaign" c ON c.id=r."campaignId"
  WHERE r."athleteId"=$1 AND c.edition=$2 AND p."withdrawnAt" IS NULL
`;

const availablePublications = `${activePublications} AND p."availableAt"<=now()`;

export async function getAthleteReplayAvailability(athleteId: string) {
  const { rows } = await query<{ availableAt: Date; checkedAt: Date; published: boolean }>(`
    SELECT p."availableAt",now() AS "checkedAt",p."availableAt"<=now() AS published
    ${activePublications}
    ORDER BY p."availableAt"
    LIMIT 1
  `, [athleteId, replayEdition]);
  return rows[0] ?? null;
}

export async function getPublishedReplays(athleteId: string, publicationId: string | null) {
  return (await query<{ id: string; snapshot: unknown; name: string; position: number | null }>(`
    SELECT p.id,p.snapshot,c.name,(SELECT v.position FROM "ReplayView" v WHERE v."publicationId"=p.id) AS position
    ${availablePublications}
      AND ($3::text IS NULL OR p.id=$3)
    ORDER BY p."createdAt" DESC
  `, [athleteId, replayEdition, publicationId])).rows;
}

export async function saveReplayPosition(athleteId: string, publicationId: string, position: number) {
  await query(`
    INSERT INTO "ReplayView" ("publicationId",position)
    SELECT p.id,$4 ${availablePublications} AND p.id=$3
    ON CONFLICT ("publicationId") DO UPDATE SET position=EXCLUDED.position,"lastViewedAt"=now()
  `, [athleteId, replayEdition, publicationId, position]);
}
