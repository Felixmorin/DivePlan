"use server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCoach, requireAthlete } from "@/lib/current-user";
import { query, withTransaction } from "@/lib/db";
import { makeStories, storiesSchema, kinds, regenerate } from "@/lib/replay/model";
import { calculateReplay } from "@/lib/replay/statistics";
import { revalidatePath } from "next/cache";
const englishLabels: Record<typeof kinds[number], string> = { intro: 'Your story', dives: 'Dives completed', time: 'Time in motion', consistency: 'Showing up', top: 'Your favourite dives', signature: 'Your signature dive', progress: 'Your progress', golden: 'Golden Reps', new: 'New dives', competitions: 'Competition moments', physical: 'Growing stronger', profile: 'Your sporting spirit', moment: 'A moment to remember', coach: 'A word from your coach', goals: 'Your next chapter', final: 'Your Replay', custom: 'Your story' };
const inputSchema = z.object({ name: z.string().trim().min(1).max(120), season: z.string().min(1).max(60), start: z.iso.date(), end: z.iso.date(), athletes: z.array(z.string()).min(1).max(200), types: z.array(z.enum(kinds)).min(1).max(17), language: z.enum(['fr-CA', 'en-CA']).default('fr-CA'), plannedAt: z.string().datetime().nullable().default(null) }).refine(v => v.end >= v.start, "Période invalide");
export async function createReplay(raw: unknown) {
    const { clubId, coach } = await requireCoach();
    const v = inputSchema.parse(raw);
    const id = randomUUID();
    await withTransaction(async (tx) => {
        const roster = await tx.query<{
            id: string;
            name: string;
        }>(`SELECT a.id,u."firstName" AS name FROM "Athlete" a JOIN "User" u ON u.id=a."userId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE a.id=ANY($1::text[]) AND a."clubId"=$2 AND g."coachId"=$3 FOR SHARE OF a,g`, [v.athletes, clubId, coach.id]);
        if (roster.rows.length !== new Set(v.athletes).size)
            throw new Error("Sélection non autorisée.");
        await tx.query(`INSERT INTO "ReplayCampaign" (id,"clubId","coachId",name,season,start,"end",language,"plannedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id, clubId, coach.id, v.name, v.season, v.start, v.end, v.language, v.plannedAt]);
        for (const a of roster.rows) {
            const stories = makeStories(a.name, v.season, await calculateReplay(a.id, v.start, v.end), v.types).map(s => ({ ...s, config: { ...s.config, locale: v.language }, title: v.language === 'en-CA' ? englishLabels[s.type] : s.title }));
            await tx.query(`INSERT INTO "AthleteReplay" (id,"campaignId","athleteId",stories) VALUES ($1,$2,$3,$4::jsonb)`, [randomUUID(), id, a.id, JSON.stringify(stories)]);
        }
    });
    revalidatePath('/coach/replay');
    return id;
}
export async function saveReplay(id: string, revision: number, raw: unknown, ready: boolean) {
    const { clubId, coach } = await requireCoach();
    const stories = storiesSchema.parse(raw);
    const mediaIds = [...new Set(stories.flatMap(s => [s.config.mediaId, s.config.logoId, s.config.signatureId].filter((v): v is string => v !== null)))];
    if (mediaIds.length) {
        const media = await query(`SELECT id FROM "ReplayMedia" WHERE id=ANY($1::text[]) AND "replayId"=$2`, [mediaIds, id]);
        if (media.rowCount !== mediaIds.length)
            throw new Error('Média privé non autorisé');
    }
    const result = await query(`UPDATE "AthleteReplay" r SET stories=$4::jsonb,revision=revision+1,ready=$6,"updatedAt"=now() FROM "ReplayCampaign" c,"Athlete" a,"TrainingGroup" g WHERE r.id=$1 AND r.revision=$5 AND c.id=r."campaignId" AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array' AND a.id=r."athleteId" AND a."groupId"=g.id AND g."coachId"=$3 RETURNING r.revision`, [id, clubId, coach.id, JSON.stringify(stories), z.number().int().nonnegative().parse(revision), z.boolean().parse(ready)]);
    if (!result.rowCount)
        throw new Error("Accès refusé ou brouillon modifié ailleurs. Rechargez la page.");
    return revision + 1;
}
export async function publishReplay(ids: string[], availableAt: string | null) {
    const { clubId, coach } = await requireCoach();
    z.array(z.string()).min(1).max(200).parse(ids);
    const date = availableAt ? z.iso.datetime().parse(availableAt) : new Date().toISOString();
    await withTransaction(async (tx) => {
        const rows = await tx.query<{
            id: string;
            stories: unknown;
        }>(`SELECT r.id,r.stories FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE r.id=ANY($1::text[]) AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array' AND g."coachId"=$3 AND r.ready=true FOR UPDATE OF r`, [ids, clubId, coach.id]);
        if (rows.rows.length !== new Set(ids).size)
            throw new Error("Tous les bilans doivent être prêts et autorisés.");
        for (const r of rows.rows) {
            const stories = storiesSchema.parse(r.stories).filter(s => s.visible);
            const subject = (await tx.query<{
                minor: boolean;
            }>(`SELECT (a."birthDate">current_date-interval '18 years') AS minor FROM "Athlete" a JOIN "AthleteReplay" r ON r."athleteId"=a.id WHERE r.id=$1`, [r.id])).rows[0];
            for (const story of stories) {
                if (story.type === 'new')
                    story.config.achievements = story.config.achievements.filter(a => a.validated);
                if (story.type === 'final') {
                    story.config.summary = story.config.summaryTypes.flatMap(type => { const source = stories.find(s => s.type === type && s.value !== null); return source ? [{ label: source.title, value: source.value! }] : []; });
                }
                if (subject?.minor && !story.config.guardianConsent)
                    story.config.exportEnabled = false;
            }
            if (!stories.length)
                throw new Error("Aucune story visible.");
            await tx.query(`UPDATE "ReplayPublication" SET "withdrawnAt"=now() WHERE "replayId"=$1 AND "withdrawnAt" IS NULL`, [r.id]);
            await tx.query(`INSERT INTO "ReplayPublication" (id,"replayId",snapshot,"availableAt") VALUES ($1,$2,$3::jsonb,$4)`, [randomUUID(), r.id, JSON.stringify(stories), date]);
        }
    });
    revalidatePath('/coach/replay');
    revalidatePath('/athlete');
}
export async function withdrawReplay(id: string) { const { clubId, coach } = await requireCoach(); await query(`UPDATE "ReplayPublication" p SET "withdrawnAt"=now() FROM "AthleteReplay" r,"ReplayCampaign" c,"Athlete" a,"TrainingGroup" g WHERE a.id=r."athleteId" AND g.id=a."groupId" AND g."coachId"=$3 AND p."replayId"=r.id AND c.id=r."campaignId" AND r.id=$1 AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array'`, [id, clubId, coach.id]); revalidatePath('/coach/replay'); }
export async function regenerateReplay(id: string) { const { clubId, coach } = await requireCoach(); const r = (await query<{
    stories: unknown;
    start: string;
    end: string;
    revision: number;
}>(`SELECT r.stories,c.start::text,c."end"::text,r.revision FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" WHERE r.id=$1 AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array'`, [id, clubId, coach.id])).rows[0]; if (!r)
    throw new Error("Accès refusé"); const a = (await query<{
    athleteId: string;
}>(`SELECT "athleteId" FROM "AthleteReplay" WHERE id=$1`, [id])).rows[0]; await saveReplay(id, r.revision, regenerate(storiesSchema.parse(r.stories), await calculateReplay(a.athleteId, r.start, r.end)), false); revalidatePath('/coach/replay'); }
export async function recordReplayView(id: string, position: number) { const { athlete } = await requireAthlete(); await query(`INSERT INTO "ReplayView" ("publicationId",position) SELECT p.id,$3 FROM "ReplayPublication" p JOIN "AthleteReplay" r ON r.id=p."replayId" WHERE p.id=$1 AND r."athleteId"=$2 AND p."withdrawnAt" IS NULL AND p."availableAt"<=now() ON CONFLICT ("publicationId") DO UPDATE SET position=EXCLUDED.position,"lastViewedAt"=now()`, [id, athlete.id, z.number().int().min(0).max(59).parse(position)]); }
export async function saveReplayTemplate(id: string, name: string) { const { clubId, coach } = await requireCoach(); const r = (await query<{
    stories: unknown;
}>(`SELECT r.stories FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" WHERE r.id=$1 AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array'`, [id, clubId, coach.id])).rows[0]; if (!r)
    throw new Error("Accès refusé"); const stories = storiesSchema.parse(r.stories).map(s => ({ ...s, value: null, automatic: null, source: 'unavailable', text: '', justification: '', config: { ...s.config, mediaId: null, signatureId: null, logoId: null, displayName: '', coachName: '', profile: '', goals: [], achievements: [], chart: [], summary: [], exportEnabled: false, guardianConsent: false } })); await query(`INSERT INTO "ReplayTemplate" (id,"clubId","coachId",name,stories) VALUES ($1,$2,$3,$4,$5::jsonb)`, [randomUUID(), clubId, coach.id, z.string().trim().min(1).max(120).parse(name), JSON.stringify(stories)]); revalidatePath('/coach/replay'); }
export async function duplicateReplayCampaign(id:string){
 const {clubId,coach}=await requireCoach();const newId=randomUUID();
 await withTransaction(async tx=>{
 const c=(await tx.query(`INSERT INTO "ReplayCampaign" (id,"clubId","coachId",name,season,start,"end",language) SELECT $4,"clubId","coachId",left(name,110)||' — copie',season,start,"end",language FROM "ReplayCampaign" WHERE id=$1 AND "clubId"=$2 AND "coachId"=$3 AND NOT EXISTS(SELECT 1 FROM "AthleteReplay" r WHERE r."campaignId"="ReplayCampaign".id AND jsonb_typeof(r.stories)='object') RETURNING id`,[id,clubId,coach.id,newId]));if(!c.rowCount)throw new Error('Accès refusé');
 const rows=(await tx.query<{id:string;athleteId:string;stories:unknown;allowed:boolean}>(`SELECT r.id,r."athleteId",r.stories,(g."coachId"=$2) AS allowed FROM "AthleteReplay" r JOIN "Athlete" a ON a.id=r."athleteId" LEFT JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE r."campaignId"=$1 FOR SHARE OF r`,[id,coach.id])).rows;
 for(const r of rows){if(!r.allowed)throw new Error('Athlète non autorisé');const replayId=randomUUID();const stories=storiesSchema.parse(r.stories).map(s=>({...s,id:randomUUID(),config:{...s.config,exportEnabled:false,guardianConsent:false}}));
 await tx.query(`INSERT INTO "AthleteReplay" (id,"campaignId","athleteId",stories) VALUES ($1,$2,$3,'[]'::jsonb)`,[replayId,newId,r.athleteId]);
 const media=(await tx.query<{id:string}>(`SELECT id FROM "ReplayMedia" WHERE "replayId"=$1`,[r.id])).rows;const mapping=new Map<string,string>();for(const m of media){const mediaId=randomUUID();mapping.set(m.id,mediaId);await tx.query(`INSERT INTO "ReplayMedia"(id,"replayId",mime,data) SELECT $2,$3,mime,data FROM "ReplayMedia" WHERE id=$1`,[m.id,mediaId,replayId]);}
 for(const story of stories)for(const field of ['mediaId','signatureId','logoId'] as const){const old=story.config[field];story.config[field]=old?mapping.get(old)??null:null;}
 await tx.query(`UPDATE "AthleteReplay" SET stories=$2::jsonb WHERE id=$1`,[replayId,JSON.stringify(stories)]);
 }
 });revalidatePath('/coach/replay');return newId;
}
export async function applyReplayTemplate(templateId: string, ids: string[]) { const { clubId, coach } = await requireCoach(); z.array(z.string()).min(1).max(200).parse(ids); await withTransaction(async (tx) => { const t = (await tx.query<{
    stories: unknown;
}>(`SELECT stories FROM "ReplayTemplate" WHERE id=$1 AND "clubId"=$2 AND "coachId"=$3`, [templateId, clubId, coach.id])).rows[0]; if (!t)
    throw new Error("Modèle introuvable"); const template = storiesSchema.parse(t.stories); const rows = await tx.query<{
    id: string;
    stories: unknown;
}>(`SELECT r.id,r.stories FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE r.id=ANY($1::text[]) AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array' AND g."coachId"=$3 FOR UPDATE OF r`, [ids, clubId, coach.id]); if (rows.rows.length !== new Set(ids).size)
    throw new Error("Accès refusé"); for (const r of rows.rows) {
    const existing = storiesSchema.parse(r.stories);
    const stories = template.map(t => { const old = existing.find(s => s.type === t.type); return old ? { ...old, color: t.color, animation: t.animation,config:{...old.config,variant:t.config.variant,animationStyle:t.config.animationStyle,topCount:t.config.topCount} } : { ...t, id: randomUUID() }; });
    stories.push(...existing.filter(s => !template.some(t => t.type === s.type)));
    await tx.query(`UPDATE "AthleteReplay" SET stories=$2::jsonb,revision=revision+1,ready=false WHERE id=$1`, [r.id, JSON.stringify(stories)]);
} }); revalidatePath('/coach/replay'); }
export async function recalculateStory(id: string, raw: unknown) { const { clubId, coach } = await requireCoach(); const story = storiesSchema.element.parse(raw); const r = (await query<{
    athleteId: string;
    start: string;
    end: string;
}>(`SELECT r."athleteId",c.start::text,c."end"::text FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE r.id=$1 AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array' AND g."coachId"=$3`, [id, clubId, coach.id])).rows[0]; if (!r)
    throw new Error('Accès refusé'); const start = story.config.start || r.start, end = story.config.end || r.end; if (start < r.start || end > r.end || end < start)
    throw new Error('Période hors campagne'); if(story.config.dataSource==='manual'||story.config.dataSource==='coach')return null;const values = await calculateReplay(r.athleteId, start, end, story.config); return values[story.type] ?? null; }
export async function bulkReplay(ids: string[], raw: unknown) { const { clubId, coach } = await requireCoach(); z.array(z.string()).min(1).max(200).parse(ids); const input = z.discriminatedUnion('action', [z.object({ action: z.literal('theme'), color: storiesSchema.element.shape.color }), z.object({ action: z.literal('add'), story: storiesSchema.element })]).parse(raw); await withTransaction(async (tx) => { const rows = await tx.query<{
    id: string;
    stories: unknown;
}>(`SELECT r.id,r.stories FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE r.id=ANY($1::text[]) AND c."clubId"=$2 AND c."coachId"=$3 AND jsonb_typeof(r.stories)='array' AND g."coachId"=$3 FOR UPDATE OF r`, [ids, clubId, coach.id]); if (rows.rows.length !== new Set(ids).size)
    throw new Error('Accès refusé'); for (const r of rows.rows) {
    const current = storiesSchema.parse(r.stories);
    if(input.action==='add'&&[input.story.config.mediaId,input.story.config.logoId,input.story.config.signatureId].some(Boolean))throw new Error('Les médias individuels doivent être ajoutés dans chaque bilan.');
    const next = input.action === 'theme' ? current.map(s => ({ ...s, color: input.color })) : [...current, { ...input.story, id: randomUUID() }];
    storiesSchema.parse(next);
    await tx.query(`UPDATE "AthleteReplay" SET stories=$2::jsonb,revision=revision+1,ready=false WHERE id=$1`, [r.id, JSON.stringify(next)]);
} }); revalidatePath('/coach/replay'); }
export async function replayAvailability(start: string, end: string) { const { clubId, coach } = await requireCoach(); z.iso.date().parse(start); z.iso.date().parse(end); if (end < start)
    throw new Error('Période invalide'); return (await query<{
    id: string;
    repetitions: number;
    sessions: number;
}>(`SELECT a.id,(SELECT count(*)::int FROM "AthleteDiveRepetition" r WHERE r."athleteId"=a.id AND (r.timestamp AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $3::date AND $4::date) AS repetitions,(SELECT count(*)::int FROM "AthleteSessionCompletion" c JOIN "TrainingSession" s ON s.id=c."sessionId" WHERE c."athleteId"=a.id AND c.status='COMPLETED' AND (s.date AT TIME ZONE 'UTC' AT TIME ZONE 'America/Toronto')::date BETWEEN $3::date AND $4::date) AS sessions FROM "Athlete" a JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE a."clubId"=$1 AND g."coachId"=$2`, [clubId, coach.id, start, end])).rows; }
