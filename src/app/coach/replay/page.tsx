import { CoachShell } from "@/components/coach/coach-shell";
import { requireCoach } from "@/lib/current-user";
import { query } from "@/lib/db";
import { Replay2026Studio } from "./edition-studio";
import { replayEdition, replaySettingsSchema, type Replay2026Row, type Replay2026Athlete } from "@/lib/replay/edition-2026";

export default async function ReplayPage() {
    const { clubId, coach } = await requireCoach();
    const [roster, editionRows] = await Promise.all([
        query<Replay2026Athlete>(`SELECT a.id,concat(u."firstName",' ',u."lastName") AS name,g.name AS "groupName" FROM "Athlete" a JOIN "User" u ON u.id=a."userId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE a."clubId"=$1 AND g."coachId"=$2 AND a.active=true ORDER BY name`, [clubId, coach.id]),
        query<Replay2026Row>(`
          SELECT r.id,r."athleteId",r.revision,c.start::text,c."end"::text,
                 r.stories->'settings' AS settings, p.id AS "publicationId",p."availableAt"::text AS "availableAt",
                 CASE WHEN p.id IS NULL THEN 'draft'
                      WHEN p."availableAt">now() THEN 'scheduled'
                      ELSE 'published' END AS status
          FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId"
          JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId"
          LEFT JOIN "ReplayPublication" p ON p."replayId"=r.id AND p."withdrawnAt" IS NULL
          WHERE c."clubId"=$1 AND a."clubId"=$1 AND c."coachId"=$2 AND g."coachId"=$2 AND c.edition=$3
          ORDER BY c.start,c."end"
        `, [clubId, coach.id, replayEdition]),
    ]);
    return <CoachShell active="Replay">
        <Replay2026Studio roster={roster.rows} rows={editionRows.rows.map(r => ({ ...r, settings: replaySettingsSchema.parse(r.settings) }))}/>
    </CoachShell>;
}
