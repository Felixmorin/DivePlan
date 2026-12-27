import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import * as contracts from "./annual-plan/contracts";
import * as sources from "./annual-plan/sources";

const sql = (file: string) => readFileSync(file, "utf8");
const migration = sql("db/migrations/0036_annual_plan.sql");
const fixture = `
  INSERT INTO "Club"(id,name) VALUES ('club','Club'),('other','Other');
  INSERT INTO "User"(id,"firstName","lastName",email,role,"clubId")
    SELECT id,id,id,id||'@example.test',role::"UserRole",club FROM (VALUES
      ('uc','COACH','club'),('uc2','COACH','club'),('ux','COACH','other'),
      ('ua','ATHLETE','club'),('ub','ATHLETE','club'),('uz','ATHLETE','other')) t(id,role,club);
  INSERT INTO "Coach"(id,"userId","clubId") VALUES ('c','uc','club'),('c2','uc2','club'),('x','ux','other');
  INSERT INTO "TrainingGroup"(id,name,"coachId","clubId")
    VALUES ('g','G','c','club'),('g2','G2','c2','club'),('foreign','Foreign','x','other');
  INSERT INTO "Athlete"(id,"userId","clubId","groupId","birthDate",level)
    VALUES ('a','ua','club','g','2010-01-01','A'),('b','ub','club','g','2010-01-01','B'),
           ('z','uz','other','foreign','2010-01-01','Z');
  INSERT INTO "TrainingWeek"(id,"clubId","groupId","startDate",title)
    VALUES ('w','club','g','2026-12-28','Week'),('wx','other','foreign','2026-12-28','Week');
  INSERT INTO "PlanningEvent"(id,"clubId","groupId","athleteId",type,title,"startsAt") VALUES
    ('evt','club','g',NULL,'TRAINING_SCHEDULE','Schedule','2027-01-01 01:00'),
    ('meet','club','g',NULL,'COMPETITION','Meet','2027-01-07 12:00'),
    ('personal','club',NULL,'b','COMPETITION','Meet','2027-01-07 12:00'),
    ('bad','other','foreign',NULL,'COMPETITION','Meet','2027-01-07 12:00');
  INSERT INTO "TrainingSession"(id,date,title,duration,"weekId","coachId",status,"planningEventId") VALUES
    ('s','2027-01-01 01:00','Session',60,'w','c','COMPLETED','evt'),
    ('sx','2027-01-01 01:00','Session',60,'wx','x','COMPLETED',NULL);
  INSERT INTO "SessionBlock"(id,"sessionId",type,title,duration,position) VALUES
    ('one','s','POOL','Pool',30,1),('two','s','POOL','Pool',30,2);
  INSERT INTO "SessionBlockAssignment"(id,"sessionBlockId","athleteId") VALUES ('1','one','a'),('2','two','a');
  INSERT INTO "AthleteSessionCompletion" ("athleteId","sessionId",status) VALUES ('a','s','COMPLETED');
  INSERT INTO "AthleteCompetitionDiveEvaluation"(id,"athleteId","sessionId","competitionDiveId","diveCode",height,rating)
    VALUES ('eval','a','s','d','101A','ONE_METER',3),('otherEval','b',NULL,'d','101A','ONE_METER',3);
`;

const model: contracts.Sections = {
  structure: { name: "Hiver", start: "2026-12-30", end: "2027-01-12", weekStartsOn: 1,
    blocks: [{ id: "block", name: "Base", start: "2026-12-30", end: "2027-01-10",
      phases: [{ id: "phase", name: "Libre", start: "2027-01-01", end: "2027-01-06" }] }] },
  volumes: [{ week: "2027-01-04", volume: 50 }], strength: [], competitions: ["meet"],
  slots: [{ id: "p", date: "2026-12-31", time: "20:00", position: "P1", duration: 60,
    content: "Eau", volume: 0, planningEventId: "evt" }], commonGoals: []
};
const goal: contracts.Goals[number] = {
  id: "goal", category: "TECHNICAL", title: "Entrées", baseline: 0, target: 3, unit: "points",
  status: "ACHIEVED", evidence: "Vidéo", due: "2027-01-08", blockId: "block", week: "2027-01-04", evaluationId: "eval"
};
const fresh = () => ({ groupId: "g", planId: randomUUID(), requestId: randomUUID() });

