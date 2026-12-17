import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import { z } from "zod";
import * as timezone from "../timezone";
import * as calculations from "./calculations";
import * as edition from "./edition-2026";
import * as attendance from "../athlete-attendance";

function load<T>(file: string, dependencies: Record<string, unknown>): T {
  const exports = {};
  const source = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(source, {
    exports,
    require(name: string) {
      assert.ok(name in dependencies, name);
      return dependencies[name];
    },
  });
  return exports as T;
}

test("Replay 2026 calcule, fige et publie le bon portrait au bon athlète", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE "Club"(id text primary key,name text);
      CREATE TABLE "Coach"(id text primary key);
      CREATE TABLE "User"(id text primary key,"firstName" text,"lastName" text);
      CREATE TABLE "TrainingGroup"(id text primary key,"coachId" text);
      CREATE TABLE "Athlete"(id text primary key,"userId" text,"clubId" text,"groupId" text,"birthDate" date,active boolean);
      CREATE TABLE "PlanningEvent"(id text primary key,duration int,"athleteId" text);
      CREATE TABLE "TrainingWeek"(id text primary key,"clubId" text,"groupId" text);
      CREATE TABLE "TrainingSession"(id text primary key,date timestamp,status text,duration int,"planningEventId" text,"weekId" text DEFAULT 'outside-week',title text DEFAULT 'Entraînement');
      CREATE TABLE "SessionBlock"(id text primary key,"sessionId" text);
      CREATE TABLE "SessionBlockAssignment"("sessionBlockId" text,"athleteId" text);
      CREATE TABLE "AthleteSessionCompletion"("athleteId" text,"sessionId" text,"startedAt" timestamp,"completedAt" timestamp,status text);
      CREATE TABLE "AthleteSessionAbsence"("athleteId" text,"sessionId" text);
      CREATE TABLE "AthleteDiveRepetition"("athleteId" text,"diveCode" text,height text,"heightLabel" text,"familyOverride" text,"repetitionsCompleted" int,timestamp timestamp);
      CREATE TABLE "CompetitionSimulationRepetition"("simulationId" text,"turnIndex" int,"athleteId" text,height text,"diveCode" text,"completedAt" timestamp);
      CREATE TABLE "CompetitionSimulationScore"("simulationId" text,"turnIndex" int,rating float);
      INSERT INTO "Club" VALUES ('club','Mustang Plongeon Boucherville');
      INSERT INTO "Coach" VALUES ('coach'),('other');
      INSERT INTO "User" VALUES ('alice','Alice','Exemple'),('leo','Léo','Exemple'),('outside','Autre','Exemple');
      INSERT INTO "TrainingGroup" VALUES ('group','coach'),('other','other');
      INSERT INTO "Athlete" VALUES ('alice','alice','club','group','2011-01-01',true),
        ('leo','leo','club','group','2000-01-01',true),('outside','outside','club','other','2000-01-01',true);
      INSERT INTO "TrainingWeek" VALUES ('group-week','club','group'),('outside-week','club','other'),('other-club-week','elsewhere','group');
      INSERT INTO "PlanningEvent" VALUES ('calendar-b',75,NULL);
      INSERT INTO "TrainingSession"(id,date,status,duration,"planningEventId") VALUES ('a','2026-02-19 01:00','COMPLETED',120,NULL),
         ('b','2026-03-15 18:00','COMPLETED',40,'calendar-b'),
         ('absent','2026-06-01','COMPLETED',120,NULL),('cancelled','2026-06-02','CANCELLED',120,NULL);
      INSERT INTO "AthleteSessionCompletion" VALUES
        ('alice','a','2026-02-19 01:00','2026-04-19 02:35','COMPLETED'),
        ('leo','b',NULL,NULL,'COMPLETED'),
        ('leo','absent',NULL,NULL,'COMPLETED'),('leo','cancelled',NULL,NULL,'COMPLETED');
      INSERT INTO "AthleteSessionAbsence" VALUES ('leo','absent');
      INSERT INTO "AthleteDiveRepetition" VALUES
        ('alice','105C','ONE_METER',NULL,NULL,18,'2026-02-19 01:30'),
        ('alice','105C','ONE_METER',NULL,NULL,10,'2026-01-01 02:00'),
        ('leo','203B','PLATFORM','5 m','Arriere',31,'2026-03-15 18:30'),
        ('outside','101B','THREE_METER',NULL,NULL,999,'2026-04-05');
      INSERT INTO "CompetitionSimulationRepetition"
        SELECT 'sim',i,'alice','1 m','105C', '2026-05-01'::timestamp + i*interval '1 day' FROM generate_series(0,5) i;
      INSERT INTO "CompetitionSimulationScore"
        SELECT 'sim',i,4+i*0.5 FROM generate_series(0,5) i;
    `);
    for (const migration of ["0033_replay.sql", "0034_replay_media.sql", "0035_replay_2026.sql"]) {
      await db.exec(readFileSync("db/migrations/" + migration, "utf8"));
    }
    const database = { query: db.query.bind(db), withTransaction: db.transaction.bind(db) };
    let coach = "coach";
    let athlete = "alice";
    const access = load<typeof import("./access")>("src/lib/replay/access.ts", {
      "server-only": {}, "@/lib/db": database, "./edition-2026": edition,
    });
    const statistics = load<typeof import("./statistics-2026")>("src/lib/replay/statistics-2026.ts", {
      "server-only": {},
      "@/lib/timezone": { ...timezone, toMontrealDateInputValue: () => "2026-12-31" },
      "@/lib/athlete-attendance": attendance, "./calculations": calculations, "./edition-2026": edition,
    });
    const actions = load<typeof import("../../app/coach/replay/edition-actions")>("src/app/coach/replay/edition-actions.ts", {
      "node:crypto": { randomUUID }, zod: { z }, "next/cache": { revalidatePath() {} },
      "@/lib/current-user": { requireCoach: async () => ({ clubId: "club", coach: { id: coach } }) },
      "@/lib/db": database, "@/lib/timezone": timezone, "@/lib/replay/edition-2026": edition,
      "@/lib/replay/statistics-2026": statistics, "@/lib/replay/access": access,
    });
    const viewActions = load<typeof import("../../app/athlete/replay/actions")>("src/app/athlete/replay/actions.ts", {
      zod: { z }, "@/lib/current-user": { requireAthlete: async () => ({ athlete: { id: athlete } }) },
      "@/lib/replay/access": access,
    });

    await db.exec(`
      INSERT INTO "ReplayCampaign"(id,"clubId","coachId",name,season,start,"end")
        VALUES ('retired','club','coach','Campagne personnalisée','2026','2026-01-01','2026-12-31');
      INSERT INTO "AthleteReplay"(id,"campaignId","athleteId",stories)
        VALUES ('retired-draft','retired','alice','[]');
      INSERT INTO "ReplayPublication"(id,"replayId",snapshot,"availableAt")
        VALUES ('retired-publication','retired-draft','[]',now()-interval '1 day');
    `);
    assert.equal(await access.getAthleteReplayAvailability("alice"), null);
    assert.equal((await access.getPublishedReplays("alice", "retired-publication")).length, 0);
    await viewActions.recordReplayView("retired-publication", 1);
    assert.deepEqual((await db.query('SELECT position FROM "ReplayView"')).rows, []);

    const period = { start: "2026-01-01", end: "2026-12-31" };
    await assert.rejects(actions.generateReplay2026("outside", period), /non autorisé/);
    const alice = await actions.generateReplay2026("alice", period);
    const leo = await actions.generateReplay2026("leo", period);
    assert.equal(await actions.generateReplay2026("alice", period), alice);

    const settings = (profile: "batisseur" | "cascadeur") => ({
      ...edition.defaultReplaySettings, exportEnabled: true, guardianConsent: true,
      dnaSettings: { profile },
      directionSettings: { family: "auto", joke: "{nombre} fois !" },
      results: [{ date: "2026-03-12", height: 1, points: 210, personalRecord: true }],
    });
    const legacy = settings("batisseur");
    await actions.updateReplay2026(alice, 0, {
      type: "settings", settings: { ...legacy, dnaSettings: { ...legacy.dnaSettings, phrase: "Phrase du coach", traits: ["Audace", "", ""] } },
    });
    await actions.updateReplay2026(leo, 0, { type: "settings", settings: settings("cascadeur") });
    const preview = await actions.previewReplay2026(alice);
    const other = await actions.previewReplay2026(leo);
    assert.deepEqual([preview.snapshot.firstName, other.snapshot.firstName], ["Alice", "Léo"]);
    assert.deepEqual([preview.snapshot.trainingMinutes, other.snapshot.trainingMinutes], [120, 75]);
    assert.equal(preview.snapshot.trainingTimeBasis, "planned");
    assert.equal(preview.snapshot.attendanceBasis, "group-and-individual");
    assert.deepEqual([preview.snapshot.attendanceDates, other.snapshot.attendanceDates], [["2026-02-18"], ["2026-03-15"]]);
    assert.deepEqual([preview.snapshot.settings.dnaSettings, other.snapshot.settings.dnaSettings], [{ profile: "batisseur" }, { profile: "cascadeur" }]);
    assert.deepEqual(preview.snapshot.progress?.scores, [4.5, 6]);
    assert.equal(preview.snapshot.groupDives, 49);
    assert.equal(preview.snapshot.repetitions[0].total, 18);
    assert.equal(other.snapshot.repetitions[0].height, 5);
    coach = "other";
    await assert.rejects(actions.previewReplay2026(alice), /non autorisé/);
    await assert.rejects(actions.updateReplay2026(alice, 1, { type: "refresh" }), /non autorisé/);
    coach = "coach";

    await actions.updateReplay2026(alice, 1, { type: "schedule", localTime: "2099-01-08T18:30" });
    const publication = (await db.query<{ id: string; utc: string }>(`
      SELECT id,to_char("availableAt" AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI') AS utc
      FROM "ReplayPublication" WHERE "replayId"=$1
    `, [alice])).rows[0];
    assert.equal(publication.utc, "2099-01-08 23:30");
    assert.equal((await access.getPublishedReplays("alice", publication.id)).length, 0);
    assert.equal((await access.getPublishedReplays("alice", null)).length, 0);
    const scheduled = await access.getAthleteReplayAvailability("alice");
    assert.equal(scheduled?.published, false);
    assert.equal(scheduled?.availableAt.toISOString(), "2099-01-08T23:30:00.000Z");
    assert.equal(await access.getAthleteReplayAvailability("leo"), null);
    await viewActions.recordReplayView(publication.id, 1);
    assert.deepEqual((await db.query('SELECT position FROM "ReplayView"')).rows, []);
    await assert.rejects(actions.updateReplay2026(alice, 2, { type: "refresh" }), /Annule/);

    await db.exec(`UPDATE "AthleteDiveRepetition" SET "repetitionsCompleted"=50 WHERE "athleteId"='alice' AND timestamp>'2026-02-01'`);
    await actions.updateReplay2026(alice, 2, { type: "reschedule", localTime: "2099-07-08T18:30" });
    assert.equal((await access.getAthleteReplayAvailability("alice"))?.availableAt.toISOString(), "2099-07-08T22:30:00.000Z");
    assert.deepEqual((await actions.previewReplay2026(alice)).snapshot, preview.snapshot);
    await actions.updateReplay2026(alice, 3, { type: "cancel" });
    assert.equal(await access.getAthleteReplayAvailability("alice"), null);
    assert.equal((await access.getPublishedReplays("alice", publication.id)).length, 0);
    // Reopen a draft written before the calculation changed.
    await db.query(`UPDATE "AthleteReplay" SET stories=jsonb_set(stories-'attendanceBasis','{trainingMinutes}','3135') WHERE id=$1`, [alice]);
    await db.exec(`
      UPDATE "TrainingSession" SET duration=135 WHERE id='a';
      INSERT INTO "TrainingSession"(id,date,status,duration)
        SELECT 'late-'||i,'2026-06-01'::timestamp+i*interval '1 day','COMPLETED',125 FROM generate_series(1,24) i;
      INSERT INTO "AthleteSessionCompletion"
        SELECT 'alice',id,date,'2026-12-01','COMPLETED' FROM "TrainingSession" WHERE id LIKE 'late-%';
      INSERT INTO "TrainingSession"(id,date,status,duration,"weekId")
        SELECT 'group-'||i,'2026-10-01'::timestamp+i*interval '1 day','COMPLETED',120,'group-week' FROM generate_series(1,11) i;
      UPDATE "TrainingSession" SET "weekId"='group-week' WHERE id='a';
      INSERT INTO "PlanningEvent" VALUES ('solo-alice',120,'alice'),('solo-leo',140,'leo');
      INSERT INTO "TrainingSession"(id,date,status,duration,"planningEventId","weekId") VALUES
        ('solo','2026-07-15','COMPLETED',90,'solo-alice','outside-week'),
        ('assigned','2026-07-16','COMPLETED',120,NULL,'outside-week'),
        ('other-person','2026-10-17','COMPLETED',140,'solo-leo','group-week'),
        ('group-absence','2026-10-18','COMPLETED',130,NULL,'group-week'),
        ('group-skipped','2026-10-19','COMPLETED',130,NULL,'group-week'),
        ('group-ready','2026-10-20','READY',150,NULL,'group-week'),
        ('out-of-club','2026-10-21','COMPLETED',150,NULL,'other-club-week'),
        ('group-cancelled','2026-10-22','CANCELLED',150,NULL,'group-week'),
        ('out-of-season','2026-09-08','COMPLETED',150,NULL,'group-week'),
        ('out-of-period','2027-01-15','COMPLETED',150,NULL,'group-week');
      INSERT INTO "TrainingSession"(id,date,status,duration,"weekId",title)
        VALUES ('legacy','2026-09-14','COMPLETED',130,'group-week','entrainement 14 sept');
      INSERT INTO "SessionBlock" VALUES ('assigned-1','assigned'),('assigned-2','assigned');
      INSERT INTO "SessionBlockAssignment" VALUES ('assigned-1','alice'),('assigned-2','alice');
      INSERT INTO "AthleteSessionAbsence" VALUES ('alice','group-absence');
      INSERT INTO "AthleteSessionCompletion" VALUES ('alice','group-skipped',NULL,NULL,'SKIPPED');
    `);
    await assert.rejects(actions.updateReplay2026(alice, 4, { type: "schedule", localTime: "2099-07-08T18:30" }), /Actualise les données/);
    await actions.updateReplay2026(alice, 4, { type: "refresh" });
    const refreshed = (await actions.previewReplay2026(alice)).snapshot;
    assert.equal(refreshed.repetitions[0].total, 50);
    assert.equal(refreshed.completedSessions, 38);
    assert.equal(refreshed.attendanceDates.length, 38);
    assert.equal(refreshed.trainingMinutes, 4695);
    assert.equal(refreshed.trainingTimeBasis, "planned");
    assert.equal(refreshed.attendanceBasis, "group-and-individual");
    assert.deepEqual(refreshed.settings, preview.snapshot.settings);
    await assert.rejects(actions.updateReplay2026(alice, 4, { type: "schedule", localTime: "2099-07-08T18:30" }), /modifié ailleurs/);
    await actions.updateReplay2026(alice, 5, { type: "schedule", localTime: "2099-07-08T18:30" });
    await db.exec(`UPDATE "ReplayPublication" SET "availableAt"=now() WHERE "withdrawnAt" IS NULL`);
    const listed = await access.getPublishedReplays("alice", null);
    assert.equal(listed.length, 1);
    assert.equal((await access.getAthleteReplayAvailability("alice"))?.published, true);
    const [published] = listed;
    assert.equal(edition.replay2026Schema.parse(published.snapshot).repetitions[0].total, 50);
    assert.equal((await access.getPublishedReplays("alice", published.id)).length, 1);
    assert.equal((await access.getPublishedReplays("leo", published.id)).length, 0);
    athlete = "leo";
    await viewActions.recordReplayView(published.id, 4);
    assert.equal((await access.getPublishedReplays("alice", published.id))[0].position, null);
    athlete = "alice";
    await viewActions.recordReplayView(published.id, 3);
    assert.equal((await access.getPublishedReplays("alice", published.id))[0].position, 3);
    await assert.rejects(actions.updateReplay2026(alice, 6, { type: "cancel" }), /déjà publié/);
  } finally {
    await db.close();
  }
});
