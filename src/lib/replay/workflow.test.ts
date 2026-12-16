import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const actions = readFileSync('src/app/coach/replay/actions.ts', 'utf8');
test('Replay SQL: permissions, conflits et publication figée', async () => {
    const db = new PGlite();
    try {
        await db.exec(`CREATE TABLE "Club"(id text primary key); CREATE TABLE "Coach"(id text primary key); CREATE TABLE "Athlete"(id text primary key,"groupId" text); CREATE TABLE "TrainingGroup"(id text primary key,"coachId" text); INSERT INTO "Club" VALUES ('club'); INSERT INTO "Coach" VALUES ('coach'),('other'); INSERT INTO "TrainingGroup" VALUES ('group','coach'); INSERT INTO "Athlete" VALUES ('athlete','group');`);
        await db.exec(readFileSync('db/migrations/0033_replay.sql', 'utf8'));
        await db.exec(`INSERT INTO "ReplayCampaign"(id,"clubId","coachId",name,season,start,"end") VALUES ('campaign','club','coach','Replay','2026','2026-01-01','2026-12-31'); INSERT INTO "AthleteReplay"(id,"campaignId","athleteId",stories) VALUES ('replay','campaign','athlete','[]');`);
        const sql = actions.match(/`(UPDATE "AthleteReplay" r SET stories=[\s\S]*?RETURNING r.revision)`/)![1];
        assert.ok(sql);
        const save = (club: string, coach: string, rev: number, stories = '[]') => db.query(sql, ['replay', club, coach, stories, rev, true]);
        assert.equal((await save('wrong', 'coach', 0)).affectedRows, 0);
        assert.equal((await save('club', 'other', 0)).affectedRows, 0);
        assert.equal((await save('club', 'coach', 0, '[{"title":"original"}]')).affectedRows, 1);
        assert.equal((await save('club', 'coach', 0)).affectedRows, 0);
        await db.exec(`INSERT INTO "ReplayPublication"(id,"replayId",snapshot) SELECT 'publication',id,stories FROM "AthleteReplay" WHERE id='replay';`);
        await save('club', 'coach', 1, '[{"title":"updated"}]');
        const snapshot = await db.query<{
            snapshot: {
                title: string;
            }[];
        }>(`SELECT snapshot FROM "ReplayPublication" WHERE id='publication'`);
        assert.equal(snapshot.rows[0].snapshot[0].title, 'original');
        const viewSql = actions.match(/`(INSERT INTO "ReplayView"[\s\S]*?)`/)![1];
        assert.equal((await db.query(viewSql, ['publication', 'foreign', 0])).affectedRows, 0);
        assert.equal((await db.query(viewSql, ['publication', 'athlete', 1])).affectedRows, 1);
        await db.exec(`UPDATE "ReplayPublication" SET "withdrawnAt"=now() WHERE id='publication'`);
        assert.equal((await db.query(viewSql, ['publication', 'athlete', 2])).affectedRows, 0);
    }
    finally {
        await db.close();
    }
});
