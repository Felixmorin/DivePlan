import { CoachShell } from "@/components/coach/coach-shell";
import { requireCoach } from "@/lib/current-user";
import { query } from "@/lib/db";
import { storiesSchema } from "@/lib/replay/model";
import type { Campaign, ReplayRow, Roster } from "@/lib/replay/model";
import { ReplayStudio } from "./studio";
export default async function ReplayPage() {
    const { clubId, coach } = await requireCoach();
    const [campaigns, roster, replays, templates] = await Promise.all([
        query<Campaign>(`SELECT id,name,season,start::text,"end"::text,language,"plannedAt"::text FROM "ReplayCampaign" WHERE "clubId"=$1 AND "coachId"=$2 ORDER BY "createdAt" DESC`, [clubId, coach.id]),
        query<Roster>(`SELECT a.id,concat(u."firstName",' ',u."lastName") AS name,g.name AS "groupName" FROM "Athlete" a JOIN "User" u ON u.id=a."userId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE a."clubId"=$1 AND g."coachId"=$2 AND a.active=true ORDER BY name`, [clubId, coach.id]),
        query<ReplayRow>(`SELECT r.*,concat(u."firstName",' ',u."lastName") AS name,g.name AS "groupName",EXISTS(SELECT 1 FROM "ReplayPublication" p WHERE p."replayId"=r.id AND p."withdrawnAt" IS NULL) AS published,EXISTS(SELECT 1 FROM "ReplayPublication" p WHERE p."replayId"=r.id AND p."withdrawnAt" IS NULL AND p."availableAt">now()) AS scheduled,EXISTS(SELECT 1 FROM "ReplayPublication" p JOIN "ReplayView" v ON v."publicationId"=p.id WHERE p."replayId"=r.id AND p."withdrawnAt" IS NULL) AS viewed FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" JOIN "User" u ON u.id=a."userId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE c."clubId"=$1 AND c."coachId"=$2 AND g."coachId"=$2`, [clubId, coach.id]), query<{
            id: string;
            name: string;
        }>(`SELECT id,name FROM "ReplayTemplate" WHERE "clubId"=$1 AND "coachId"=$2 ORDER BY "createdAt" DESC`, [clubId, coach.id])
    ]);
    return <CoachShell active="Replay"><ReplayStudio templates={templates.rows} campaigns={campaigns.rows} roster={roster.rows} replays={replays.rows.map(r => ({ ...r, stories: storiesSchema.parse(r.stories) }))}/></CoachShell>;
}
