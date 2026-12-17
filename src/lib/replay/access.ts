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

export async function getPublishedReplays(athleteId: string, publicationId: string | null) {
  return (await query<{ id: string; snapshot: unknown; name: string; position: number | null }>(`
    SELECT p.id,p.snapshot,c.name,v.position
    FROM "ReplayPublication" p JOIN "AthleteReplay" r ON r.id=p."replayId"
    JOIN "ReplayCampaign" c ON c.id=r."campaignId"
    LEFT JOIN "ReplayView" v ON v."publicationId"=p.id
    WHERE r."athleteId"=$1 AND p."withdrawnAt" IS NULL AND p."availableAt"<=now()
      AND ($2::text IS NULL OR p.id=$2)
    ORDER BY p."createdAt" DESC
  `, [athleteId, publicationId])).rows;
}