test("civil weeks include partial boundaries, leap day and DST, without a fixed season length", () => {
  const weeks = (start: string, end: string) => contracts.seasonWeeks({ ...model.structure, start, end });
  assert.equal(weeks("2028-02-29", "2028-02-29").length, 1);
  assert.equal(weeks("2028-01-01", "2028-12-31").length, 53);
  assert.equal(weeks("2026-12-30", "2027-01-12")[2].start, "2027-01-11");
  assert.throws(() => weeks("2027-01-01", "2026-12-31"));
  const bad = structuredClone(model);
  bad.structure.blocks[0].phases[0].end = "2027-01-11";
  assert.throws(() => contracts.validate(bad, [], bad.structure.start));
  assert.throws(() => contracts.sections.parse({ ...model, slots: [{ ...model.slots[0], date: "2027-03-14", time: "02:30" }] }));
});

test("annual plans on a populated disposable database", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  // Only the relevant historical DDL, on a brand new in-memory database.
  for (const dir of ["20260825120000_init", "20260902210000_planning_events",
    "20260911170000_link_sessions_to_planning_events", "20260923150000_athlete_session_absences",
    "20260928120000_competition_dive_confidence", "20261013160000_cancel_training_sessions",
    "20261021130000_remove_training_session_focus"]) {
    await db.exec(sql("prisma/migrations/" + dir + "/migration.sql"));
  }
  await db.exec(sql("db/migrations/0006_admin_coach_access.sql"));
  await db.exec(fixture);
  const existing = async () => (await db.query(`SELECT s.*,c.status AS completion,e.title AS event
    FROM "TrainingSession" s JOIN "AthleteSessionCompletion" c ON c."sessionId"=s.id
    JOIN "PlanningEvent" e ON s."planningEventId"=e.id`)).rows;
  const before = await existing();
  await db.exec("BEGIN;" + migration + "\nROLLBACK;");
  assert.equal((await db.query<{ id: string | null }>(`SELECT to_regclass('"AnnualPlan"') AS id`)).rows[0].id, null);
  await db.exec("BEGIN;" + migration + "\nCOMMIT;");
  assert.deepEqual(await existing(), before);

  let principal = { clubId: "club", coach: { id: "c" }, user: { id: "uc" } };
  let full = true;
  const modules: Record<string, unknown> = {
    "server-only": {}, "node:crypto": { createHash }, "./contracts": contracts, "./sources": sources,
    "@/lib/db": { withTransaction: db.transaction.bind(db) },
    "@/lib/current-user": { requireFullAccessCoach: async () => {
      if (!full) throw new Error("FORBIDDEN");
      return principal;
    } }
  };
  const api = {} as typeof import("./annual-plan/service");
  runInNewContext(ts.transpileModule(sql("src/lib/annual-plan/service.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { Buffer, Date, Error, exports: api, require: (name: string) => modules[name] });
  const { mutateAnnualPlan: save, previewAnnualPublication: preview, readAnnualPlan: read } = api;
  const group = { groupId: "g", planId: randomUUID() };
  const a = { ...group, planId: randomUUID() }, b = { ...group, planId: randomUUID() };
  const publish = { ...group, action: "publish", requestId: randomUUID(), expected: 0, sections: model,
    add: [{ planId: a.planId, athleteId: "a", effectiveFrom: model.structure.start },
      { planId: b.planId, athleteId: "b", effectiveFrom: "2027-01-04" }] };
  const confirmed = async (p: unknown) => (await preview(p)).confirmation;
  const first = { ...publish, confirmation: await confirmed(publish) };
  const receipts = await Promise.all([save(first), save(first)]);
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal((await read(a)).templateRevision, 1);

  await t.test("late enrolment, source reconciliation, individual overrides and stale preview", async () => {
    const initial = await read(a);
    assert.equal(initial.matches.length, 1);
    assert.equal(initial.matches[0].state, "COMPLETED");
    assert.equal(initial.data.slots[0].volume, 0);
    assert.equal((await read(b)).matches.length, 0);
    const update = { ...publish, expected: 1, requestId: randomUUID(), add: [],
      sections: { ...model, volumes: [{ week: "2027-01-04", volume: 75 }], strength: [{ week: "2027-01-04", focus: "Force" }] } };
    const stale = await confirmed(update);
    const edit = { ...a, action: "edit", expected: 1, requestId: randomUUID(), goals: [goal],
      changes: { volumes: { mode: "CUSTOM", value: [] } } };
    await save(edit);
    await assert.rejects(save({ ...edit, goals: [] }), /Conflit/);
    await assert.rejects(save({ ...update, confirmation: stale }), /Conflit/);
    const next = await preview(update);
    assert.equal(next.impacts.find(i => i.athleteId === "a")?.custom[0], "volumes");
    await save({ ...update, confirmation: next.confirmation });
    const now = await read(a);
    assert.equal(now.modes.volumes, "CUSTOM");
    assert.equal(now.data.volumes.length, 0);
    assert.equal(now.goals[0].evaluationId, "eval");
    assert.equal(now.data.strength[0].focus, "Force");
    assert.equal((await read(b)).goals.length, 0);
    assert.equal((await read(b)).data.volumes[0].volume, 75);
    assert.equal((await read({ ...a, revision: 1 })).data.volumes[0].volume, 50);
    assert.equal((await read({ ...a, revision: 2 })).templateRevision, 1);
    await save({ ...a, action: "edit", expected: 3, requestId: randomUUID(), changes: { volumes: { mode: "INHERITED" } } });
    assert.equal((await read(a)).modes.volumes, "INHERITED");
    assert.equal((await read(a)).data.volumes[0].volume, 75);
  });

  await t.test("conflicting collective change is atomic, old revisions cannot be rewritten", async () => {
    const update = { ...publish, expected: 2, requestId: randomUUID(), add: [],
      sections: { ...model, structure: { ...model.structure, blocks: [] } } };
    const p = await preview(update);
    assert.ok(p.impacts.some(i => i.problem));
    await assert.rejects(save({ ...update, confirmation: p.confirmation }), /Conflit/);
    assert.equal((await read(group)).revision, 2);
    assert.equal((await read(b)).revision, 2);
    await assert.rejects(db.exec('DELETE FROM "AnnualPlanRevision"'), /append-only/);
    await assert.rejects(db.exec('UPDATE "AnnualPlanRevision" SET goals=goals'), /append-only/);
  });

  await t.test("two competing edits, explicit detachment, independent copy", async () => {
    const detach = { ...a, action: "detach", expected: 4, requestId: randomUUID() };
    const race = await Promise.allSettled([save(detach), save({ ...detach, requestId: randomUUID() })]);
    assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
    assert.match(race.find(r => r.status === "rejected")!.reason.message, /Conflit/);
    assert.equal((await read(a)).templateId, null);
    assert.equal((await read(a)).goals.length, 1);
    assert.equal((await read({ ...a, revision: 4 })).templateRevision, 2);
    const copy = { ...fresh(), action: "copy", source: { ...a, revision: 5 }, athleteId: "b" };
    await save(copy);
    const independent = await read({ groupId: "g", planId: copy.planId });
    assert.equal(independent.goals.length, 0);
    assert.equal(independent.matches[0].state, "UNLINKED");
    assert.equal(independent.templateId, null);
    const provenance = await db.query<{ copiedFromId: string; copiedFromRevision: number }>(
      'SELECT "copiedFromId","copiedFromRevision" FROM "AnnualPlanRevision" WHERE "planId"=$1', [copy.planId]);
    assert.deepEqual(provenance.rows, [{ copiedFromId: a.planId, copiedFromRevision: 5 }]);
  });

  await t.test("a failed batch rolls back the template head and every follower", async () => {
    const duplicatePlan = { ...publish, requestId: randomUUID(), expected: 2, add: [publish.add[0]] };
    await assert.rejects(save({ ...duplicatePlan, confirmation: await confirmed(duplicatePlan) }), /Conflit/);
    assert.equal((await read(group)).revision, 2);
    assert.equal((await read(b)).revision, 2);
    const updated = { ...duplicatePlan, add: [{ ...publish.add[0], planId: randomUUID(), effectiveFrom: "2027-01-09" }] };
    await save({ ...updated, confirmation: await confirmed(updated) });
    const late = await read({ planId: updated.add[0].planId, groupId: "g" });
    assert.equal(late.revision, 1);
    assert.equal(late.templateRevision, 3);
    assert.equal(late.data.competitions.length, 0);
    assert.equal((await read(a)).revision, 5);
    assert.equal((await read(b)).revision, 3);
  });

  await t.test("explicit overrides including empty and zero remain independent per section", async () => {
    const custom = { ...b, action: "edit", requestId: randomUUID(), expected: 3, changes: {
      structure: { mode: "CUSTOM", value: { ...model.structure, name: "Individuel" } },
      slots: { mode: "CUSTOM", value: [] }, competitions: { mode: "CUSTOM", value: [] },
      volumes: { mode: "CUSTOM", value: [{ week: "2027-01-04", volume: 0 }] },
      strength: { mode: "CUSTOM", value: [{ week: "2027-01-04", focus: "Mobilité" }] }
    }};
    await save(custom);
    const change = { ...publish, expected: 3, requestId: randomUUID(), add: [] };
    await save({ ...change, confirmation: await confirmed(change) });
    const adjusted = await read(b);
    assert.equal(adjusted.templateRevision, 4);
    assert.equal(adjusted.data.structure.name, "Individuel");
    assert.equal(adjusted.data.volumes[0].volume, 0);
    assert.equal(adjusted.data.competitions.length, 0);
    assert.equal(adjusted.data.strength[0].focus, "Mobilité");
    assert.equal(adjusted.modes.slots, "CUSTOM");
    assert.equal((await save(first)).revision, 1);
    assert.equal((await read(group)).revision, 4);
  });

  await t.test("moving the template start respects custom dates and does not backdate enrolment", async () => {
    const shifted = { ...publish, expected: 4, requestId: randomUUID(), add: [],
      sections: { ...model, structure: { ...model.structure, start: "2027-01-10", blocks: [] },
        competitions: [], volumes: [], slots: [] } };
    const plan = await preview(shifted);
    const enrolled = plan.impacts.find(i => i.athleteId === "a")!;
    assert.equal(enrolled.effectiveFrom, "2027-01-10");
    await save({ ...shifted, confirmation: plan.confirmation });
    assert.equal((await read(b)).data.structure.start, model.structure.start);
    const back = { ...publish, expected: 5, requestId: randomUUID(), add: [] };
    await save({ ...back, confirmation: await confirmed(back) });
    const current = await read({ groupId: "g", planId: enrolled.planId });
    assert.equal(current.effectiveFrom, "2027-01-10");
    assert.equal(current.matches.length, 0);
  });

  await t.test("coach guard, membership, club, principal, event, session and evaluation IDs", async () => {
    const create = { ...fresh(), action: "create", athleteId: "a", sections: model, goals: [] };
    full = false;
    await assert.rejects(save(create), /FORBIDDEN/);
    await assert.rejects(read(a), /FORBIDDEN/);
    full = true;
    const coach = principal;
    principal = { ...coach, user: { id: "ua" } };
    await assert.rejects(read(a), /inaccessible/);
    principal = { clubId: "other", user: { id: "ux" }, coach: { id: "x" } };
    await assert.rejects(read({ ...a, groupId: "foreign" }), /inaccessible/);
    await assert.rejects(save({ ...create, groupId: "foreign" }), /inaccessible/);
    principal = coach;
    await assert.rejects(read({ ...a, groupId: "g2" }), /inaccessible/);
    await assert.rejects(save({ ...create, athleteId: "z" }), /inaccessible/);
    await assert.rejects(save({ ...create, clubId: "other" }));
    await assert.rejects(save({ ...create, goals: [{ ...goal, evaluationId: "otherEval" }] }), /inaccessible/);
    for (const id of ["personal", "bad", "missing"]) {
      await assert.rejects(save({ ...create, sections: { ...model, competitions: [id] } }), /inaccessible/);
    }
    const direct = { ...model.slots[0], planningEventId: undefined, sessionId: "s", position: "P2", id: "q" };
    await assert.rejects(save({ ...create, athleteId: "b", sections: { ...model, slots: [direct] } }), /inaccessible/);
    await assert.rejects(save({ ...create, sections: { ...model, slots: [{ ...direct, sessionId: "sx" }] } }), /inaccessible/);
    await assert.rejects(save({ ...create, sections: { ...model, slots: [...model.slots, direct] } }), /inaccessible/);
    await save({ ...create, sections: { ...model, slots: [direct] } });
    await db.exec(`INSERT INTO "AthleteSessionAbsence" ("athleteId","sessionId") VALUES ('a','s')`);
    assert.equal((await read(a)).matches[0].state, "ABSENT");
    await db.exec(`UPDATE "User" SET "accessEnabled"=false WHERE id='uc'`);
    await assert.rejects(read(a), /inaccessible/);
    await db.exec(`UPDATE "User" SET "accessEnabled"=true WHERE id='uc'`);
    await db.exec(`UPDATE "Athlete" SET "groupId"='g2' WHERE id='a'`);
    await assert.rejects(read(a), /inaccessible/);
    await assert.rejects(save({ ...create, sections: { ...model, slots: [direct] } }), /inaccessible/);
  });
  assert.deepEqual(await existing(), before);
});
