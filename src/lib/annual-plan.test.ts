import { rectangle, patchLevels, importRows, weekRange, startingSkills } from "../components/coach/block-edit";
import type { Skill } from "../components/coach/annual-block";
import { compareStages, progress, type Target } from "./annual-plan/development";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import { compareLoad, loadSummary, periodHistory } from "./annual-plan/load";
import { trainingHistory, summarizeHistory, weeklyVolume } from "./annual-plan/weekly-volume";
import { breakdown } from "./annual-plan/season";
import * as preparationTools from "./annual-plan/preparation";
import * as contracts from "./annual-plan/contracts";
import { classifyVolume, suggestedVolumes, daysOf } from "./annual-plan/week";
import { defaultReplaySettings, replayEdition } from "./replay/edition-2026";
import { awarded, competitionCommand, parseSheet, roundTotal, sameList, reached, sumPoints, targetPoints } from "./annual-plan/competition";
import * as sources from "./annual-plan/sources";

const sql = (file: string) => readFileSync(file, "utf8");
import { slotKey } from "./annual-plan/constraints";

const migration = sql("db/migrations/0036_annual_plan.sql") + sql("db/migrations/0037_annual_plan_constraints.sql") + sql("db/migrations/0038_annual_competitions.sql") + sql("db/migrations/0039_annual_plan_deletion.sql") + sql("db/migrations/0040_annual_publication.sql") + sql("db/migrations/0041_planning_competition_type.sql") + sql("db/migrations/0042_development.sql");

test("Bloc · une sélection inversée regroupe les semaines partielles et distingue zéro de l’effacement", () => {
  const columns = [{number:4,weekStart:"2026-12-30"},{number:5,weekStart:"2027-01-04"}];
  const rows:Skill[] = ["a","b"].map(id => ({id,label:id,area:"technical",levels:[{week:"2026-12-21",value:3}]}));
  const cells = rectangle({id:"b",number:5},{id:"a",number:4},rows,columns);
  assert.equal(cells.length,4);
  const batch = patchLevels(rows,columns,cells.map(c => ({...c,value:0})));
  assert.deepEqual(batch[0].levels.map(l => l.value),[3,0,0]);
  assert.equal(rows[0].levels.length,1);
  const erased = patchLevels(batch,columns,[cells[1],cells[2]]);
  assert.deepEqual(erased.map(r => r.levels.at(-1)?.week),["2026-12-30","2027-01-04"]);
  assert.throws(() => patchLevels(batch,columns,[cells[0],{id:"b",number:6,value:1}]));
  assert.equal(batch[1].levels.length,3);
});

test("Bloc · copie protégée, répétable, dates relatives et conservation des personnalisations", () => {
  const from = ["2026-09-07","2026-09-14","2026-09-21"];
  const to = ["2026-10-12","2026-10-19"];
  const source:Skill[] = [{id:"a",axisId:"axis",area:"physical",levels:from.map((week,i) => ({week,value:3-i}))}];
  const rows:Skill[] = [{id:"local",axisId:"axis",label:"Force",hidden:true,area:"physical",levels:[{week:to[0],value:0}]}];
  const safe = importRows(rows,source,from,to,false);
  assert.equal(safe.added,0);
  assert.equal(safe.conflicts,1);
  assert.equal(safe.changed,1);
  assert.deepEqual(safe.next[0],{...rows[0],levels:[...rows[0].levels,{week:to[1],value:2}]});
  assert.equal(importRows(safe.next,source,from,to,false).changed,0);
  assert.deepEqual(importRows(rows,source,from,to,true).next[0].levels.map(l => l.value),[3,2]);
  assert.deepEqual(importRows([],source,from,[],false).next[0].levels,[]);
  assert.equal(rows[0].levels[0].value,0);
});

test("Bloc · semaine civile et axes associés sans duplication", () => {
  assert.deepEqual(weekRange("2027-01-01",1),{start:"2026-12-28",end:"2027-01-03"});
  assert.deepEqual(weekRange("2027-01-03",0),{start:"2027-01-03",end:"2027-01-09"});
  const block = {id:"b",name:"Base",start:"2026-12-30",end:"2027-01-10",phases:[],goalIds:["g"]};
  const axes = [{id:"a",name:"Force",kind:"physical" as const,goalIds:["g"],cells:[]}];
  assert.equal(startingSkills({axes},block)[0].axisId,"a");
  assert.deepEqual(startingSkills({axes},{...block,capabilities:[]}),[]);
});

test("points, cibles, listes différentes et scores inconnus", () => {
  const dives = parseSheet("1;101a;1,4;6;\n2;101A;1;0;0");
  assert.equal(targetPoints(dives[0],3),25.2);
  assert.equal(targetPoints(dives[0],null),null);
  assert.equal(targetPoints(dives[1],3),0);
  assert.equal(awarded(parseSheet("1;101A;1.4;6;;18")[0]),25.2);
  assert.equal(awarded(parseSheet("1;101A;1.4;6;0;18")[0]),0);
  assert.equal(awarded(parseSheet("1;101A;1.4;6;")[0]),null);
  assert.equal(awarded(parseSheet("1;101A;;6;;18")[0]),null);
  assert.equal(sumPoints([0,0]),0);
  assert.equal(sumPoints([10,null]),null);
  assert.equal(sumPoints([]),null);
  assert.equal(reached(0,0),true);
  assert.equal(reached(null,0),null);
  assert.equal(sameList(dives,dives.slice(1)),false);
  assert.equal(sameList(dives,[...dives].reverse()),false);
  for (const input of ["1;101A;1;6;0\n1;101A;2;5;2","0;101A;1;8;0","1;101A;0;6;","1;101A;2;11;2","1;;2;8;1","1;101A;2;5;-2"]) {
    assert.throws(() => parseSheet(input));
  }
  assert.equal(competitionCommand.safeParse({ confirmed: false }).success,false);
});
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
test("development uses comparable baselines and only reached milestones", () => {
  assert.equal(progress({...goal,baseline:10,target:6},8),50);
  assert.equal(progress({...goal,baseline:10,target:6},11),-25);
  assert.equal(progress({...goal,baseline:0,target:10},12),120);
  assert.equal(progress({...goal,baseline:0,target:0},0),null);
  assert.equal(progress({...goal,measureMode:"maintain"},1),null);
  assert.equal(progress({...goal,measureMode:"quality"},1),null);
  assert.equal(progress({...goal,baseline:null},0),null);
  assert.equal(progress(goal,null),null);
  const blocks = model.structure.blocks;
  const target:Target = {
    dive:{ code:"101A",height:"ONE_METER",platform:null }, target:4,priority:"A",notes:"",criterion:"",
    milestones:[{ blockId:"block",stage:3,criterion:"" }], meets:[]
  };
  const deadline = blocks[0].end;
  assert.equal(compareStages(target,blocks,2,"2027-01-03").gap,"À surveiller");
  assert.equal(compareStages(target,blocks,2,deadline).gap,"En retard");
  assert.equal(compareStages(target,blocks,3,deadline).gap,"Conforme");
  assert.equal(compareStages(target,blocks,4,deadline).gap,"En avance");
  assert.equal(compareStages(target,blocks,undefined,deadline).gap,"Non évalué");
  assert.equal(compareStages(target,[],2,deadline).gap,"Non planifié");
  const moved = [{ ...blocks[0], end:"2027-01-11" }];
  assert.equal(compareStages(target,moved,2,deadline).due,undefined);
  assert.equal(compareStages(target,moved,2,deadline).next?.date,"2027-01-11");
  const regression = {...target,deadline:"2027-01-11",target:1};
  assert.equal(compareStages(regression,blocks,1,"2027-01-12").gap,"Conforme");
});

const fresh = () => ({ groupId: "g", planId: randomUUID(), requestId: randomUUID() });

test("weekly proposals keep explicit zeros, partial dates and unknown targets", () => {
  const s = {...model.slots[0], volume:null, duration:90, dryland:30};
  assert.deepEqual(suggestedVolumes([s,{...s,duration:60},{...s,volume:0}],90),[60,30,0]);
  assert.deepEqual(suggestedVolumes([s],null),[null]);
  assert.equal(classifyVolume(s),"—");
  assert.equal(classifyVolume({...s,volume:41},{...s,volume:40}),"élevé");
  assert.deepEqual(daysOf({number:1,start:"2026-12-30",end:"2027-01-02"},"2027-01-01"),["2027-01-01","2027-01-02"]);
  assert.equal(contracts.sections.shape.slots.element.safeParse({...s,dryland:91}).success,false);
});

test("weekly volume respects partial dates, baseline, missing results, group counts and future weeks", () => {
  const first = model.slots[0];
  const second = { ...first,id:"later",date:"2027-01-04",volume:null };
  const data = { ...model,slots:[first,second],volumes:[] };
  const weeks = contracts.seasonWeeks(data.structure);
  const plan = {
    data,weeks,effectiveFrom:"2026-12-31",
    matches:[{state:"COMPLETED",sessionId:"s"},{state:"COMPLETED",sessionId:"later"}]
  };
  const fact = {
    id:"s", date:first.date, minutes:75, people:3, done:2, absent:0, pool:2, dryland:0,
    dives:12, recorded:2, complete:2, responses:0, points:0, test:false, coveredDives:12
  };
  const adjusted = [{ ...first,duration:30 },second];
  const [one,two,three] = weeklyVolume(plan,model,adjusted,[fact,{...fact,id:"later",date:second.date}],"2027-01-01");
  const recorded = [
    { date:first.date,id:"s",minutes:75,dives:12,absences:0,partial:false },
    { date:first.date,id:"extra",minutes:45,dives:10,absences:0,partial:true },
    { date:first.date,id:null,minutes:0,dives:4,absences:0,partial:false },
    { date:"2026-12-30",id:"before",minutes:60,dives:100,absences:0,partial:false }
  ];
  const [combined] = weeklyVolume(plan,model,adjusted,[fact],"2027-01-01",recorded);
  const groupPlan = { ...plan,data:{ ...data,volumes:model.volumes } };
  const [groupWeek,targetWeek] = weeklyVolume(groupPlan,model,[
    { ...first,volume:40 },second
  ],[fact],"2027-01-01",recorded,5);
  const initialData = {...model,slots:[{...first,volume:60}]};
  const [assigned] = weeklyVolume(groupPlan,initialData,[{...first,volume:40}],[{
    ...fact,roster:["a","b"]
  }],"2027-01-01",recorded,5);
  assert.equal(assigned.initial.dives,120);
  assert.equal(assigned.current.dives,80);
  assert.equal(assigned.actual.dives,26);
  const session={...first,volume:40};
  const collectiveRules=new Map([[slotKey(session),new Map([["a",25],["c",100]])]]);
  const [groupChange]=weeklyVolume({...groupPlan,data:{...groupPlan.data,slots:[session]}},initialData,[session],
    [{...fact,roster:["a","b"]}],"2027-01-01",recorded,5,new Map(),{collectiveRules});
  assert.equal(groupChange.initial.dives,120);
  assert.equal(groupChange.current.dives,70);
  assert.equal(groupChange.actual.dives,26);
  const [linkedVolume]=weeklyVolume({...groupPlan,data:{...groupPlan.data,slots:[session]}},initialData,[session],[fact],"2027-01-01",recorded,5,
    new Map([["s",{date:first.date,dives:150,byAthlete:new Map([["a",100],["b",50]])}]]),{collectiveRules});
  assert.equal(linkedVolume.current.dives,125);
  assert.equal(linkedVolume.actual.dives,26);
  assert.equal(groupWeek.current.dives,120);
  assert.equal(groupWeek.actual.dives,26);
  assert.equal(groupWeek.actual.sessions,2);
  assert.equal(targetWeek.current.dives,250);
  assert.equal(targetWeek.actual.dives,null);
  const [personal] = weeklyVolume(groupPlan,model,[{ ...first,volume:40 }],[],"2027-01-01",[
    { ...recorded[0],dives:7 }
  ]);
  assert.equal(personal.current.dives,40);
  assert.equal(personal.actual.dives,7);
  assert.deepEqual(combined.actual,{ sessions:2,hours:2,dives:26 });
  const [manual] = weeklyVolume(plan,model,adjusted,[],"2027-01-01",[recorded[2]]);
  assert.deepEqual(manual.actual,{ sessions:null,hours:null,dives:4 });
  const [zero] = weeklyVolume(plan,model,adjusted,[],"2027-01-01",[
    { ...recorded[0],dives:0 },
    { ...recorded[1],date:"2027-01-02" },
    { ...recorded[1],date:second.date }
  ]);
  assert.equal(zero.actual.dives,0);
  assert.equal(zero.actual.sessions,1);
  const [missed] = weeklyVolume(plan,model,adjusted,[],"2027-01-01",[
    { ...recorded[2],dives:null,absences:1 }
  ]);
  assert.equal(missed.actual.sessions,0);
  assert.ok(missed.reasons.includes("Absence"));
  assert.equal(missed.actual.dives,null);
  const [,future] = weeklyVolume(plan,model,adjusted,[],"2027-01-01",[
    { ...recorded[0],date:second.date }
  ]);
  assert.equal(future.actual.sessions,null);
  assert.equal(future.actual.dives,null);
  assert.equal(future.current.dives,null);
  assert.equal(future.initial.dives,50);
  assert.equal(compareLoad(one,"2027-01-01").status,"En cours");
  assert.equal(compareLoad(one,"2027-01-01").delta,null);
  assert.equal(compareLoad(two,"2027-01-01").status,"À venir");
  assert.equal(compareLoad(one,"2027-01-05").status,"Données partielles");
  assert.equal(compareLoad(three,"2027-01-30").status,"Données indisponibles");
  assert.equal(compareLoad({...one,current:{...one.current,dives:0}},"2027-01-05").rate,null);
  const summary = loadSummary([groupWeek,targetWeek],"2027-01-05");
  assert.equal(summary.finished.length,1);
  assert.equal(summary.adjusted,120);
  assert.equal(summary.actual,26);
  assert.equal(summary.rate,26/120);
  assert.equal(summary.sessions,2);
  assert.equal(loadSummary([one,two,three],"2027-01-01").actual,null);
  assert.equal(loadSummary([one,two],"2027-01-30").rate,null);
  assert.equal(loadSummary([zero],"2027-01-05").actual,0);
  assert.equal(periodHistory([combined],"2027-01-05").months[0].dives,26);
  assert.equal(periodHistory([two],"2027-01-05").months.length,0);
  const pool = new Map([["s",{date:first.date,dives:60}],["extra",{date:first.date,dives:15}]]);
  const [adapted] = weeklyVolume(plan,model,[{...first,volume:15},second],[fact],"2027-01-01",recorded,undefined,pool);
  assert.equal(adapted.initial.dives,first.volume);
  assert.equal(adapted.current.dives,30);
  assert.equal(adapted.current.sessions,2);
  assert.equal(adapted.sessionsList.length,2);
  assert.equal(adapted.actual.sessions,2);
  const [rest] = weeklyVolume(plan,model,[second],[fact],"2027-01-01",[],undefined,pool);
  assert.equal(rest.current.dives,15);
  assert.equal(rest.current.sessions,1);
  assert.equal(one.start,plan.effectiveFrom);
  assert.equal(one.initial.hours,1);
  assert.equal(one.current.hours,0.5);
  assert.equal(one.actual.hours,1.25);
  assert.equal(one.actual.sessions,1);
  assert.equal(one.actual.dives,12);
  assert.equal(one.partial,true);
  assert.equal(two.actual.hours,null);
  assert.equal(two.current.dives,null);
  assert.equal(three.current.sessions,null);
  assert.equal(three.actual.sessions,null);
  assert.equal(weeklyVolume(plan,model,[],[],"2027-01-01")[0].current.hours,0);
});

test("season deduplication counts a linked session only once and preserves separate unlinked slots", () => {
  const start = "2040-02-29";
  const pool = { date: start, pool: true, dryland: false, volume: 30, sourceId: "linked" };
  const meet = { id: "event", title: "Coupe", date: start, location: null };
  const structure = { ...model.structure, start, end: start, blocks: [] };
  const { annual } = breakdown({ ...model, structure }, {
    sessions: [pool, pool, { ...pool, sourceId: undefined }, { ...pool, sourceId: undefined }],
    meets: [meet, meet]
  }, contracts.seasonWeeks(structure), start);
  assert.equal(annual.days, 1);
  assert.equal(annual.pool, 3);
  assert.equal(annual.competitions, 1);
  assert.equal(annual.dives, 90);
});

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

test("season totals preserve partial volumes and split a shared week by date", () => {
  const structure = { ...model.structure, blocks: [
    { id: "one", name: "A", start: model.structure.start, end: "2027-01-05", phases: [] },
    { id: "two", name: "B", start: "2027-01-06", end: model.structure.end, phases: [] }
  ] };
  const sessions = [
    { date: "2027-01-05", pool: true, dryland: true, volume: 0 },
    { date: "2027-01-05", pool: true, dryland: false, volume: 10 },
    { date: "2027-01-06", pool: false, dryland: false, unknown: true, volume: null }
  ];
  const { annual, blocks } = breakdown({ ...model, structure }, { sessions, meets: [] },
    contracts.seasonWeeks(structure), structure.start);
  assert.equal(annual.days, 2);
  assert.equal(annual.unknown, 1);
  assert.equal(annual.dives, null);
  assert.equal(blocks[0].dives, 10);
  assert.equal(blocks[0].pool, 2);
  assert.equal(blocks[0].dryland, 1);
  assert.deepEqual(blocks[0].weeks, [1, 2]);
  assert.deepEqual(blocks[1].weeks, [2, 3]);
  assert.equal(blocks[1].days, 1);
});

test("annual plans on a populated disposable database", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  // Only the relevant historical DDL, on a brand new in-memory database.
  for (const dir of ["20260825120000_init", "20260826190000_session_log_scope", "20260902120000_session_completion_feedback",
    "20260923130000_athlete_dive_family_override", "20261002120000_actual_dive_corrections",
    "20261005130000_actual_dive_name_corrections", "20260902210000_planning_events",
    "20260911170000_link_sessions_to_planning_events", "20260923150000_athlete_session_absences",
    "20260917170000_golden_repetitions", "20260928120000_competition_dive_confidence", "20261013160000_cancel_training_sessions",
    "20261013170000_hide_cancelled_training_from_calendars",
    "20261021130000_remove_training_session_focus"]) {
    await db.exec(sql("prisma/migrations/" + dir + "/migration.sql"));
  }
  await db.exec(sql("db/migrations/0006_admin_coach_access.sql"));
  await db.exec(sql("db/migrations/0030_competition_simulations.sql"));
  await db.exec(sql("db/migrations/0031_competition_simulation_repetitions.sql"));
  await db.exec(sql("db/migrations/0032_manual_dive_repetitions.sql"));
  for (const dir of ["20260917153000_planning_event_end_date","20260910012000_competition_dives",
    "20261013130000_named_competition_dive_lists","20261013120000_competition_dive_platform_height"]) {
    await db.exec(sql("prisma/migrations/" + dir + "/migration.sql"));
  }
  await db.exec(sql("db/migrations/0033_replay.sql"));
  await db.exec(sql("db/migrations/0035_replay_2026.sql"));
  await db.exec(fixture);
  const existing = async () => (await db.query(`SELECT s.*,c.status AS completion,e.title AS event
    FROM "TrainingSession" s JOIN "AthleteSessionCompletion" c ON c."sessionId"=s.id
    JOIN "PlanningEvent" e ON s."planningEventId"=e.id`)).rows;
  const before = await existing();
  await db.exec("BEGIN;" + migration + "\nROLLBACK;");
  assert.equal((await db.query<{ id: string | null }>(`SELECT to_regclass('"AnnualPlan"') AS id`)).rows[0].id, null);
  await db.exec("BEGIN;" + migration + "\nCOMMIT;");
  assert.deepEqual(await existing(), before);

  let principal = { clubId: "club", coach: { id: "c" }, user: { id: "uc", email: "uc@example.test" } };
  let meetTime = "";
  let full = true;
  let queries = 0;
  const modules: Record<string, unknown> = {
    "server-only": {}, "node:crypto": { createHash, randomUUID }, "./contracts": contracts, "./preparation": preparationTools, "./sources": sources,
    "@/lib/db": { withTransaction: (work: (tx: unknown) => Promise<unknown>) => db.transaction(tx => work({
      query: (statement: string, args: unknown[]) => {
        queries++;
        return tx.query(meetTime && statement.includes("AS upcoming")
          ? statement.replace("clock_timestamp()", meetTime) : statement, args);
      }
    })) },
    "@/lib/current-user": { requireAthlete: async () => ({
      clubId: "club", user: { id: "ua" }, athlete: { id: "a" }
    }), requireFullAccessCoach: async () => {
      if (!full) throw new Error("FORBIDDEN");
      return principal;
    } }
  };
  const results = {};
  runInNewContext(ts.transpileModule(sql("src/lib/competition-results.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { exports: results, require: (name: string) => modules[name] });
  modules["../competition-results"] = results;
  modules["./constraints"] = await import("./annual-plan/constraints");
  modules["./block"] = await import("./annual-plan/block");
  modules["./navigation"] = await import("./annual-plan/navigation");
  modules["./competition"] = await import("./annual-plan/competition");
  modules["./competition-data"] = await import("./annual-plan/competition-data");
  modules["./week"] = await import("./annual-plan/week");
  modules["node:crypto"] = await import("node:crypto");
  modules["zod"] = await import("zod");
  modules["./session-structure"] = await import("./session-structure");
  modules["../timezone"] = modules["@/lib/timezone"] = await import("./timezone");
  for (const [name,file] of [["../session-template","session-template"],["./week-drafts","annual-plan/week-drafts"]]) {
    const exports = {};
    runInNewContext(ts.transpileModule(sql("src/lib/"+file+".ts"), {
      compilerOptions: { module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022 }
    }).outputText,{exports,Date,Error,require:(key:string) => modules[key]});
    modules[name] = exports;
  }
  modules["./publication-merge"] = await import("./annual-plan/publication-merge");
  modules["./weekly-volume"] = await import("./annual-plan/weekly-volume");
  modules["./development-data"] = await import("./annual-plan/development-data");
  modules["./development"] = await import("./annual-plan/development");
  modules["./season"] = await import("./annual-plan/season");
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
  await t.test("logistics reads only the active roster and reviews a collective decision atomically", async () => {
    const logistics = await api.readLogistics(group);
    assert.equal(logistics.persons.length,2);
    assert.deepEqual([...logistics.persons.map(p=>p.athleteId)].sort(),["a","b"]);
    await assert.rejects(api.readLogistics({...group,groupId:"g2"}));
    const commands = logistics.persons.map(p=>{
      const requestId=randomUUID();
      return { groupId:group.groupId,planId:p.planId, athleteId:p.athleteId, revision:p.revision,
        sequence:p.sequence,requestId,id:requestId,
        rule:{type:"Autre",name:"Fermeture",area:"Piscine",instruction:"Vérifier la disponibilité",
          status:"Normal",reduction:0,start:"2027-01-04",end:"2027-01-05",review:null} };
    });
    assert.ok(logistics.calendar.some(e=>e.id==="meet" && e.planned));
    assert.ok(!logistics.calendar.some(e=>e.id==="personal" || e.id==="bad"));
    await assert.rejects(api.logisticsTarget(group,logistics.revision,"personal"));
    await assert.rejects(api.logisticsTarget(group,logistics.revision+1,"meet"));
    assert.equal((await api.logisticsTarget(group,logistics.revision,"meet")).target,"group:g");
    const preview=await api.decideAdaptations(commands);
    const tokens=preview.map(r=>r.confirmation);
    await assert.rejects(api.decideAdaptations(commands,[tokens[0],"invalid"]));
    await assert.rejects(api.decideAdaptations([commands[0],commands[0]]));
    await assert.rejects(api.decideAdaptations([commands[0],{...commands[1],groupId:"g2"}]));
    assert.equal((await api.readLogistics(group)).persons[0].sequence,0);
    await api.decideAdaptations(commands,tokens);
    await api.decideAdaptations(commands,tokens);
    const updated=await api.readLogistics(group);
    assert.ok(updated.persons.every(p=>p.sequence===1 && p.rules.length===1));
    const cancel=commands.map(c=>({...c,sequence:1,requestId:randomUUID(),rule:null}));
    const review=await api.decideAdaptations(cancel);
    await api.decideAdaptations(cancel,review.map(r=>r.confirmation));
    assert.ok((await api.readLogistics(group)).persons.every(p=>!p.rules.length && p.cancelled.length===1));
  });
  await t.test("development observations stay outside the draft and within the roster", async () => {
    const option = (await api.listAnnualPlans()).find(p => p.athleteId === "a")!;
    const dive = { code:"101A", height:"ONE_METER", platform:null };
    const item = { kind:"dive", dive, stage:2, note:"Validation" };
    const before = await api.readAnnualSeason(option);
    await assert.rejects(api.recordObservation(a,{ kind:"goal",goalId:"absent",unit:"cm",value:11 }));
    const groupOption = (await api.listAnnualPlans()).find(p => p.planId === group.planId)!;
    const team = (await api.readAnnualSeason(groupOption)).season.development!.team;
    assert.equal(team.length,2);
    await api.recordObservation(a,item);
    const after = await api.readAnnualSeason(option);
    assert.equal(after.season.revision,before.season.revision);
    assert.equal(Object.values(after.season.development!.evidence)[0].history[0].stage,2);
    await assert.rejects(api.recordObservation(group,item));
    await assert.rejects(api.recordObservation({ ...a, groupId:"g2" },item));
    await assert.rejects(api.recordObservation(a,{ ...item,stage:5 }));
  });
  await t.test("competition rounds, revisions, coach access and source isolation", async () => {
    const athlete = (await api.listAnnualPlans()).find(p => p.athleteId === "a")!;
    const view = async () => (await api.readAnnualCompetitions(athlete,{ block: "block", meet: "meet" })).competition;
    await db.exec(`UPDATE "PlanningEvent" SET "startsAt"='2027-01-07 12:00' WHERE id='meet';
      INSERT INTO "CompetitionDiveList"(id,"athleteId",name) VALUES ('list','a','Test'),('private','b','Autre');
      INSERT INTO "CompetitionDive"(id,"listId","athleteId",height,"diveCode","diveName",position)
      VALUES ('d1','list','a','ONE_METER','101A','Avant',1),('d2','private','b','ONE_METER','103B','Avant',1)`);
    meetTime = "timestamptz '2026-12-01 00:00Z'";
    const data = await view();
    assert.equal(data.events.length,1);
    assert.equal(data.detail!.lists.length,1);
    assert.equal(data.detail!.lists[0].dives[0].position,1);
    assert.equal(data.detail!.lists[0].dives[0].code,"101A");
    assert.equal(data.detail!.rounds.length,0);
    await assert.rejects(api.readAnnualCompetitions({ ...athlete, athleteId: "b" },{}));
    await assert.rejects(api.readAnnualCompetitions({ ...athlete, groupId: "foreign" },{}));
    const base = { ...a, athleteId: "a", revision: 1, eventId: "meet", discipline: "Solo", height: 1,
      apparatus: "Tremplin", stage: "Finale", expected: 0, confirmed: true };
    const change = { kind: "result", reference: "Feuille 12", status: "OK", total: null,
      dives: parseSheet("2;103B;2;0;0\n1;101A;1.4;6;25.2") };
    const write = api.saveAnnualCompetition;
    const input = { ...base, change };
    await assert.rejects(write({ ...input, confirmed: false }));
    await assert.rejects(write({ ...input, change: { ...change, status: "INVALID", total: 5 } }));
    await assert.rejects(write({ ...input, change: { ...change, status: "DNS" } }));
    await assert.rejects(write({ ...input, change: { ...change, status: "OK", dives: [] } }));
    await assert.rejects(write({ ...input, revision: 14 }));
    await assert.rejects(write({ ...input, eventId: "personal" }));
    await assert.rejects(write({ ...input, eventId: "bad" }));
    await assert.rejects(write({ ...input, athleteId: "b" }));
    await assert.rejects(write({ ...input, ...group }));
    await assert.rejects(write({ ...input, groupId: "foreign" }));
    full = false;
    await assert.rejects(write(input));
    await assert.rejects(view());
    full = true;
    await db.exec(`UPDATE "PlanningEvent" SET "startsAt"='2020-01-07 12:00' WHERE id='meet'`);
    await assert.rejects(write(input));
    await db.exec(`UPDATE "PlanningEvent" SET "startsAt"='2027-01-07 12:00' WHERE id='meet'`);

    const goal = { ...base, change: { kind: "goal", potential: 90, total: 75, factor: 3,
      reference: "Règlement du tournoi", dives: parseSheet("1;101A;1.4;6;") } };
    await write(goal);
    assert.equal((await write(goal)).duplicate,true);
    await write({ ...goal, expected: 1, change: { ...goal.change, total: 80 } });
    meetTime = "timestamptz '2027-02-01 00:00Z'";
    await assert.rejects(write({ ...goal, expected: 2, change: { ...goal.change, total: 83 } }));
    const receipts = await Promise.all([write(input),write(input)]);
    assert.equal(receipts.filter(r => r.duplicate).length,1);
    const result = (await view()).detail!.rounds.find(r => r.kind === "result")!;
    assert.equal(roundTotal(result),25.2);
    assert.equal(result.dives[0].code,"101A");
    assert.equal(result.dives[1].points,0);
    assert.equal(roundTotal({ ...result, total: 15 }),15);
    assert.equal(roundTotal({ ...result, dives: parseSheet("1;101A;1.4;6;") }),null);
    for (const status of ["DNF","INVALID","CANCELLED"] as const) {
      assert.equal(roundTotal({ ...result, status }),null);
    }
    assert.equal((await write({ ...input, change: { ...change, dives: [...change.dives].reverse() } })).duplicate,true);
    const bilan = { ...base, change: { kind: "review", mental: "Calme", tactics: "Rythme",
      goalVersion: 2, resultVersion: 1, dives: [{position: 1,focus: "Entrée",achieved: false}] } };
    await write(bilan);
    const revised = { ...input, change: { ...change, dives: parseSheet("1;201A;1.5;6;27") } };
    await assert.rejects(write(revised));
    await write({ ...revised, expected: 1 });
    await assert.rejects(write({ ...bilan, expected: 1, change: { ...bilan.change, mental: "Révision" } }));
    assert.equal((await write(input)).duplicate,true);
    await write({ ...input, stage: "Préliminaire", change: { ...change, status: "DNS", dives: [] } });
    const saved = await view();
    const rounds = saved.detail!.rounds;
    const component = {} as typeof import("../components/coach/annual-competitions");
    const renderModules: Record<string, unknown> = {
      react: await import("react"),
      "react/jsx-runtime": await import("react/jsx-runtime"),
      "@/components/ui/app-link": { __esModule: true, default: "a" },
      "@/components/ui/card": { Card: "section" }, "@/components/ui/button": { Button: "button" },
      "@/app/coach/planification/competition-actions": {},
      "@/lib/annual-plan/navigation": modules["./navigation"],
      "@/lib/annual-plan/competition": modules["./competition"],
      "./annual-competitions.module.css": { __esModule: true, default: { split: "split" } }
    };
    runInNewContext(ts.transpileModule(sql("src/components/coach/annual-competitions.tsx"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText, { exports: component, require: (name: string) => renderModules[name] });
    const { navigation } = await import("./annual-plan/navigation");
    const props = { plan: athlete, data: saved, state: navigation(model.structure,model.structure.start,{ block: "block" }) };
    const markup = renderToStaticMarkup(component.AnnualCompetitions(props));
    assert.match(markup,/201A/);
    assert.match(markup,/101A/);
    assert.match(markup,/revalider/);
    assert.equal((markup.match(/<dt/g) ?? []).length,4);
    const team = (await api.listAnnualPlans()).find(p => !p.athleteId)!;
    const collective = (await api.readAnnualCompetitions(team,{block:"block"})).competition;
    assert.equal(collective.detail,null);
    assert.doesNotMatch(renderToStaticMarkup(component.AnnualCompetitions({ ...props, plan: team, data: collective })), /201A/);
    assert.equal(rounds.length,6);
    assert.equal(rounds.some(r => r.stage === "Demi-finale"),false);
    assert.equal(roundTotal(rounds.find(r => r.status === "DNS")),null);
    assert.equal(rounds.find(r => r.kind === "result" && r.version === 2)!.dives[0].code,"201A");
    await assert.rejects(db.exec(`UPDATE "AnnualRound" SET total=0`));
    meetTime = "";
  });
  await t.test("Replay : rapprochement explicite, zéro, publication, doublons et hauteur", async () => {
    const athlete = (await api.listAnnualPlans()).find(p => p.athleteId === "a")!;
    const snapshot = {
      edition: replayEdition, start: "2026-12-30", end: "2026-12-31",
      firstName: "A", clubName: "Club", trainingMinutes: null, completedSessions: 0,
      attendanceDates: [], groupDives: 0, repetitions: [], progress: null,
      settings: { ...defaultReplaySettings, results: [
        { date: "2026-12-31", height: 3, points: 0, personalRecord: false },
        { date: "2026-12-30", height: 3, points: 18, personalRecord: false },
        { date: "2026-12-31", height: 3, personalRecord: false }
      ] }
    };
    await db.exec(`INSERT INTO "PlanningEvent"(id,"clubId","groupId",type,title,"startsAt")
      VALUES ('replay-meet','club','g','COMPETITION','Replay','2026-12-31 16:00')`);
    await db.query(`INSERT INTO "ReplayCampaign"(id,"clubId","coachId",name,season,start,"end",edition)
      VALUES ('campaign','club','c','Nom','2026','2026-12-30','2026-12-31',$1)`, [replayEdition]);
    await db.exec(`INSERT INTO "AthleteReplay"(id,"campaignId","athleteId",stories)
      VALUES ('replay-a','campaign','a','{}'),('replay-b','campaign','b','{}')`);
    await db.query(`INSERT INTO "ReplayPublication"(id,"replayId",snapshot)
      VALUES ('pub-a','replay-a',$1),('pub-b','replay-b',$1)`, [JSON.stringify(snapshot)]);
    meetTime = "timestamptz '2027-02-01 00:00Z'";
    const view = async () => (await api.readAnnualCompetitions(athlete,{ meet: "replay-meet" })).competition.detail!;
    const detail = await view();
    assert.equal(detail.scores.length,1);
    const score = detail.scores[0];
    assert.equal(score.points,0);
    const command = { ...a, athleteId: "a", revision: 1, eventId: "replay-meet", discipline: "Solo", height: 3,
      apparatus: "Tremplin", stage: "Finale", expected: 0, confirmed: true,
      change: { kind: "result", reference: "Replay", status: "OK", replay: score.key, total: null, dives: [] } };
    await assert.rejects(api.saveAnnualCompetition({ ...command, height: 1 }));
    await assert.rejects(api.saveAnnualCompetition({ ...command, change: { ...command.change, total: 99 } }));
    await api.saveAnnualCompetition(command);
    assert.equal((await api.saveAnnualCompetition(command)).duplicate,true);
    await assert.rejects(api.saveAnnualCompetition({ ...command, stage: "Préliminaire" }));
    const imported = await view();
    assert.equal(imported.rounds.length,1);
    assert.equal(imported.entries.length,1);
    assert.equal(imported.rounds[0].source,"Replay");
    assert.equal(roundTotal(imported.rounds[0]),0);
    assert.equal(imported.rounds[0].dives.length,0);
    assert.deepEqual((await db.query<{snapshot: unknown}>(`SELECT snapshot FROM "ReplayPublication" WHERE id='pub-a'`)).rows[0].snapshot,snapshot);
    meetTime = "";
    await db.exec(`DELETE FROM "PlanningEvent" WHERE id='replay-meet'`);
    assert.equal((await db.query<{ calendarId: string }>(`SELECT "calendarId" FROM "AnnualEntry" WHERE "eventId" IS NULL`)).rows[0].calendarId,"replay-meet");
  });
  await t.test("navigation lists only authorized plans and resolves the linked season", async () => {
    const options = await api.listAnnualPlans();
    assert.deepEqual(Array.from(options, p => p.athleteId), [null, "a", "b"]);
    const linked = options.find(p => p.athleteId === "b")!;
    assert.equal(linked.name, model.structure.name);
    assert.equal((await api.readAnnualStructure(linked)).from, "2027-01-04");
    await assert.rejects(api.readAnnualStructure({ ...linked, athleteId: "a" }));
    await assert.rejects(api.readAnnualStructure({ ...linked, groupId: "foreign" }));
    const athlete = options.find(p => p.athleteId === "a")!;
    const team = options.find(p => !p.athleteId)!;
    const late = (await api.readAnnualSeason(linked)).season;
    const block = async (owner: typeof athlete) => (await api.readAnnualBlock(owner, { block: "block" })).metrics!;
    await assert.rejects(block({ ...athlete, athleteId: "b" }));
    await assert.rejects(block({ ...athlete, groupId: "g2" }));
    const empty = await block(athlete);
    assert.equal(empty.total.dives, null);
    assert.equal(empty.total.variance, null);
    assert.equal(empty.total.sessions, 1);
    assert.equal(empty.total.pool, 1);
    assert.equal(empty.total.wellness, null);
    assert.equal(empty.columns[1].reference, 50);
    assert.equal((await block(linked)).total.sessions, null);
    assert.equal(late.planned.start, "2027-01-04");
    assert.equal(late.planned.days, 0);
    assert.equal(late.planned.competitions, 1);
    assert.equal(late.blocks[0].phases[0].start, "2027-01-04");
    await assert.rejects(api.readAnnualSeason({ ...linked, athleteId: "a" }));
    await assert.rejects(api.readAnnualSeason({ ...linked, groupId: "foreign" }));
    await db.exec(`
      INSERT INTO "CompetitionSimulation"(id,"sessionId",status,turns)
        VALUES ('sim','s','COMPLETED','[{"athleteId":"a","difficulty":2},{"athleteId":"b","difficulty":4}]');
      INSERT INTO "CompetitionSimulationScore"(id,"simulationId","turnIndex","judgeCoachId",rating)
        VALUES ('score','sim',0,'c',7);
    `);
    const individual = (await api.readAnnualSeason(athlete)).season;
    assert.equal(individual.weekly[0].initial.hours, 1);
    assert.equal(individual.weekly[0].current.hours, 1);
    assert.equal(individual.weekly[0].current.dives, 0);
    assert.equal(individual.weekly[1].current.dives, 50);
    assert.equal(individual.weekly[1].current.hours, null);
    assert.equal(individual.weekly[2].actual.sessions, null);
    assert.equal(individual.planned.days, 1);
    assert.equal(individual.planned.pool, 1);
    assert.equal(individual.planned.dives, 0);
    assert.equal(individual.completed.pool, 1);
    assert.equal(individual.meets[0].title, "Meet");
    assert.equal(individual.results[0].score, 14);
    assert.equal(individual.results[0].difficulty, 2);
    const collectiveSeason = (await api.readAnnualSeason(team)).season;
    assert.equal(collectiveSeason.results.length, 0);
    assert.equal(collectiveSeason.weekly[1].current.dives,100);
    await db.exec(`
      INSERT INTO "SessionBlock"(id,"sessionId",type,title,duration,position)
        VALUES ('dry','s','DRYLAND','Test de force',12,3);
      INSERT INTO "SessionBlockAssignment"(id,"sessionBlockId","athleteId") VALUES
        ('3','dry','a'),('4','one','b'),('5','one','z');
      INSERT INTO "PoolTraining"("blockId") VALUES ('one');
      INSERT INTO "PoolSection"(id,"poolTrainingId",height) VALUES ('water','one','ONE_METER');
      INSERT INTO "PoolDive"(id,"poolSectionId","diveCode","diveName",position,repetitions,"order")
        VALUES ('d1','water','101A','D1','A',5,1),('d2','water','201A','D2','A',5,2);
      INSERT INTO "AthleteDiveLog"(id,"athleteId","sessionId","poolDiveId","repetitionsCompleted",rating)
        VALUES ('l1','a','s','d1',0,'Bien'),('l2','b','s','d1',7,'Bien'),('l3','z','s','d1',900,'Bien');
      UPDATE "AthleteSessionCompletion" SET rating=' Très bien ' WHERE "sessionId"='s';
      INSERT INTO "AthleteSessionCompletion" ("athleteId","sessionId",status,rating)
        VALUES ('b','s','COMPLETED','Difficile'), ('z','s','COMPLETED','Moyen');
    `);
    // Same denominator as the pool recap: 10 for each of two eligible
    // athletes in the shared block; the other club's assignment is ignored.
    const plannedFor = async (owner: typeof athlete) => (await api.readAnnualSeason(owner)).season.weekly;
    assert.equal((await plannedFor(athlete))[0].current.dives,10);
    assert.equal((await plannedFor(team))[0].current.dives,20);
    await db.exec(`
      INSERT INTO "TrainingSession"(id,date,title,duration,"weekId","coachId",status)
        VALUES ('future-pool','2027-01-08 19:00','Pool',60,'w','c','READY');
      INSERT INTO "SessionBlock"(id,"sessionId",type,title,duration,position)
        VALUES ('shared','future-pool','POOL','Shared',30,1),('solo','future-pool','POOL','Solo',30,2);
      INSERT INTO "SessionBlockAssignment"(id,"sessionBlockId","athleteId") VALUES
        ('shared-a','shared','a'),('shared-b','shared','b'),('solo-a','solo','a');
      INSERT INTO "PoolTraining"("blockId") VALUES ('shared'),('solo');
      INSERT INTO "PoolSection"(id,"poolTrainingId",height,label) VALUES
        ('heights','shared','ONE_METER','1m, 3m'),('single','solo','ONE_METER',NULL);
      INSERT INTO "PoolDive"(id,"poolSectionId","diveCode","diveName",position,repetitions,"order")
        VALUES ('multi','heights','101A','D1','A',8,1),('solo-dive','single','201A','D2','A',5,1);
    `);
    try {
      const [firstWeek,nextWeek] = await plannedFor(team);
      assert.equal(firstWeek.current.dives,20);
      assert.equal(nextWeek.current.dives,37);
      assert.equal(nextWeek.fromCalendar,true);
      assert.equal((await plannedFor(athlete))[1].current.dives,21);
      assert.equal((await plannedFor(linked))[0].current.dives,16);
      await db.exec(`UPDATE "PoolDive" SET repetitions=9 WHERE id='multi'`);
      assert.equal((await plannedFor(team))[1].current.dives,41);
      await db.exec(`UPDATE "TrainingSession" SET status='CANCELLED' WHERE id='future-pool'`);
      const fallback = (await plannedFor(team))[1];
      assert.equal(fallback.fromCalendar,false);
      assert.equal(fallback.current.dives,100);
    } finally {
      await db.exec(`
        DELETE FROM "PoolDive" WHERE id IN ('multi','solo-dive');
        DELETE FROM "PoolSection" WHERE id IN ('heights','single');
        DELETE FROM "PoolTraining" WHERE "blockId" IN ('shared','solo');
        DELETE FROM "SessionBlockAssignment" WHERE "sessionBlockId" IN ('shared','solo');
        DELETE FROM "SessionBlock" WHERE "sessionId"='future-pool';
        DELETE FROM "TrainingSession" WHERE id='future-pool';
      `);
    }
    const partial = await block(athlete);
    assert.equal(partial.total.dives, 0);
    assert.equal(partial.total.partial, true);
    assert.equal(partial.total.variance, null);
    assert.equal((await block(team)).total.average, null);
    assert.equal(partial.total.average, null);
    assert.equal(partial.total.wellness, 5);
    assert.equal(partial.total.dryland, 1);
    assert.equal(partial.columns[0].tests[0].sessionId, "s");
    assert.equal(partial.results[0].difficulty, 2);
    const view = {} as typeof import("../components/coach/annual-block");
    const renderModules: Record<string, unknown> = {
      "lucide-react": await import("lucide-react"),
      "react/jsx-runtime": await import("react/jsx-runtime"),
      "@/components/ui/app-link": { __esModule: true, default: "a" },
      "@/lib/annual-plan/navigation": modules["./navigation"],
      "./annual-block.module.css": { __esModule: true, default: { scroll: "scroll" } }
    };
    runInNewContext(ts.transpileModule(sql("src/components/coach/annual-block.tsx"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText, { exports: view, require: (name: string) => renderModules[name] });
    const props = { plan: athlete, week: 1, data: partial };
    const matrix = renderToStaticMarkup(view.AnnualBlock(props));
    assert.match(matrix, /scope="row"/);
    assert.match(matrix, /tab=week&amp;block=block&amp;week=1&amp;tests=1/);
    assert.match(matrix, /tab=week&amp;block=block&amp;week=2/);
    assert.match(matrix, /Volume incomplet/);
    assert.match(matrix, /S&amp;C/);
    const testPage = renderToStaticMarkup(view.TestWeek(props));
    assert.ok(testPage.includes("/coach/sessions/s"));
    assert.ok(testPage.includes("athlete=a&amp;season=" + athlete.planId + "&amp;tab=block&amp;block=block&amp;week=1"));
    await db.exec(`
      INSERT INTO "AthleteDiveLog"(id,"athleteId","sessionId","poolDiveId","repetitionsCompleted",rating)
        VALUES ('l4','a','s','d2',9,'Bien'),('l5','b','s','d2',0,'Bien');
      INSERT INTO "CompetitionSimulationRepetition"("simulationId","turnIndex","athleteId","diveCode","diveName",height)
        VALUES ('sim',0,'a','101A','D1','ONE_METER');
    `);
    await db.exec(`
      INSERT INTO "AthleteManualDiveRepetition"(id,"athleteId","diveCode","diveName",height,"familyOverride","repetitionsCompleted",timestamp)
      VALUES ('manual','a','101A','D1','ONE_METER','Avant',8,'2026-09-01 04:00'),
        ('early','a','101A','D1','ONE_METER','Avant',90,'2026-09-01 03:59'),
        ('other-club','z','101A','D1','ONE_METER','Avant',900,'2026-09-02 12:00'),
        ('other-athlete','b','101A','D1','ONE_METER','Avant',4,'2026-09-01 16:00'),
        ('later','a','101A','D1','ONE_METER','Avant',50,'2027-01-02 05:00');
    `);
    try {
      const scope = { clubId:"club", groupId:"g", coachId:"c", userId:"uc" };
      const readHistory = (id:string | null, coachId="c") =>
        trainingHistory(db as unknown as sources.Tx,{...scope,coachId},id,model.structure,"2027-01-01");
      const activities = await readHistory("a");
      assert.equal(activities.start,"2026-09-01");
      assert.deepEqual(summarizeHistory(activities).months,[
        { month:"2026-09",sessions:0,minutes:0,dives:8,manual:8,absences:0 },
        { month:"2026-12",sessions:1,minutes:60,dives:10,manual:0,absences:0 }
      ]);
      // The calendar can be edited after the original session was saved.
      await db.exec(`UPDATE "PlanningEvent" SET duration=135 WHERE id='evt'`);
      try {
        const updated = await readHistory("a");
        assert.equal(summarizeHistory(updated).months[1].minutes,135);
        const { blockFacts } = await import("./annual-plan/block");
        const facts = await blockFacts(db as unknown as sources.Tx,scope,"a",["s"]);
        assert.equal(facts[0].minutes,135);
      } finally {
        await db.exec(`UPDATE "PlanningEvent" SET duration=NULL WHERE id='evt'`);
      }
      const groupHistory = await readHistory(null);
      assert.deepEqual(groupHistory.rows.map(row => row.dives),[12,17]);
      assert.equal(summarizeHistory(groupHistory).months[1].dives,17);
      assert.equal(summarizeHistory(activities).months[1].dives,10);
      assert.equal((await readHistory("z")).rows.length,0);
      assert.equal((await readHistory("a","c2")).rows.length,0);
      const manualOnly = await trainingHistory(db as unknown as sources.Tx,scope,"a",model.structure,"2026-09-01");
      assert.equal(manualOnly.rows.length,1);
      assert.equal(manualOnly.rows[0].id,null);
      assert.equal(manualOnly.rows[0].dives,8);
    } finally {
      await db.exec('DELETE FROM "AthleteManualDiveRepetition" WHERE id IN (\'manual\',\'early\',\'other-club\',\'other-athlete\',\'later\')');
    }
    const actual = await block(athlete);
    assert.equal(actual.total.dives, 10);
    assert.equal(actual.total.variance, 10);
    assert.equal(actual.total.average, 10);
    assert.equal(actual.total.days, 1);
    assert.equal(actual.total.sessions, 1);
    assert.equal(actual.total.responses, 1);
    await db.query(`INSERT INTO "AthleteSessionAbsence" ("athleteId","sessionId") VALUES ('a','s')`);
    try {
      const missed = await trainingHistory(db as unknown as sources.Tx,
        { clubId:"club", groupId:"g", coachId:"c", userId:"uc" },"a",model.structure,"2027-01-01");
      assert.deepEqual(summarizeHistory(missed).months,[
        { month:"2026-12",sessions:0,minutes:0,dives:0,manual:0,absences:1 }
      ]);
      const absent = await block(athlete);
      assert.equal(absent.total.absences, 1);
      assert.equal((await plannedFor(team))[0].current.dives,10);
      assert.equal((await plannedFor(athlete))[0].current.dives,0);
      assert.equal(absent.total.sessions, 0);
      assert.equal(absent.total.dives, null);
      assert.equal(absent.total.wellness, null);
      assert.equal(absent.results.length, 0);
      assert.equal((await block(team)).total.dives, 7);
    } finally {
      await db.query(`DELETE FROM "AthleteSessionAbsence" WHERE "athleteId"='a' AND "sessionId"='s'`);
    }
    const collective = await block(team);
    assert.equal(collective.total.dives, 17);
    assert.equal(collective.total.average, 8.5);
    assert.equal(collective.total.meanDives, 8.5);
    assert.equal(collective.total.contributors,2);
    assert.equal(collective.total.assigned,2);
    assert.ok(!("roster" in collective.total));
    assert.deepEqual(collective.blockWeeks,collective.columns.map(c => c.weekStart));
    assert.equal(collective.total.wellness, 3.5);
    assert.equal(collective.total.pool, 1);
    assert.ok(renderToStaticMarkup(view.AnnualBlock({ ...props, data: collective, plan: team }))
      .includes("group=g&amp;season=" + team.planId + "&amp;tab=week&amp;block=block&amp;week=1"));
    assert.equal(collective.total.participants, 2);
    assert.equal(collective.results.length, 0);
    assert.equal(collective.total.dives, collective.columns.reduce((n, c) => n + (c.dives ?? 0), 0));
    assert.doesNotMatch(JSON.stringify(collective), /athleteId|instruction|judgeCoachId|approved/);
    queries = 0;
    assert.deepEqual((await block(athlete)).total, actual.total);
    assert.ok(queries > 0 && queries <= 13, String(queries));
    assert.ok(Buffer.byteLength(JSON.stringify(actual)) < 6000);
    await db.query(`UPDATE "Athlete" SET active=false WHERE id='b'`);
    try {
      assert.equal((await api.listAnnualPlans()).length, 2);
      await assert.rejects(api.readAnnualStructure(linked));
      await assert.rejects(api.readAnnualSeason(linked));
      await assert.rejects(block(linked));
      assert.equal((await block(team)).total.dives, 10);
    } finally {
      await db.exec(`
        UPDATE "Athlete" SET active=true WHERE id='b';
        DELETE FROM "SessionBlockAssignment" WHERE id IN ('3','4','5');
        DELETE FROM "AthleteSessionCompletion" WHERE "athleteId" IN ('b','z') AND "sessionId"='s';
        UPDATE "AthleteSessionCompletion" SET rating=NULL WHERE "sessionId"='s';
        DELETE FROM "AthleteDiveLog" WHERE "sessionId"='s';
        DELETE FROM "CompetitionSimulationRepetition" WHERE "simulationId"='sim';
        DELETE FROM "PoolDive" WHERE "poolSectionId"='water';
        DELETE FROM "PoolSection" WHERE id='water';
        DELETE FROM "PoolTraining" WHERE "blockId"='one';
        DELETE FROM "SessionBlock" WHERE id='dry';
      `);
    }
  });

  await t.test("development switches from group to athlete on legacy evaluation schemas", async () => {
    const options = await api.listAnnualPlans();
    const groupOption = options.find(p => p.planId === group.planId)!;
    const athlete = options.find(p => p.planId === a.planId)!;
    await db.exec(`
      INSERT INTO "AthleteCompetitionDiveEvaluation"
        (id,"athleteId","competitionDiveId","diveCode",height,rating,evaluator,"coachId")
      VALUES ('self-rating','a','d1','101A','ONE_METER',2,'ATHLETE',NULL),
             ('own-rating','a','d1','101A','ONE_METER',3,'COACH','c'),
             ('foreign-rating','a','d1','101A','ONE_METER',4,'COACH','c2')`);
    const ratings = (view:Awaited<ReturnType<typeof api.readAnnualSeason>>) =>
      Object.values(view.season.development!.evidence).flatMap(d => d.evaluations);
    const current = ratings(await api.readAnnualSeason(athlete,true));
    assert.ok(current.some(label => label.includes("COACH") && label.endsWith("3")));
    assert.ok(!current.some(label => label.endsWith("4")));
    await db.exec(`ALTER TABLE "AthleteCompetitionDiveEvaluation" RENAME COLUMN "coachId" TO "legacyCoachId"`);
    try {
      const team = (await api.readAnnualSeason(groupOption,true)).season.development!.team;
      assert.ok(team.some(p => p.planId === athlete.planId));
      const view = await api.readAnnualSeason(athlete,true);
      assert.equal(view.season.development!.team.length,0);
      assert.equal(view.season.revision,1);
      assert.ok(ratings(view).some(label => label.includes("ATHLETE") && label.endsWith("2")));
      assert.ok(!ratings(view).some(label => label.includes("COACH")));
      assert.equal((await api.preparationAssessments("g")).length,0);
    } finally {
      await db.exec(`ALTER TABLE "AthleteCompetitionDiveEvaluation" RENAME COLUMN "legacyCoachId" TO "coachId"`);
      await db.exec(`DELETE FROM "AthleteCompetitionDiveEvaluation" WHERE id IN ('self-rating','own-rating','foreign-rating')`);
    }
  });
  await t.test("individual dive targets are versioned without overwriting validation", async () => {
    const { planId, groupId, requestId } = fresh();
    const key = { planId, groupId };
    await save({ ...key,requestId,action:"create",athleteId:"a",sections:model,goals:[] });
    const dive = { code:"101A", height:"ONE_METER", platform:null } as const;
    const target = { dive,target:4,priority:"A",criterion:"",notes:"",
      milestones:[{ blockId:"block",stage:2,criterion:"" }],meets:[] } as const;
    const update = (expected:number, dives:unknown[]) => api.changeAnnualSeason({ ...key,requestId:randomUUID(),expected,dives });
    await api.manageAnnualSeason(key,1,"publish");
    await assert.rejects(update(1,[target]));
    await api.manageAnnualSeason(key,1,"unlock");
    await assert.rejects(update(1,[target,target]));
    await assert.rejects(update(1,[{ ...target,milestones:[{ blockId:"other",stage:1,criterion:"" }] }]));
    await update(1,[target,{ ...target,dive:{ ...dive,height:"THREE_METER" } }]);
    const option = (await api.listAnnualPlans()).find(p => p.planId === planId)!;
    await api.recordObservation(key,{ kind:"dive",dive,stage:3,note:"Validation" });
    const data = (await api.readAnnualSeason(option)).season.development!;
    assert.equal(data.targets.length,2);
    assert.equal(data.targets[0].milestones[0].stage,2);
    await update(2,[]);
    const after = (await api.readAnnualSeason(option)).season.development!;
    assert.equal(after.targets.length,0);
    assert.equal(Object.values(after.evidence)[0].history[0].stage,3);
  });
  await t.test("block aggregates stay bounded across a shared week and 60 linked sessions", async () => {
    const start = "2037-01-01";
    const end = "2037-08-05";
    const structure = { ...model.structure, start, end, blocks: [
      { id: "long", name: "Charge", start, end: "2037-08-04", phases: [] },
      { id: "last", name: "Repos", start: end, end, phases: [] }
    ] };
    const slots = Array.from({ length: 60 }, (_, i) => ({
      ...model.slots[0], date: new Date(Date.parse(start) + i * 3 * 86400000).toISOString().slice(0, 10),
      id: "slot" + i, sessionId: "practice" + i, planningEventId: undefined, volume: 10
    }));
    await db.exec(`
      INSERT INTO "TrainingSession"(id,date,title,duration,"weekId","coachId",status)
        SELECT 'practice'||n, timestamp '2037-01-01 16:00' + interval '3 days'*n,'Force',60,'w','c','COMPLETED'
        FROM generate_series(0,59) n;
      INSERT INTO "SessionBlock"(id,"sessionId",type,title,duration,position)
        SELECT 'strength'||n,'practice'||n,'DRYLAND','Force',30,1 FROM generate_series(0,59) n;
      INSERT INTO "SessionBlockAssignment"(id,"sessionBlockId","athleteId")
        SELECT 'assigned'||n,'strength'||n,'a' FROM generate_series(0,59) n;
      INSERT INTO "AthleteSessionCompletion"("athleteId","sessionId",status,rating)
        SELECT 'a','practice'||n,'COMPLETED',CASE WHEN n<59 THEN 'Bien' ELSE 'inconnu' END FROM generate_series(0,59) n;
    `);
    const owner = { ...fresh(), athleteId: "a" };
    const sections = { ...model, structure, slots, competitions: [], volumes: [], strength: [{ week: start, focus: "GC" }] };
    await save({ ...owner, action: "create", sections, goals: [] });
    const option = { ...owner, label: "A", ...structure };
    queries = 0;
    const page = (await api.readAnnualBlock(option, { block: "long" })).metrics!;
    const count = queries;
    assert.ok(count > 0 && count <= 13);
    assert.equal(page.total.sessions, 60);
    assert.equal(page.total.dryland, 60);
    assert.equal(page.total.dives, null);
    assert.equal(page.total.wellness, 4);
    assert.equal(page.total.responses, 59);
    assert.equal(page.columns.length, 26);
    const exported = (await api.readAnnualBlock(option,{block:"long"},true)).metrics!;
    assert.equal(exported.columns.length,page.weeks);
    assert.equal(exported.total.actualHours,60);
    assert.equal(exported.columns.flatMap(c => c.ratings).length,59);
    assert.equal(page.columns[0].focus, "GC");
    assert.equal(page.columns[0].end, "2037-01-04");
    assert.equal(page.total.average, null);
    assert.equal(page.total.variance, null);
    assert.ok(page.next);
    queries = 0;
    const next = (await api.readAnnualBlock(option, { week: String(page.next), block: "long" })).metrics!;
    assert.equal(queries, count);
    assert.deepEqual(next.total, page.total);
    const all = [...page.columns, ...next.columns];
    assert.equal(all.length, page.weeks);
    assert.equal(all.reduce((n, c) => n + (c.sessions ?? 0), 0), page.total.sessions);
    assert.equal(all.reduce((n, c) => n + c.responses, 0), page.total.responses);
    assert.equal(all.reduce((n, c) => n + (c.adjusted.volume ?? 0), 0), page.total.adjusted.volume);
    const shared = all.at(-1)!;
    const last = (await api.readAnnualBlock(option, { week: String(shared.number), block: "last" })).metrics!;
    assert.equal(last.columns.length, 1);
    assert.equal(shared.end, "2037-08-04");
    assert.equal(last.start, end);
    assert.equal(last.total.sessions, null);
    const bytes = Buffer.byteLength(JSON.stringify(page));
    assert.ok(bytes < 32000, String(bytes));
    t.diagnostic(`60 sessions · ${count} queries · ${bytes} bytes for ${page.columns.length} columns`);
  });

  await t.test("unprivileged SQL reads are isolated and a head needs its revision at commit", async () => {
    await db.transaction(async tx => {
      await tx.query("SAVEPOINT reader");
      await tx.query("CREATE ROLE annual_plan_reader");
      await tx.query(`DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO annual_plan_reader', current_schema()); END $$`);
      await tx.query(`GRANT SELECT ON "AnnualPlan","AnnualPlanRevision","AnnualPlanConstraint" TO annual_plan_reader`);
      await tx.query("SET LOCAL ROLE annual_plan_reader");
      for (const table of ["AnnualPlan", "AnnualPlanRevision", "AnnualPlanConstraint"]) {
        assert.equal((await tx.query(`SELECT 1 FROM "${table}"`)).rows.length, 0);
      }
      await tx.query("ROLLBACK TO SAVEPOINT reader");
    });
    await assert.rejects(db.transaction(async tx => {
      await tx.query(`UPDATE "AnnualPlan" SET revision=99 WHERE id=$1`, [a.planId]);
    }), /foreign key/i);
    assert.equal((await read(a)).revision, 1);
  });

  await t.test("contraintes individuelles : dates inclusives, validation, chevauchement et annulation", async () => {
    const { planId, groupId, requestId } = fresh();
    const owner = { planId, groupId, athleteId: "a" };
    const slot = { ...model.slots[0], planningEventId: undefined, volume: 40 };
    const slots = [slot, { ...slot, id: "last", date: model.structure.end, volume: null }];
    await save({ ...owner, requestId, action: "create", sections: { ...model, slots }, goals: [] });
    const id = randomUUID();
    const rule = { type: "Blessure", status: "Adaptation légère", area: "Épaule", instruction: "Adapter",
      start: slot.date, end: slot.date, review: slot.date, reduction: 25 };
    const command = { ...owner, requestId: id, id, sequence: 0, revision: 1, rule };
    const decide = api.decideConstraint;
    const inspect = () => api.readAnnualConstraints(owner);
    for (const patch of [{ start: "2026-12-29" }, { end: "2027-01-13" }, { end: "2026-12-30" },
      { start: "2027-02-29" }, { review: "2026-12-30" }, { reduction: 101 }]) {
      await assert.rejects(decide({ ...command, rule: { ...rule, ...patch } }));
    }
    await assert.rejects(decide({ ...command, rule: { ...rule, type: "Sans impact" } }));
    await assert.rejects(decide({ ...command, rule: { ...rule, status: "Repos" } }));
    await assert.rejects(decide({ ...command, rule: { ...rule, end: "2027-01-13" } }));
    const preview = await decide(command);
    assert.equal(preview.weeks[0].after.volume, 30);
    assert.equal(preview.weeks[0].affected,1);
    assert.equal(preview.weeks[0].minuteDelta,0);
    const selected=await decide({...command,rule:{...rule,position:slot.position}});
    assert.equal(selected.weeks[0].after.volume,30);
    await assert.rejects(decide({...command,rule:{...rule,position:"P2"}}));
    await assert.rejects(decide(command, ""));
    await assert.rejects(decide({ ...command, rule: { ...rule, instruction: "Autre" } }, preview.confirmation));
    assert.equal((await inspect()).sequence, 0);
    assert.equal((await read({ planId, groupId })).revision, 1);
    assert.equal((await read({ planId, groupId })).data.slots[0].volume, 40);
    assert.equal((await inspect()).weeks[0].adjusted.volume, 40);
    const another = randomUUID();
    const rest = { ...command, requestId: another, id: another, rule: { ...rule, status: "Repos", reduction: 100,
      start: model.structure.start, end: model.structure.end } };
    const stale = await decide(rest);
    await Promise.all([decide(command, preview.confirmation), decide(command, preview.confirmation)]);
    await assert.rejects(decide(rest, stale.confirmation), /Conflit/);
    assert.equal((await inspect()).sequence, 1);
    const apply = async (input: unknown) => decide(input, (await decide(input)).confirmation);
    const logistics=await api.readLogistics({planId,groupId});
    assert.equal(logistics.persons[0].rules[0].after.volume,30);
    assert.equal(logistics.persons[0].rules[0].before.volume,40);
    await assert.rejects(decide({...rest,sequence:1,rule:{...rule,equipment:"inexistant"}}));
    const stronger = await apply({ ...rest, sequence: 1, rule: { ...rule, reduction: 50 } });
    assert.equal(stronger.weeks[0].overlaps, 1);
    assert.equal(stronger.weeks[0].after.volume, 20);
    const metrics = async () => (await api.readAnnualBlock({ ...owner, label: "A", ...model.structure }, {})).metrics!;
    const reduced = await metrics();
    assert.equal(reduced.total.initial.volume, 40);
    assert.equal(reduced.total.adjusted.volume, 20);
    const [charge] = (await api.readAnnualSeason({ ...owner, label:"A", ...model.structure })).season.weekly;
    assert.equal(charge.initial.dives,40);
    assert.equal(charge.current.dives,reduced.total.adjusted.volume);
    assert.equal(charge.adjustments.at(-1)?.after,20);
    assert.ok(charge.reasons.includes("Blessure"));
    assert.doesNotMatch(JSON.stringify(charge),/Épaule|Adapter|approved|instruction/);
    const calendar = (await api.readAnnualWeek({ ...owner, label: "A", ...model.structure }, { week: "1" })).calendar;
    assert.equal(calendar.restrictions.length, 2);
    assert.equal(calendar.slots[0].adjusted, 20);
    assert.equal(calendar.total.initial.volume, 40);
    assert.equal(calendar.total.adjusted.volume, 20);
    assert.equal(calendar.total.sessions, null);
    assert.equal(reduced.total.changes, 1);
    assert.equal(reduced.total.sessions, null);
    assert.equal(reduced.sequence, 2);
    assert.doesNotMatch(JSON.stringify(reduced), /Épaule|Adapter|approved|instruction/);
    const pause = await apply({ ...rest, requestId: randomUUID(), sequence: 2 });
    assert.equal(pause.weeks.at(-1)?.before.volume, null);
    const resting = await metrics();
    assert.equal(resting.total.adjusted.volume, 0);
    assert.equal(resting.total.status, "Repos");
    assert.equal(pause.weeks.at(-1)?.after.sessions, 0);
    assert.equal((await api.readAnnualSeason({ ...owner, label: "A", templateId: null, ...model.structure })).season.planned.days, 0);
    assert.equal((await read({ planId, groupId })).data.slots[0].volume, 40);

    assert.equal((await read({ planId, groupId })).revision, 1);
    const remove = { ...rest, sequence: 3, rule: null, requestId: randomUUID() };
    await decide(remove);
    assert.equal((await inspect()).weeks[0].adjusted.sessions, 0);
    await apply(remove);
    const result = await api.readConstraintWeeks(owner);
    assert.equal(result.weeks[0].adjusted.volume, 30);
    assert.equal((await metrics()).columns[0].adjusted.volume, result.weeks[0].adjusted.volume);
    assert.equal(result.weeks[0].initial.volume, 40);
    assert.equal(result.weeks.at(-1)?.adjusted.volume, null);
    assert.equal((await inspect()).history.length, 4);
    assert.equal((await inspect()).history[0].rule, null);
    await db.transaction(async tx => {
      await tx.query("SAVEPOINT restricted");
      await tx.query("CREATE ROLE constraint_reader");
      await tx.query(`DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO constraint_reader', current_schema()); END $$`);
      await tx.query(`GRANT SELECT ON "AnnualPlanConstraint" TO constraint_reader`);
      await tx.query("SET LOCAL ROLE constraint_reader");
      assert.equal((await tx.query(`SELECT 1 FROM "AnnualPlanConstraint"`)).rows.length, 0);
      await tx.query("ROLLBACK TO SAVEPOINT restricted");
    });
    assert.ok(!JSON.stringify(result).includes("Épaule"));
    await assert.rejects(api.readAnnualConstraints({ ...owner, athleteId: "b" }));
    await assert.rejects(api.readAnnualConstraints({ ...owner, planId: group.planId }));
    await assert.rejects(api.readAnnualConstraints({ ...owner, groupId: "foreign" }));
    await assert.rejects(decide({ ...command, athleteId: "b" }, preview.confirmation));
    await assert.rejects(api.readAnnualConstraints({ ...owner, planId: randomUUID(), groupId: "foreign", athleteId: "z" }));
    await assert.rejects(api.readOwnRestrictions({ planId: b.planId, groupId }));
    await db.exec(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordSetAt" timestamp;
      UPDATE "User" SET "passwordSetAt"=now() WHERE id='ua'`);
    const own = await api.readOwnRestrictions({ planId, groupId });
    assert.equal(own[0].instruction, "Adapter");
    assert.ok(!("area" in own[0]));
    const edit = { planId, groupId, action: "edit", requestId: randomUUID(), expected: 1,
      changes: { slots: { mode: "CUSTOM", value: [{ ...slot, volume: 80 }, slots[1]] } } };
    await save(edit);
    const moved = await inspect();
    assert.ok(moved.stale.includes(id));
    assert.equal(moved.weeks[0].adjusted.volume, 80);
    assert.equal(moved.weeks[0].initial.volume, 40);
    const reassess = { ...command, requestId: randomUUID(), sequence: 4, revision: 2,
      rule: { ...rule, review: model.structure.end, reduction: 10 } };
    const reevaluation = await apply(reassess);
    assert.equal(reevaluation.weeks[0].after.volume, 72);
    assert.equal((await inspect()).history[0].rule?.review, model.structure.end);
    await db.exec(`UPDATE "Athlete" SET active=false WHERE id='a'`);
    await assert.rejects(inspect());
    await assert.rejects(api.readOwnRestrictions({ planId, groupId }));
    await db.exec(`UPDATE "Athlete" SET active=true WHERE id='a'`);
    full = false;
    await assert.rejects(inspect());
    await assert.rejects(decide(command, preview.confirmation));
    full = true;
    await assert.rejects(db.query(`DELETE FROM "AnnualPlanConstraint" WHERE "planId"=$1`, [planId]));
  });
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

  await t.test("late arrivals can detach and copy without resurrecting prior targets or sessions", async () => {
    const late = { groupId: "g", planId: randomUUID() };
    const proposal = { ...fresh(), action: "publish", expected: 0,
      sections: { ...model, commonGoals: [{ ...goal, evaluationId: undefined }] },
      add: [{ planId: late.planId, athleteId: "b", effectiveFrom: "2027-01-09" }] };
    await save({ ...proposal, confirmation: await confirmed(proposal) });
    await db.exec(`UPDATE "PlanningEvent" SET "cancelledAt"=now() WHERE id IN ('evt','meet')`);
    await save({ ...late, action: "edit", expected: 1, requestId: randomUUID(),
      changes: { strength: { mode: "CUSTOM", value: [] } } });
    const copy = { ...fresh(), action: "copy", source: { ...late, revision: 1 }, athleteId: "a" };
    await save(copy);
    const independent = await read({ groupId: "g", planId: copy.planId });
    assert.equal(independent.data.slots.length, 0);
    assert.equal(independent.data.volumes.length, 0);
    const structure = (start: string) => ({ mode: "CUSTOM", value: { ...model.structure, start, blocks: [] } });
    await save({ ...late, action: "detach", expected: 2, requestId: randomUUID() });
    await db.exec(`UPDATE "PlanningEvent" SET "cancelledAt"=NULL WHERE id IN ('evt','meet')`);
    await save({ ...late, action: "edit", expected: 3, requestId: randomUUID(),
      changes: { structure: structure("2027-01-09") } });
    await save({ ...late, action: "edit", expected: 4, requestId: randomUUID(),
      changes: { structure: structure(model.structure.start) } });
    const current = await read(late);
    assert.equal(current.effectiveFrom, "2027-01-09");
    assert.equal(current.templateId, null);
    for (const data of [current.data, (await read({ ...late, revision: 1 })).data]) {
      assert.equal(data.slots.length + data.competitions.length + data.commonGoals.length + data.volumes.length, 0);
    }
    const original = await read({ groupId: "g", planId: proposal.planId });
    assert.equal(original.data.commonGoals.length, 1);
    assert.equal(original.data.slots[0].planningEventId, "evt");
  });

  await t.test("unassigned group sessions remain planned without a personal execution after detach", async () => {
    const member = { ...b, planId: randomUUID() };
    const proposal = { ...publish, ...fresh(),
      add: [{ planId: member.planId, athleteId: "b", effectiveFrom: model.structure.start }] };
    await save({ ...proposal, confirmation: await confirmed(proposal) });
    const initial = await read(member);
    assert.equal(initial.matches[0].state, "NOT_APPLICABLE");
    const view = await api.readAnnualSeason({ ...member, athleteId: "b", label: "B", name: model.structure.name,
      start: model.structure.start, end: model.structure.end });
    assert.equal(view.season.planned.days, 0);
    assert.equal(view.season.planned.dives, null);
    assert.equal(initial.data.slots[0].planningEventId, undefined);
    await save({ ...member, action: "detach", expected: 1, requestId: randomUUID() });
    const detached = await read(member);
    assert.equal(detached.matches[0].state, "UNLINKED");
    assert.equal(detached.data.slots[0].id, model.slots[0].id);
    assert.equal((await read({ ...member, revision: 1 })).matches[0].state, "NOT_APPLICABLE");
  });

  await t.test("a group publication and an individual override cannot both win from the same preview", async () => {
    const member = { groupId: "g", planId: randomUUID() };
    const proposal = { ...publish, ...fresh(), add: [{ ...publish.add[0], planId: member.planId }] };
    await save({ ...proposal, confirmation: await confirmed(proposal) });
    const next = { ...proposal, expected: 1, requestId: randomUUID(), add: [],
      sections: { ...model, volumes: [{ week: "2027-01-04", volume: 90 }] } };
    const update = { ...next, confirmation: await confirmed(next) };
    const edit = { ...member, action: "edit", expected: 1, requestId: randomUUID(),
      changes: { volumes: { mode: "CUSTOM", value: [] } } };
    const race = await Promise.allSettled([save(update), save(edit)]);
    assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
    assert.match(race.find(r => r.status === "rejected")!.reason.message, /Conflit/);
    const head = await read(member);
    const template = await read({ groupId: "g", planId: proposal.planId });
    assert.equal(head.revision, 2);
    assert.equal(head.templateRevision, template.revision);
    assert.equal(head.modes.volumes, template.revision === 2 ? "INHERITED" : "CUSTOM");
    assert.equal(head.data.volumes[0]?.volume, template.revision === 2 ? 90 : undefined);
    assert.equal((await read({ ...member, revision: 1 })).data.volumes[0].volume, 50);
  });

  await t.test("the session and its schedule enforce the same scope, cancellation and dates", async () => {
    const direct = { ...model.slots[0], planningEventId: undefined, sessionId: "s" };
    const create = { ...fresh(), action: "create", athleteId: "a", goals: [], sections: { ...model, slots: [direct] } };
    await save(create);
    const ref = { groupId: "g", planId: create.planId };
    const denied = async () => {
      for (const sections of [model, create.sections])
        await assert.rejects(save({ ...create, ...fresh(), sections }), /inaccessible/);
    };
    await db.exec(`UPDATE "PlanningEvent" SET "cancelledAt"=now() WHERE id='evt'`);
    await denied();
    assert.equal((await read(ref)).matches[0].state, "COMPLETED");
    await db.exec(`UPDATE "PlanningEvent" SET "cancelledAt"=NULL WHERE id='evt';
      UPDATE "TrainingSession" SET status='CANCELLED' WHERE id='s'`);
    await denied();
    assert.equal((await read(ref)).matches[0].state, "COMPLETED");
    assert.equal((await read(ref)).matches[0].status, "CANCELLED");
    await db.exec(`UPDATE "TrainingSession" SET status='COMPLETED' WHERE id='s'`);
    await db.exec(`UPDATE "PlanningEvent" SET "cancelledAt"=NULL,"startsAt"='2027-01-02 01:00' WHERE id='evt'`);
    await denied();
    await db.exec(`UPDATE "PlanningEvent" SET "startsAt"='2027-01-01 01:00',"athleteId"='b' WHERE id='evt'`);
    await denied();
    assert.equal((await read(ref)).data.slots[0].sessionId, undefined);
    await db.exec(`UPDATE "PlanningEvent" SET "athleteId"=NULL WHERE id='evt';
      UPDATE "TrainingSession" SET "weekId"='wx' WHERE id='s'`);
    await denied();
    assert.equal((await read(a)).matches[0].state, "UNAVAILABLE");
    const unavailable = (await api.readAnnualBlock({ ...model.structure, ...a, athleteId: "a", label: "A" }, {})).metrics!;
    assert.equal(unavailable.total.missing, 1);
    assert.equal(unavailable.total.dives, null);
    assert.equal(unavailable.total.variance, null);
    const partial = await api.readAnnualSeason({ ...a, athleteId: "a", label: "A", name: model.structure.name,
      start: model.structure.start, end: model.structure.end });
    assert.equal(partial.season.missing, 1);
    assert.equal(partial.season.planned.unknown, 1);
    assert.equal(partial.season.completed.days, 0);
    assert.equal((await read(a)).data.slots[0].planningEventId, undefined);
    await db.exec(`UPDATE "TrainingSession" SET "weekId"='w' WHERE id='s'`);
    assert.equal((await read(ref)).matches[0].state, "COMPLETED");
  });

  await t.test("calendrier du groupe : séances liées ou autonomes, portée et compétitions de saison", async () => {
    await db.exec(`
      INSERT INTO "PlanningEvent"(id,"clubId","groupId","athleteId",type,title,"startsAt",duration) VALUES
        ('standalone','club','g',NULL,'TRAINING_SCHEDULE','À sec','2027-01-02 01:00',45),
        ('cancel','club','g',NULL,'TRAINING_SCHEDULE','Annulé','2027-01-02 15:00',90),
        ('other-group','club','g2',NULL,'TRAINING_SCHEDULE','Autre','2027-01-02 16:00',80),
        ('solo','club',NULL,'a','TRAINING_SCHEDULE','Individuel','2027-01-03 15:00',30),
        ('club-meet','club',NULL,NULL,'COMPETITION','Coupe','2027-01-04 15:00',120),
        ('other-meet','club','g2',NULL,'COMPETITION','Autre','2027-01-04 15:00',60),
        ('cancel-meet','club','g',NULL,'COMPETITION','Annulée','2027-01-04 15:00',60);
      UPDATE "PlanningEvent" SET "cancelledAt"=now() WHERE id IN ('cancel','cancel-meet');
      INSERT INTO "TrainingSession"(id,date,title,duration,"weekId","coachId",status)
        VALUES ('free','2027-01-03 12:00','Piscine',75,'w','c','READY'),
               ('cancelled','2027-01-03 14:00','Annulée',120,'w','c','CANCELLED');
    `);
    try {
      const context = await api.preparationContext("g","2026-12-31","2027-01-12");
      const schedule = await api.preparationSchedule("g","2026-12-31","2027-01-12");
      await assert.rejects(api.preparationSchedule("g2","2026-12-31","2027-01-12"), /inaccessible/);
      assert.deepEqual(Array.from(schedule, e => [e.date,e.duration]),
        [["2026-12-31",60],["2027-01-01",45],["2027-01-03",75]]);
      const typical = preparationTools.typicalWeek(schedule)!;
      assert.equal(typical.monday,"2026-12-28");
      assert.equal(typical.week[3].water,60);
      assert.equal(typical.week[4].dry,45);
      assert.equal(typical.week[4].start,"20:00");
      assert.equal(typical.week[6].start,"07:00");
      assert.equal(typical.week[6].water,75);
      assert.deepEqual(Array.from(context.meets, e => e.id), ["club-meet","meet"]);
      const prep = preparationTools.importCompetitions(preparationTools.emptyPreparation(),context.meets);
      prep.meets[0].priority = "A";
      assert.equal(preparationTools.importCompetitions(prep,context.meets),prep);
      assert.equal(prep.meets[0].priority,"A");
      const moved = preparationTools.importCompetitions(prep,[{ ...context.meets[0], date:"2027-01-05", end:"2027-01-05" }]);
      assert.equal(moved.meets.length,1);
      assert.equal(moved.meets[0].start,"2027-01-05");
      assert.equal(moved.meets[0].priority,"A");
      assert.equal(preparationTools.importCompetitions({ ...prep, excludedMeetIds:["club-meet"], meets:[] },context.meets).meets.length,1);
      const team = (await api.listAnnualPlans()).find(p => !p.athleteId && p.start === model.structure.start)!;
      await db.exec(`UPDATE "PlanningEvent" SET "competitionType"='ESPOIR' WHERE id='club-meet'`);
      const season = (await api.readAnnualSeason(team)).season;
      assert.equal(season.meets.filter(e => e.id === "club-meet").length,1);
      assert.equal(season.meets.find(e => e.id === "club-meet")?.competitionType,"ESPOIR");
      assert.equal(season.meets.find(e => e.id === "meet")?.competitionType,null);
      assert.equal(season.meets.some(e => e.id === "other-meet" || e.id === "cancel-meet"),false);
      assert.equal((await api.readAnnualCompetitions(team,{block:"block"})).competition.events.find(e => e.id === "club-meet")?.planned,true);
      await db.exec(`UPDATE "PlanningEvent" SET "cancelledAt"=now() WHERE id='club-meet'`);
      assert.equal((await api.readAnnualSeason(team)).season.competitionIds.includes("club-meet"),false);
    } finally {
      await db.exec(`DELETE FROM "TrainingSession" WHERE id IN ('free','cancelled');
        DELETE FROM "PlanningEvent" WHERE id IN ('standalone','cancel','other-group','solo','club-meet','other-meet','cancel-meet')`);
    }
  });

  await t.test("configuration, duplication, permissions, atomic enrolment and retries", async () => {
    const setup = api.configureAnnualPlan;
    const season = { ...model.structure, start: "2030-01-01", end: "2030-02-01", blocks: [] };
    const one = { ...fresh(), source: "blank" as const, origin: null, group: false, structure: season,
      participants: [{ athleteId: "a", planId: randomUUID(), effectiveFrom: season.start, custom: [] }] };
    const publishConfig = async (input: unknown) => setup(input, (await setup(input)).confirmation);
    assert.deepEqual(Array.from((await api.configurationRoster()).roster, r => r.athleteId), ["a", "b"]);
    full = false;
    await assert.rejects(setup(one), /FORBIDDEN/);
    full = true;
    await assert.rejects(setup({ ...one, participants: [{ ...one.participants[0], athleteId: "z" }] }), /inaccessible/);
    await assert.rejects(setup({ ...one, groupId: "g2" }), /inaccessible/);
    const personal = { groupId: "g", planId: one.planId };
    await assert.rejects(api.preparationContext("g2",season.start,season.end), /inaccessible/);
    const context = await api.preparationContext("g",season.start,season.end);
    assert.equal(context.meets.length,0);
    const { emptyPreparation } = preparationTools;
    const preparation = emptyPreparation();
    preparation.week[0] = { dry: 15, water: 90, start: "06:45", second: { dry: 0, water: 75, start: "17:45", equipment: "Plateforme partagée", custom: ["Plateforme partagée"] }, equipment: "Tremplin 1 m, 3 m fermé" };
    preparation.meets.push({ name:"Coupe", priority:"A", start:season.end, end:season.end,
      entries:[{ athleteId:"z", priority:"B" }] });
    await db.exec(`INSERT INTO "PlanningEvent"(id,"clubId","groupId",type,title,"startsAt")
      VALUES ('auto-cup','club','g','COMPETITION','Coupe du groupe','2030-01-14 18:00'),
             ('excluded-cup','club','g','COMPETITION','Coupe retirée','2030-01-15 18:00')`);
    preparation.excludedMeetIds = ["excluded-cup"];
    const imported = preparationTools.importCompetitions(preparation,(await api.preparationContext("g",season.start,season.end)).meets);
    const complete = { ...one, structure:{ ...season, preparation:imported } };
    await assert.rejects(setup(complete), /compétition/);
    preparation.meets[0].entries[0].athleteId = "a";
    const individual = await publishConfig(complete);
    const created = await read({ groupId:"g",planId:individual.planId });
    assert.deepEqual(Array.from(created.data.competitions),["auto-cup"]);
    const option = (await api.listAnnualPlans()).find(p => p.planId === individual.planId)!;
    assert.deepEqual(Array.from((await api.readAnnualSeason(option)).season.competitionIds),["auto-cup"]);
    assert.equal(created.data.structure.preparation?.week[0].water,90);
    assert.equal(created.data.structure.draft,true);
    assert.equal(created.data.slots[0].duration,105);
    assert.equal(created.data.slots[0].time,"06:45");
    assert.equal(created.data.slots[1].time,"17:45");
    assert.equal(created.data.slots[1].position,"P2");
    assert.equal(created.data.slots[1].date,created.data.slots[0].date);
    assert.equal(created.data.structure.preparation?.week[0].second?.custom?.[0],"Plateforme partagée");
    assert.equal(created.data.slots[1].equipment?.[0],"Plateforme partagée");
    assert.deepEqual(Array.from(created.data.slots[0].equipment ?? []), ["Tremplin 1 m","3 m fermé"]);
    assert.equal(created.data.slots[0].volume,null);
    assert.equal((await read({ groupId: "g", planId: individual.planId })).athleteId, "a");
    await assert.rejects(setup({ ...one, ...fresh() }), /déjà/);
    const template = { ...one, ...fresh(), group: true, participants: [] };
    await publishConfig(template);
    const origin = { planId: template.planId, revision: 1 };
    const late = { athleteId: "b", effectiveFrom: "2030-01-14", planId: randomUUID(), custom: ["volumes"] };
    const link = { ...template, ...fresh(), source: "link", origin,
      participants: [{ ...one.participants[0], planId: one.planId }, late] };
    const review = await setup(link);
    assert.equal(review.impacts[0].revision, 2);
    assert.equal(review.impacts[1].custom.join(), "volumes");
    await assert.rejects(setup({ ...link, participants: [late] }, review.confirmation), /Conflit/);
    assert.equal((await read(personal)).revision, 1);
    const results = await Promise.all([setup(link, review.confirmation), setup(link, review.confirmation)]);
    assert.equal(results[0].planId, results[1].planId);
    assert.equal((await read({ groupId: "g", planId: template.planId })).revision, 1);
    assert.equal((await read({ ...personal, revision: 1 })).templateId, null);
    assert.equal((await read(personal)).modes.slots, "CUSTOM");
    assert.equal((await read({ ...personal, planId: late.planId })).effectiveFrom, late.effectiveFrom);
    const update = { groupId: "g", planId: template.planId, action: "publish", expected: 1, requestId: randomUUID(), add: [],
      sections: { ...model, structure: season, slots: [], competitions: [], volumes: [{ week: "2030-01-14", volume: 90 }] } };
    await save({ ...update, confirmation: await confirmed(update) });
    assert.equal((await read({ ...personal, planId: late.planId })).data.volumes.length, 0);
    await assert.rejects(setup({ ...link, ...fresh() }), /Conflit/);
    const duplicate = { ...one, ...fresh(), participants: [{ ...one.participants[0], effectiveFrom: "2031-01-01" }],
      source: "previous", origin: { planId: a.planId, revision: 5 },
      structure: { ...model.structure, start: "2031-01-01", end: "2031-01-14", blocks: [] } };
    const copied = await publishConfig(duplicate);
    const plan = await read({ ...personal, planId: copied.planId });
    assert.equal(plan.data.slots[0].date, "2031-01-02");
    assert.equal(plan.data.slots[0].planningEventId, undefined);
    assert.equal(plan.goals.length, 0);
    assert.equal(plan.data.competitions.length, 0);
    const another = { ...duplicate, ...fresh(), source: "athlete", participants: [{ ...late, custom: [],
      planId: randomUUID(), effectiveFrom: duplicate.structure.start }] };
    assert.equal((await publishConfig(another)).athleteId, "b");
    await assert.rejects(setup({ ...another, origin: { planId: randomUUID(), revision: 1 } }), /inaccessible/);
    const batch = { ...template, ...fresh(), structure: { ...season, start: "2033-01-01", end: "2033-03-01" },
      participants: [{ ...late, custom: [], planId: randomUUID(), effectiveFrom: "2033-02-05" }] };
    const phase = { id: "p1", name: "Essai", start: batch.structure.start, end: batch.structure.end };
    await assert.rejects(setup({ ...batch, structure: { ...batch.structure, blocks: [
      { ...phase, id: "b1", phases: [phase, { ...phase, id: "p2" }] }
    ] } }), /chevauchement/);
    const collision = { ...batch, ...fresh(), participants: [{ ...batch.participants[0], planId: one.planId }] };
    await assert.rejects(publishConfig(collision), /Conflit/);
    await assert.rejects(read({ groupId: "g", planId: collision.planId }), /inaccessible/);
    const receipt = await publishConfig(batch);
    const source = await api.configurationSource({ groupId: "g", planId: batch.planId });
    const addOne = { ...batch, ...fresh(), source: "link", structure: source.structure,
      origin: { planId: batch.planId, revision: source.revision },
      participants: [{ ...one.participants[0], planId: randomUUID(), effectiveFrom: "2033-02-21" }] };
    const added = await publishConfig(addOne);
    assert.equal(added.planId, batch.planId);
    assert.equal(added.impacts.length, 1);
    assert.equal((await read({ ...personal, planId: added.impacts[0].planId })).weeks[0].start, "2033-02-21");
    assert.equal((await read({ ...personal, planId: batch.participants[0].planId })).revision, 1);
    await assert.rejects(setup({ ...addOne, ...fresh(), participants: [{ ...addOne.participants[0], planId: randomUUID() }] }), /déjà/);
    await assert.rejects(api.configurationSource({ groupId: "g2", planId: batch.planId }), /inaccessible/);
    assert.equal(receipt.impacts.length, 2);
    assert.equal((await read({ ...personal, planId: batch.participants[0].planId })).templateId, batch.planId);
  });
  await t.test("weekly calendar, group draft, links, explicit copy, restrictions and unique session workflow", async () => {
    const local = fresh();
    const init = { ...publish, ...local, add: publish.add.map(m => ({ ...m, planId: randomUUID() })) };
    await save({ ...init, confirmation: await confirmed(init) });
    const option = (await api.listAnnualPlans()).find(p => p.planId === local.planId)!;
    const week = async (number: number) => (await api.readAnnualWeek(option, { week: String(number) })).calendar;
    const original = await week(1);
    const modulesNavigation = await import("./annual-plan/navigation");
    const targetUrl = new URL(modulesNavigation.planHref(option, "week", 2, "block"), "http://localhost");
    const viaUrl = await api.readAnnualWeek(option, Object.fromEntries(targetUrl.searchParams));
    assert.equal(viaUrl.calendar.week.start, "2027-01-04");
    assert.equal(viaUrl.calendar.slots.length, 0);
    assert.equal((await week(0)).week.number, 1);
    assert.equal(original.slots[0].match.sessionId, "s");
    assert.equal(original.total.sessions, 1);
    assert.equal(original.total.initial.sessions, 1);
    assert.equal(original.total.adjusted.sessions, 1);
    assert.equal(original.choices.some(s => s.id === "sx"), false);
    await assert.rejects(api.readAnnualWeek({ ...option, groupId: "g2" }, {}));
    const owner = { ...local, requestId: randomUUID(), expected: 1, week: 1 };
    const extra = { ...model.slots[0], id: "sat", date: "2027-01-02", time: "10:00", planningEventId: undefined,
      equipment: ["1M", "3M"], content: "Éducatifs", volume: 20 };
    const add = { ...owner, change: { kind: "save", slot: extra } };
    assert.ok((await api.changeAnnualWeek(add)).saved);
    assert.equal((await read({ groupId:local.groupId,planId:init.add[0].planId })).revision,1);
    assert.equal((await week(1)).slots.length, 2);
    assert.equal((await week(1)).total.sessions, 1);
    await assert.rejects(api.changeAnnualWeek({ ...owner, expected: 2, change: { kind: "copy" } }));
    const copy = { ...owner, expected: 2, requestId: randomUUID(), change: { kind: "copy", destination: 2 } };
    const copyCheck = (await api.changeAnnualWeek(copy)).preview!;
    assert.equal(copyCheck.copies.length, 2);
    assert.equal((await week(2)).slots.length, 0);
    await api.changeAnnualWeek(copy, copyCheck.confirmation);
    const target = await week(2);
    assert.equal(target.slots.length, 2);
    assert.ok(target.slots.every(r => !r.slot.sessionId && !r.slot.planningEventId));
    const selective = { ...owner, week:2, expected:3, requestId:randomUUID(),
      change:{kind:"copy",source:1,destination:2,schedule:false,volume:false,focus:true} };
    const selection = (await api.changeAnnualWeek(selective)).preview!;
    assert.ok(selection.copies.every(c => c.replaceId));
    assert.equal((await week(2)).revision,3);
    assert.ok(target.slots.every(s => s.match.state === "UNLINKED"));
    assert.ok(target.slots.some(s => s.slot.date === "2027-01-09"));
    const duplicates = { ...copy, expected: 3, requestId: randomUUID() };
    const conflicts = (await api.changeAnnualWeek(duplicates)).preview!;
    assert.ok(conflicts.copies.every(c => c.reason?.includes("Conflit")));
    await assert.rejects(api.changeAnnualWeek(duplicates, copyCheck.confirmation));
    assert.equal((await week(2)).revision, 3);
    const partial = (await api.changeAnnualWeek({ ...copy, expected: 3, requestId: randomUUID(),
      change: { kind: "copy", destination: 3 } })).preview!;
    assert.equal(partial.copies.length, 2);
    assert.ok(partial.copies.every(c => c.reason), "the partial final week has no Thursday or Saturday");
    await assert.rejects(api.changeAnnualWeek({ ...owner, requestId: randomUUID(), expected: 3,
      change: { kind: "save", slot: { ...extra, id: "bad", sessionId: "sx" } } }));
    const schedule = { ...owner, expected: 3, requestId: randomUUID(), change: { kind: "schedule", id: "sat" } };
    const approval = (await api.changeAnnualWeek(schedule)).preview!;
    await api.changeAnnualWeek(schedule, approval.confirmation);
    await api.changeAnnualWeek(schedule, approval.confirmation);
    const pending = (await week(1)).slots.find(s => s.slot.id === "sat")!;
    assert.equal(pending.match.state, "SCHEDULED");
    assert.equal(pending.slot.planningEventId, schedule.requestId);
    await assert.rejects(api.changeAnnualWeek({ ...schedule, requestId: randomUUID(), expected: 4 }));
    assert.equal((await week(1)).choices.filter(c => c.id === schedule.requestId).length, 1);
    const created = randomUUID();
    try {
      await db.query(`INSERT INTO "TrainingSession"(id,date,title,duration,"weekId","coachId",status,"planningEventId")
        VALUES ($1,'2027-01-02 15:00','Eau',60,'w','c','DRAFT',$2)`, [created, schedule.requestId]);
      await assert.rejects(db.query(`INSERT INTO "TrainingSession"(id,date,title,duration,"weekId","coachId",status,"planningEventId")
        VALUES ($1,'2027-01-02 15:00','Eau',60,'w','c','DRAFT',$2)`, [randomUUID(), schedule.requestId]));
      assert.equal((await week(1)).slots.find(s => s.slot.id === "sat")?.match.sessionId, created);
      assert.equal((await week(1)).total.adjusted.sessions, 2);
      const direct = { ...extra, time: "22:00", sessionId: "s", date: "2026-12-31", position: "P2" };
      await assert.rejects(api.changeAnnualWeek({ ...owner, expected: 4, change: { kind: "save", slot: direct } }));
    } finally {
      await db.query('DELETE FROM "TrainingSession" WHERE id=$1', [created]);
    }
    const proposal = { ...owner, week:2, expected:(await week(2)).revision, requestId:randomUUID(),
      change:{kind:"prepare",items:[{id:target.slots[0].slot.id,title:"Brouillon hebdomadaire",volume:15}]} };
    const token = (await api.changeAnnualWeek(proposal)).preview!.confirmation;
    assert.equal((await week(2)).slots.filter(r => r.match.sessionId).length,0);
    await assert.rejects(api.changeAnnualWeek(proposal,"0".repeat(64)));
    await api.changeAnnualWeek(proposal,token);
    await api.changeAnnualWeek(proposal,token);
    const drafts = await db.query<{status:string}>(`SELECT status FROM "TrainingSession" WHERE title='Brouillon hebdomadaire'`);
    assert.equal(drafts.rows.length,1);
    assert.equal(drafts.rows[0].status,"DRAFT");
    assert.equal((await week(2)).slots.filter(r => r.match.sessionId).length,1);
    const release = await api.publishGroupSeason({ groupId:local.groupId,planId:local.planId },5);
    await api.publishGroupSeason({ groupId:local.groupId,planId:local.planId },5,{},release.confirmation);
    const personal = (await api.listAnnualPlans()).find(o => o.planId === init.add[0].planId)!;
    const personalWeek = async () => (await api.readAnnualWeek(personal, { week: "1" })).calendar;
    const apply = async (change: unknown) => {
      const cmd = { ...owner, planId: personal.planId, expected: (await personalWeek()).revision, requestId: randomUUID(), change };
      const before = (await api.changeAnnualWeek(cmd)).preview!;
      await api.changeAnnualWeek(cmd, before.confirmation);
    };
    const weeklyGoal = { ...goal, id: randomUUID(), week: model.structure.start, due: "2027-01-01",
      blockId: undefined, evaluationId: undefined };
    await apply({ kind: "goal", goal: weeklyGoal });
    assert.equal((await personalWeek()).goals[0].title, weeklyGoal.title);
    assert.equal((await week(1)).goals.length, 0);
    const slot = { ...extra, position: "P2", id: "sunday", date: "2027-01-03", volume: 12 };
    await apply({ kind: "save", slot });
    await apply({ kind: "save", slot: { ...slot, volume: 24, intensity:"Élevée", dryland:10,
      sessionType:"Technique", objectives:[{title:weeklyGoal.title,priority:"A"}] } });
    const tailored = (await personalWeek()).slots.find(r => r.slot.id === slot.id)!;
    assert.equal(tailored.slot.intensity,"Élevée");
    assert.equal(tailored.slot.objectives?.[0].priority,"A");
    assert.equal(tailored.adapted,true);
    assert.equal((await week(1)).roster.find(p => p.id === personal.planId)?.changes,1);
    assert.equal((await personalWeek()).slots.find(r => r.slot.id === slot.id)?.slot.volume, 24);
    assert.ok(!(await week(1)).slots.some(r => r.slot.id === slot.id));
    await apply({ kind: "remove", id: slot.id });
    assert.ok(!(await personalWeek()).slots.some(r => r.slot.id === slot.id));
    await apply({ kind: "removeGoal", id: weeklyGoal.id });
    assert.equal((await personalWeek()).goals.length, 0);

    const inherited = (await personalWeek()).inherited;
    await apply({kind:"notes",notes:"Bilan individuel"});
    assert.equal((await personalWeek()).notes,"Bilan individuel");
    assert.equal((await personalWeek()).inherited,inherited);
    assert.notEqual((await week(1)).notes,"Bilan individuel");
    const selected = (await personalWeek()).slots.filter(r => r.applicable).map(r => r.slot);
    assert.ok(selected.length >= 2);
    const batch = {kind:"batch",ids:selected.map(s => s.id),sessionType:"Technique",
      objective:{title:"Entrées",priority:"A"}};
    await assert.rejects(apply({...batch,ids:[...batch.ids,randomUUID()]}), /Créneau/);
    assert.equal((await personalWeek()).notes,"Bilan individuel");
    await apply(batch);
    const edited = await personalWeek();
    for (const s of selected) {
      const updated = edited.slots.find(r => r.slot.id === s.id)!.slot;
      assert.equal(updated.sessionType,"Technique");
      assert.equal(updated.objectives?.find(o => o.title === "Entrées")?.priority,"A");
      assert.equal(updated.volume,s.volume);
      assert.equal(updated.planningEventId,s.planningEventId);
      assert.equal(updated.sessionId,s.sessionId);
    }
    assert.ok(!(await week(1)).slots.some(r => r.slot.objectives?.some(o => o.title === "Entrées")));

    // Switch from the event to its session explicitly, then remove only the slot.
    const linked = (await personalWeek()).slots.find(r => r.match.sessionId === "s")!;
    await apply({ kind: "save", slot: { ...linked.slot, planningEventId: undefined, sessionId: "s" } });
    assert.equal((await personalWeek()).total.sessions, 1);
    assert.equal((await personalWeek()).slots.find(r => r.slot.id === linked.slot.id)?.slot.sessionId, "s");
    await apply({ kind: "remove", id: linked.slot.id });
    assert.equal((await personalWeek()).total.sessions, null);
    assert.equal((await week(1)).total.sessions, 1);
    assert.equal((await week(1)).restrictions.length, 0);
    const second = (await api.listAnnualPlans()).find(o => o.planId === init.add[1].planId)!;
    const assign = { ...owner, planId:personal.planId, expected:(await personalWeek()).revision,
      requestId:randomUUID(), change:{kind:"assign",sourcePlan:local.planId,sourceRevision:5,id:"sat"} };
    await assert.rejects(api.changeAnnualWeek({...assign,change:{...assign.change,sourcePlan:randomUUID()}}));
    await assert.rejects(api.changeAnnualWeek(assign),/Conflit/);
    const secondWeek = async () => (await api.readAnnualWeek(second,{week:"1"})).calendar;
    assert.equal((await secondWeek()).week.number,2);
    const uniqueSlot = { ...extra, id:randomUUID(), date:"2027-01-10", volume:37 };
    const savePersonal = {...owner,week:2,planId:personal.planId,requestId:randomUUID(),
      expected:(await personalWeek()).revision,change:{kind:"save",slot:uniqueSlot}};
    await api.changeAnnualWeek(savePersonal,(await api.changeAnnualWeek(savePersonal)).preview!.confirmation);
    const transfer = { ...owner,planId:second.planId,week:2,expected:(await secondWeek()).revision,
      requestId:randomUUID(),change:{kind:"assign",sourcePlan:personal.planId,sourceRevision:savePersonal.expected+1,id:uniqueSlot.id} };
    const checked = (await api.changeAnnualWeek(transfer)).preview!;
    await api.changeAnnualWeek(transfer,checked.confirmation);
    const imported = (await secondWeek()).slots.find(r => r.slot.date === uniqueSlot.date)!;
    assert.equal(imported.slot.volume,37);
    assert.notEqual(imported.slot.id,uniqueSlot.id);
    assert.ok(!imported.slot.sessionId && !imported.slot.planningEventId);
    const readDistribution = async () => (await api.readAnnualWeek(personal,{week:"2"})).calendar;
    const missingVolume = {...uniqueSlot,volume:null,dryland:10};
    const clear = {...savePersonal,expected:(await readDistribution()).revision,requestId:randomUUID(),
      change:{kind:"save",slot:missingVolume}};
    await api.changeAnnualWeek(clear,(await api.changeAnnualWeek(clear)).preview!.confirmation);
    const beforeDistribution = await readDistribution();
    const suggestion = beforeDistribution.slots.find(r => r.slot.id === uniqueSlot.id)!.proposal;
    assert.ok(suggestion != null);
    const distribute = {...clear,expected:beforeDistribution.revision,requestId:randomUUID(),
      change:{kind:"batch",ids:[uniqueSlot.id],distribute:true}};
    const confirmation = (await api.changeAnnualWeek(distribute)).preview!.confirmation;
    assert.equal((await readDistribution()).slots.find(r => r.slot.id === uniqueSlot.id)?.slot.volume,null);
    await api.changeAnnualWeek(distribute,confirmation);
    await api.changeAnnualWeek(distribute,confirmation);
    assert.equal((await readDistribution()).slots.find(r => r.slot.id === uniqueSlot.id)?.slot.volume,suggestion);
    assert.equal((await secondWeek()).slots.find(r => r.slot.id === imported.slot.id)?.slot.volume,37);
    await assert.rejects(api.readAnnualWeek({ ...second, athleteId: "a" }, {}));
    full = false;
    try {
      await assert.rejects(api.readAnnualWeek(option, { week: "1" }), /FORBIDDEN/);
      await assert.rejects(api.changeAnnualWeek(schedule, approval.confirmation), /FORBIDDEN/);
    } finally {
      full = true;
    }
  });
  await t.test("individual panel undo restores only the latest coach draft and keeps the published season", async () => {
    const { planId,groupId,requestId } = fresh();
    const key = { planId,groupId };
    await save({ ...key,requestId,action:"create",athleteId:"a",sections:model,goals:[] });
    await api.manageAnnualSeason(key,1,"publish");
    await api.manageAnnualSeason(key,1,"unlock");
    const change = { ...key,expected:1,requestId:randomUUID(),
      volumes:[{ week:"2027-01-04",volume:0,sessions:2,notes:"Coordination" }] };
    await api.changeAnnualSeason(change);
    await assert.rejects(api.undoGroupDraft(key,2,randomUUID()),/Conflit/);
    assert.equal(await api.undoGroupDraft(key,2,change.requestId),3);
    assert.deepEqual((await read(key)).data.volumes,model.volumes);
    assert.deepEqual((await api.readPublishedSeason(key,1)).volumes,model.volumes);
    await assert.rejects(api.undoGroupDraft(key,2,change.requestId),/Conflit/);
  });

  await t.test("publication pins the authorized revision, locks writes and preserves history", async () => {
    const { planId, groupId, requestId } = fresh();
    const key = { planId, groupId };
    await save({ ...key, requestId, action:"create", athleteId:"a", sections:model, goals:[] });
    const edit = { ...key, expected:1, requestId:randomUUID(), structure:{ ...model.structure, name:"Été" } };
    full = false;
    try { await assert.rejects(api.manageAnnualSeason(key,1,"publish"), /FORBIDDEN/); }
    finally { full = true; }
    await assert.rejects(api.manageAnnualSeason({ ...key,groupId:"g2" },1,"publish"));
    await api.manageAnnualSeason(key,1,"lock");
    await assert.rejects(api.changeAnnualSeason(edit), /verrouillé/);
    const first = await api.manageAnnualSeason(key,1,"publish");
    assert.ok(first.locked);
    assert.equal(first.publications.length,1);
    await assert.rejects(api.manageAnnualSeason(key,1,"publish"));
    await assert.rejects(api.changeAnnualSeason(edit), /verrouillé/);
    await api.manageAnnualSeason(key,1,"unlock");
    await api.changeAnnualSeason(edit);
    await assert.rejects(api.readPublishedSeason(key,2));
    await assert.rejects(api.manageAnnualSeason(key,1,"publish"));
    const second = await api.manageAnnualSeason(key,2,"publish");
    assert.equal(second.publications.length,2);
    assert.ok(second.publications[0].author);
    assert.ok((await api.manageAnnualSeason(key,2,"archive")).archived);
    await assert.rejects(api.manageAnnualSeason(key,2,"unlock"));
    assert.ok((await api.manageAnnualSeason(key,2,"restore")).locked);
    assert.equal((await api.readPublishedSeason(key,1)).structure.name,model.structure.name);
    assert.equal((await api.readPublishedSeason(key,2)).structure.name,"Été");
  });
  await t.test("block priorities preserve zero, drafts, overrides and version checks", async () => {
    const root = fresh();
    const attached = { athleteId:"a", planId:randomUUID(), effectiveFrom:model.structure.start };
    const proposal = { ...root, expected:0, action:"publish", sections:model, add:[attached] };
    await save({ ...proposal, confirmation:await confirmed(proposal) });
    const owner = { planId:root.planId, groupId:root.groupId };
    const child = { ...owner, planId:attached.planId };
    const team = { ...owner, athleteId:null, ...model.structure,label:"G" };
    const person = { ...team, ...child, athleteId:"a" };
    const view = async (p:typeof team | typeof person) => (await api.readAnnualBlock(p,{block:"block"})).metrics!;
    const original = await view(team);
    assert.equal(original.columns.length,2);
    for (const length of [3,5,15]) {
      const start = "2040-01-02";
      const end = new Date(Date.parse(start)+(length*7-1)*86400000).toISOString().slice(0,10);
      const block = { id:"window", name:"Plage", start, end, phases:[
        {id:"first",name:"Phase 1",start,end},
      ] };
      const structure = { ...model.structure, start, end, weekStartsOn:1 as const, blocks:[block] };
      const identity = {...fresh(), athleteId:"a"};
      const option = {...identity, label:"A", ...structure};
      const sections = {...model,structure,slots:[],volumes:[],competitions:[]};
      await save({ ...identity, action:"create",sections,goals:[] });
      const matrix = (await api.readAnnualBlock(option,{block:block.id})).metrics!;
      assert.equal(matrix.columns.length,length);
      assert.ok(matrix.columns.every(c => c.phases[0] === "Phase 1" && c.dives === null && c.actualHours === null));
      assert.equal(matrix.columns.at(-1)?.end,end);
    }
    const levels = original.columns.map((c,i) => ({week:c.weekStart,value:i === 0 ? 0 : 3}));
    assert.deepEqual(levels.map(l => l.week),["2026-12-30","2027-01-04"]);
    const blockPlan = {id:"block",objective:"Position",capabilities:[{id:"entry",label:"Entrée",area:"technical",levels}]};
    const command = {...owner,expected:1,requestId:randomUUID(),blockPlan};
    await assert.rejects(api.changeAnnualSeason({...command,blockPlan:{...blockPlan,id:"unknown"}}));
    const outside = {week:"2027-01-11",value:2};
    const entry = blockPlan.capabilities[0];
    await assert.rejects(api.changeAnnualSeason({...command,blockPlan:{...blockPlan,capabilities:[{...entry,levels:[outside]}]}}));
    await assert.rejects(api.changeAnnualSeason({...command,blockPlan:{...blockPlan,capabilities:[{...blockPlan.capabilities[0],levels:[...levels,levels[0]]}]}}));
    await assert.rejects(api.changeAnnualSeason({...command,blockPlan:{...blockPlan,capabilities:[{...blockPlan.capabilities[0],levels:[{week:levels[0].week,value:4}]}]}}));
    await api.changeAnnualSeason(command);
    await api.changeAnnualSeason(command);
    await assert.rejects(api.changeAnnualSeason({...command,requestId:randomUUID()}),/Conflit/);
    const draft = await view(team);
    assert.equal(draft.block.capabilities?.[0].levels[0].value,0);
    const workspace = await api.readAnnualSeason(team,false,{tab:"block",block:"block"});
    assert.equal(workspace.season.revision,draft.revision);
    assert.equal(workspace.season.affected,1);
    assert.notEqual(workspace.season.publications[0]?.revision,draft.revision);
    assert.deepEqual(workspace.metrics?.columns,draft.columns);
    assert.deepEqual(workspace.metrics?.block,draft.block);
    assert.equal((await view(person)).block.capabilities,undefined);
    const review = await api.publishGroupSeason(owner,2);
    await api.publishGroupSeason(owner,2,{},review.confirmation);
    const received = await view(person);
    assert.ok(received.inherited);
    const custom = {...blockPlan,capabilities:[{...blockPlan.capabilities[0],hidden:true,levels:levels.slice(0,1)}]};
    await api.changeAnnualSeason({...child,requestId:randomUUID(),expected:received.revision,blockPlan:custom});
    const edited = await view(person);
    assert.equal(edited.inherited,false);
    assert.equal(edited.block.capabilities?.[0].hidden,true);
    assert.equal(edited.block.capabilities?.[0].levels.length,1);
    assert.equal(edited.template?.capabilities?.[0].levels.length,levels.length);
    assert.equal(edited.block.capabilities?.[0].levels[0].value,0);
    assert.equal(edited.block.capabilities?.[0].levels[1],undefined);
    assert.equal(edited.block.phases[0].name,original.block.phases[0].name);
    await api.manageAnnualSeason(child,edited.revision,"lock");
    assert.equal((await view(person)).readOnly,true);
    await assert.rejects(api.changeAnnualSeason({...child,requestId:randomUUID(),expected:edited.revision,blockPlan}));
  });
  await t.test("season editor checks goals, access, deferred publication and local overrides", async () => {
    const root = fresh();
    const attached = { athleteId:"a", planId:randomUUID(), effectiveFrom:model.structure.start };
    const proposal = { ...root, expected:0, action:"publish", sections:model, add:[attached] };
    await save({ ...proposal, confirmation:await confirmed(proposal) });
    const owner = { planId:root.planId, groupId:root.groupId };
    const child = { ...owner, planId:attached.planId };
    const change = { ...child, requestId:randomUUID(), expected:1, goals:[{ ...goal, kind:"PROCESS", competitionId:"meet" }] };
    full = false;
    try { await assert.rejects(api.changeAnnualSeason(change), /FORBIDDEN/); } finally { full = true; }
    await assert.rejects(api.changeAnnualSeason({ ...change, groupId:"g2" }), /inaccessible/);
    await assert.rejects(api.changeAnnualSeason({ ...change, goals:[{ ...goal, competitionId:"foreign-meet" }] }));
    assert.equal((await read(child)).revision,1);
    const custom = { ...model.structure, name:"Adaptation", blocks:model.structure.blocks.map(b => ({
      ...b, end:"2027-01-09", type:"Préparation spécifique", objective:"Conserver la précision"
    })) };
    try {
      full = false;
      await assert.rejects(api.changeAnnualSeason({ ...change,structure:custom }));
    } finally { full = true; }
    const collision = { ...custom,blocks:[...custom.blocks,{ ...custom.blocks[0],id:"overlap" }] };
    await assert.rejects(api.changeAnnualSeason({ ...change,requestId:randomUUID(),structure:collision }));
    assert.equal((await read(child)).revision,1);
    const own = await api.changeAnnualSeason({ ...change, structure:custom });
    assert.equal(own.saved?.revision,2);
    const collective = { ...owner, requestId:randomUUID(), expected:1,
      structure:{ ...model.structure, name:"Collectif" }, goals:[{ ...goal, id:"team-goal", evaluationId:undefined, kind:"OUTCOME" }] };
    assert.equal((await api.changeAnnualSeason(collective)).saved.revision,2);
    assert.equal((await read(child)).revision,2);
    const preview = await api.publishGroupSeason(owner,2);
    assert.equal(preview.impacts[0].custom.join(),"structure");
    assert.equal(preview.conflicts,1);
    const keep = { [child.planId]:[preview.impacts[0].issues[0].id+":local"] };
    const resolved = await api.publishGroupSeason(owner,2,keep);
    assert.equal(resolved.compatibleDrafts,1);
    await api.manageAnnualSeason(child,2,"lock");
    await assert.rejects(api.publishGroupSeason(owner,2,{},preview.confirmation),/Conflit/);
    assert.equal((await read(owner)).revision,2);
    const blocked = await api.publishGroupSeason(owner,2);
    assert.match(blocked.impacts[0].problem ?? "",/verrouillé/);
    await assert.rejects(api.publishGroupSeason(owner,2,{},blocked.confirmation),/Conflit/);
    await api.manageAnnualSeason(child,2,"unlock");
    await api.publishGroupSeason(owner,2,keep,resolved.confirmation);
    const linked = await read(child);
    assert.equal(linked.revision,4);
    await assert.rejects(api.readPublishedSeason(child,4));
    const pinned = await api.readPublishedSeason(child,3);
    assert.equal(pinned.templateRevision,2);
    assert.deepEqual(pinned.structure.blocks,model.structure.blocks);
    assert.equal(pinned.goals.length,1);
    await api.manageAnnualSeason(owner,2,"unlock");
    assert.deepEqual(linked.data.structure.blocks,custom.blocks);
    assert.deepEqual((await read(owner)).data.structure.blocks,model.structure.blocks);
    assert.deepEqual(linked.data.competitions,model.competitions);
    assert.equal(linked.data.structure.name,"Adaptation");
    assert.equal(linked.goals[0].kind,"PROCESS");
    assert.equal(linked.data.commonGoals[0].kind,"OUTCOME");
    assert.equal(linked.data.slots[0].planningEventId,"evt");
    assert.equal(linked.data.volumes[0].volume,50);
    await assert.rejects(api.changeAnnualSeason(change), /Conflit/);
    await api.changeAnnualSeason({ ...child, expected:linked.revision, requestId:randomUUID(), goals:[] });
    assert.equal((await read(child)).goals.length,0);
  });

  await t.test("a personal draft stays private across successive releases and independent edits follow stable ids", async () => {
    const root = fresh();
    const owner = { planId:root.planId,groupId:root.groupId };
    const child = { ...owner,planId:randomUUID() };
    const seed = { ...publish,...root,add:[{ planId:child.planId, athleteId:"a",effectiveFrom:model.structure.start }] };
    await save({ ...seed,confirmation:await confirmed(seed) });
    const release = async (expected:number) => {
      const preview = await api.publishGroupSeason(owner,expected);
      assert.equal(preview.canPublish,true);
      await api.publishGroupSeason(owner,expected,{},preview.confirmation);
    };
    await release(1);
    await api.manageAnnualSeason(owner,1,"unlock");
    const custom = { ...model.structure, blocks:model.structure.blocks.map(b => ({ ...b,name:"Local" })) };
    await api.changeAnnualSeason({ ...child,expected:2,requestId:randomUUID(),structure:custom,goals:[goal] });
    const structure = { ...model.structure,blocks:model.structure.blocks.map(b => ({ ...b,objective:"Force" })) };
    await api.changeAnnualSeason({ ...owner,expected:1,requestId:randomUUID(),structure });
    const preview = await api.publishGroupSeason(owner,2);
    assert.equal(preview.conflicts,0);
    assert.equal(preview.compatibleDrafts,1);
    assert.equal(preview.changes.length,1);
    assert.equal(preview.changes[0].fields[0].after,"Force");
    assert.equal(preview.weekCount,2);
    assert.equal((await read(child)).revision,3);
    await release(2);
    const published = await api.readPublishedSeason(child,4);
    assert.equal(published.structure.blocks[0].name,model.structure.blocks[0].name);
    assert.equal(published.structure.blocks[0].objective,"Force");
    assert.equal(published.goals.length,0);
    const head = await read(child);
    assert.equal(head.revision,5);
    assert.equal(head.goals[0].title,goal.title);
    assert.equal(head.data.structure.blocks[0].name,"Local");
    assert.equal(head.data.structure.blocks[0].objective,"Force");
    await assert.rejects(api.readPublishedSeason(child,5));
    await api.manageAnnualSeason(owner,2,"unlock");
    const updated = { ...structure,blocks:structure.blocks.map(b => ({ ...b,name:"Collectif" })) };
    await api.changeAnnualSeason({ ...owner,expected:2,requestId:randomUUID(),structure:updated });
    const conflict = await api.publishGroupSeason(owner,3);
    assert.equal(conflict.conflicts,1);
    assert.equal(conflict.canPublish,false);
    await assert.rejects(api.publishGroupSeason(owner,3,{},conflict.confirmation),/Conflit/);
    const issue = conflict.impacts[0].unresolved[0];
    assert.equal(issue.current,"Local");
    assert.equal(issue.incoming,"Collectif");
    const decisions = { [child.planId]:[issue.id+":group"] };
    const accepted = await api.publishGroupSeason(owner,3,decisions);
    assert.ok(accepted.canPublish);
    await api.publishGroupSeason(owner,3,decisions,accepted.confirmation);
    assert.equal((await read(child)).data.structure.blocks[0].name,"Collectif");
    assert.equal((await read(child)).goals.length,1);
    assert.equal((await api.readPublishedSeason(child,6)).goals.length,0);
    await assert.rejects(api.readPublishedSeason(child,7));
    assert.equal((await read({ ...child,revision:3 })).data.structure.blocks[0].name,"Local");
  });

  await t.test("group volume and goal undo only applies to the last unpublished request", async () => {
    const root = fresh();
    const key = { groupId:root.groupId,planId:root.planId };
    const proposal = { ...publish,...root,add:[] };
    await save({ ...proposal,confirmation:await confirmed(proposal) });
    const change = { ...key, expected:1, requestId:randomUUID(), volumes:[{ week:"2027-01-04",volume:0,
        objective:"Stabiliser les entrées",notes:"Révision vidéo",sessions:3 }],
      strength:[{ week:"2027-01-04",focus:"Mobilité" }],
      goals:[{ ...goal, evaluationId:undefined }] };
    await api.changeAnnualSeason(change);
    const draft = await read(key);
    assert.equal(draft.data.volumes[0].volume,0);
    assert.equal(draft.data.volumes[0].sessions,3);
    assert.equal(draft.data.volumes[0].notes,"Révision vidéo");
    assert.equal(draft.data.strength[0].focus,"Mobilité");
    assert.equal(draft.data.commonGoals.length,1);
    assert.equal((await api.publishGroupSeason(key,2)).count,0);
    await assert.rejects(api.undoGroupDraft(key,2,randomUUID()),/Conflit/);
    assert.equal(await api.undoGroupDraft(key,2,change.requestId),3);
    assert.equal((await read(key)).data.volumes[0].volume,50);
    assert.equal((await read(key)).data.commonGoals.length,0);
    await assert.rejects(api.undoGroupDraft(key,2,change.requestId),/Conflit/);
    const periods = [{ id:randomUUID(),name:"Préparation",start:model.structure.start,end:model.structure.end }];
    const final = { ...change, expected:3,expectedPublication:null,requestId:randomUUID(),structure:{...model.structure,periods} };
    await assert.rejects(api.changeAnnualSeason({ ...final,structure:{...model.structure,periods:[...periods,{...periods[0],id:randomUUID()}]} }),/chevauchement/);
    assert.equal((await read(key)).revision,3);
    await api.changeAnnualSeason(final);
    const preview = await api.publishGroupSeason(key,4);
    await api.publishGroupSeason(key,4,{},preview.confirmation);
    assert.deepEqual((await read(key)).data.structure.periods,periods);
    await api.manageAnnualSeason(key,4,"unlock");
    await assert.rejects(api.changeAnnualSeason({ ...final,expected:4,requestId:randomUUID(),structure:model.structure }),/Conflit/);
    await assert.rejects(api.undoGroupDraft(key,4,final.requestId),/Conflit/);
  });

  await t.test("five isolated group drafts, two releases, explicit inheritance and transactional rollback", async () => {
    const root = fresh();
    const owner = { groupId:root.groupId, planId:root.planId };
    const seed = { ...publish, ...root, add:publish.add.map(m => ({ ...m,planId:randomUUID() })) };
    await save({ ...seed,confirmation:await confirmed(seed) });
    const children = seed.add.map(m => ({ ...owner,planId:m.planId }));
    const release = async (revision: number) => {
      const before = await api.publishGroupSeason(owner,revision);
      return api.publishGroupSeason(owner,revision,{},before.confirmation);
    };
    assert.equal((await release(1)).count,2);
    await assert.rejects(release(1),/Conflit/);
    const edit = { ...owner,expected:1,requestId:randomUUID(),structure:model.structure };
    await assert.rejects(api.changeAnnualSeason(edit),/verrouillé/);
    await api.manageAnnualSeason(owner,1,"unlock");
    let structure = { ...model.structure, blocks:[] as typeof model.structure.blocks };
    for (let i=0; i<5; i++) {
      const day = "2027-01-0"+(i+1);
      structure = { ...structure, blocks:[...structure.blocks,{ id:"new-"+i,name:"Bloc "+i,start:day,end:day,phases:[] }] };
      const update = { ...edit,expected:i+1,requestId:randomUUID(),structure };
      assert.equal((await api.changeAnnualSeason(update)).saved.revision,i+2);
      assert.equal((await api.changeAnnualSeason(update)).saved.revision,i+2);
      assert.equal((await read(owner)).data.structure.blocks.length,i+1);
      for (const child of children) assert.equal((await read(child)).revision,2);
    }
    const check = await api.publishGroupSeason(owner,6);
    assert.equal(check.count,2);
    assert.equal(check.changes.length,7);
    assert.equal((await api.readPublishedSeason(children[1],2)).templateRevision,1);
    await api.changeAnnualSeason({ ...children[0],requestId:randomUUID(),expected:2,structure:{ ...model.structure,name:"Locale" } });
    await assert.rejects(api.publishGroupSeason(owner,6,{},check.confirmation),/Conflit/);
    assert.equal((await read(children[1])).revision,2);
    await api.manageAnnualSeason(children[0],3,"publish");
    await api.manageAnnualSeason(children[0],3,"unlock");
    const preserve = await api.publishGroupSeason(owner,6);
    assert.equal(preserve.count,2);
    assert.equal(preserve.conflicts,0);
    const decisions = {};
    const accept = await api.publishGroupSeason(owner,6,decisions);
    assert.equal(accept.count,2);
    await assert.rejects(api.publishGroupSeason(owner,6,{ [children[0].planId]:["structure"] },preserve.confirmation));
    full = false;
    try { await assert.rejects(api.publishGroupSeason(owner,6,decisions,accept.confirmation),/FORBIDDEN/); }
    finally { full = true; }
    await db.exec(`CREATE FUNCTION abort_release() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'interruption'; END $$;
      CREATE TRIGGER abort_release BEFORE INSERT ON "AnnualPublication" FOR EACH ROW EXECUTE FUNCTION abort_release();`);
    try {
      await assert.rejects(api.publishGroupSeason(owner,6,decisions,accept.confirmation),/interruption/);
      assert.equal((await read(children[0])).revision,3);
      assert.equal((await read(children[1])).revision,2);
      await assert.rejects(api.readPublishedSeason(owner,6));
    } finally {
      await db.exec('DROP TRIGGER abort_release ON "AnnualPublication"; DROP FUNCTION abort_release();');
    }
    await api.publishGroupSeason(owner,6,decisions,accept.confirmation);
    await assert.rejects(api.publishGroupSeason(owner,6,decisions,accept.confirmation),/Conflit/);
    assert.equal((await api.readPublishedSeason(children[0],4)).structure.blocks.length,5);
    assert.equal((await api.readPublishedSeason(children[0],3)).structure.name,"Locale");
    assert.equal((await api.readPublishedSeason(children[1],3)).templateRevision,6);
    assert.equal((await api.readPublishedSeason(owner,1)).structure.blocks.length,1);
  });

  await t.test("group removal keeps independent revisions, custom values and late enrolments", async () => {
    const owner = fresh();
    const target = { groupId:owner.groupId, planId:owner.planId };
    const a = { groupId:owner.groupId, planId:randomUUID() };
    const b = { groupId:owner.groupId, planId:randomUUID() };
    const proposal = { ...owner, action:"publish", expected:0, sections:model, add:[
      { planId:a.planId, athleteId:"a", effectiveFrom:model.structure.start },
      { planId:b.planId, athleteId:"b", effectiveFrom:"2027-01-04" }
    ] };
    await save({ ...proposal, confirmation:await confirmed(proposal) });
    const stale = await api.deleteAnnualPlan(target);
    await save({ ...a, action:"edit", requestId:randomUUID(), expected:1, goals:[goal],
      changes:{ volumes:{ mode:"CUSTOM", value:[{week:"2027-01-04",volume:0}] } } });
    const before = await read(a);
    const late = await read(b);
    await assert.rejects(api.deleteAnnualPlan(target,stale.confirmation), /Conflit/);
    const preview = await api.deleteAnnualPlan(target);
    assert.notEqual(preview.confirmation,preview.cascadeConfirmation);
    await api.manageAnnualSeason(b,1,"lock");
    await assert.rejects(api.deleteAnnualPlan(target,preview.confirmation), /verrouillé/);
    assert.equal((await read(a)).revision,before.revision);
    assert.equal((await read(target)).revision,1);
    await api.manageAnnualSeason(b,1,"unlock");
    // The group write happens last. Rejecting it must roll back both detachments.
    await api.manageAnnualSeason(target,1,"lock");
    await assert.rejects(api.deleteAnnualPlan(target,preview.confirmation), /Conflit/);
    assert.equal((await read(a)).templateId,target.planId);
    assert.equal((await read(b)).revision,late.revision);
    await api.manageAnnualSeason(target,1,"unlock");
    const deleted = await api.deleteAnnualPlan(target,preview.confirmation);
    assert.ok(deleted.preservedPlanId === a.planId || deleted.preservedPlanId === b.planId);
    await assert.rejects(read(target), /inaccessible/);
    const options = await api.listAnnualPlans();
    assert.ok(!options.some(p => p.planId === target.planId));
    for (const child of [a,b]) {
      const item = options.find(p => p.planId === child.planId);
      assert.ok(item);
      assert.equal(item.templateId,null);
    }
    const kept = await read(a);
    const other = await read(b);
    assert.equal(kept.templateId,null);
    assert.equal(other.templateId,null);
    assert.equal(kept.revision,before.revision+1);
    assert.deepEqual(kept.data,before.data);
    assert.deepEqual(kept.goals,before.goals);
    assert.equal(kept.data.volumes[0].volume,0);
    assert.deepEqual(other.data,late.data);
    assert.equal(other.effectiveFrom,late.effectiveFrom);
    assert.equal(other.data.slots.length,0);
    assert.equal((await read({ ...a, revision:1 })).templateId,target.planId);
    await save({ ...a, action:"edit", requestId:randomUUID(), expected:kept.revision,
      changes:{ volumes:{ mode:"CUSTOM", value:[] } } });
    assert.deepEqual((await read(b)).data,late.data);
  });

  await t.test("confirmed deletion frees the same group, members and dates without touching unrelated plans", async () => {
    const structure = { ...model.structure, start: "2042-09-01", end: "2043-08-31", blocks: [] };
    const create = async (group: boolean, ids: string[]) => {
      const input = { ...fresh(), structure, group, source: "blank", origin: null,
        participants: ids.map(athleteId => ({ athleteId, planId: randomUUID(), effectiveFrom: structure.start, custom: [] })) };
      const preview = await api.configureAnnualPlan(input);
      return api.configureAnnualPlan(input, preview.confirmation);
    };
    const team = await create(true, ["a"]);
    const target = { groupId: "g", planId: team.planId };
    const individual = await create(false, ["b"]);
    const personal = { ...target, planId: individual.planId };
    const previous = await api.deleteAnnualPlan(target);
    assert.deepEqual(Array.from(previous.attached), ["a"]);
    assert.equal((await read(target)).revision, 1);
    await assert.rejects(create(true, ["a"]), /chevauche/);
    await assert.rejects(api.deleteAnnualPlan(target, ""), /Conflit/);
    await assert.rejects(api.deleteAnnualPlan({ ...target, groupId: "g2" }, previous.confirmation), /inaccessible/);
    await assert.rejects(api.deleteAnnualPlan(personal, previous.confirmation), /Conflit/);
    full = false;
    await assert.rejects(api.deleteAnnualPlan(target, previous.confirmation), /FORBIDDEN/);
    full = true;
    const linked = { ...target, planId: team.impacts.find(p => p.athleteId === "a")!.planId };
    await save({ ...fresh(), planId: linked.planId, action: "edit", expected: 1,
      changes: { volumes: { mode: "CUSTOM", value: [] } } });
    await assert.rejects(api.deleteAnnualPlan(target, previous.confirmation), /Conflit/);
    assert.equal((await read(linked)).revision, 2);
    const confirmation = (await api.deleteAnnualPlan(target)).cascadeConfirmation!;
    await api.deleteAnnualPlan(target, confirmation);
    await assert.rejects(read(target), /inaccessible/);
    await assert.rejects(read({ ...linked, revision: 1 }), /inaccessible/);
    await assert.rejects(api.configurationSource(target), /inaccessible/);
    await assert.rejects(api.readOwnRestrictions(linked), /inaccessible/);
    assert.equal((await read(personal)).revision, 1);
    const listed = await api.listAnnualPlans();
    assert.ok(!listed.some(p => p.planId === target.planId || p.planId === linked.planId));
    const replacement = await create(true, ["a"]);
    assert.notEqual(replacement.planId, target.planId);
    await assert.rejects(api.deleteAnnualPlan(target, confirmation), /inaccessible/);
    assert.equal((await read({ ...target, planId: replacement.planId })).revision, 1);
    const history = await db.query(`SELECT revision FROM "AnnualPlanRevision" WHERE "planId"=$1`, [linked.planId]);
    assert.equal(history.rows.length, 2);
    const receipt = await api.deleteAnnualPlan(personal);
    assert.equal(receipt.attached.length, 0);
    await api.deleteAnnualPlan(personal, receipt.confirmation);
    assert.equal((await create(false, ["b"])).athleteId, "b");
    assert.deepEqual(await existing(), before);
  });

  await t.test("coach guard, membership, club, principal, event, session and evaluation IDs", async () => {
    const create = { ...fresh(), action: "create", athleteId: "a", sections: model, goals: [] };
    full = false;
    await assert.rejects(save(create), /FORBIDDEN/);
    await assert.rejects(read(a), /FORBIDDEN/);
    await assert.rejects(api.listAnnualPlans(), /FORBIDDEN/);
    await assert.rejects(api.readAnnualBlock({ ...model.structure, ...a, athleteId: "a", label: "A" }, {}), /FORBIDDEN/);
    full = true;
    const coach = principal;
    principal = { ...coach, user: { id: "ua", email: "ua@example.test" } };
    await assert.rejects(read(a), /inaccessible/);
    assert.equal((await api.listAnnualPlans()).length, 0);
    principal = { ...coach, user: { ...coach.user, email: "stale@example.test" } };
    await assert.rejects(save(first), /inaccessible/);
    principal = { clubId: "other", user: { id: "ux", email: "ux@example.test" }, coach: { id: "x" } };
    await assert.rejects(read({ ...a, groupId: "foreign" }), /inaccessible/);
    await assert.rejects(save({ ...create, groupId: "foreign" }), /inaccessible/);
    const foreign = { ...fresh(), groupId: "foreign", action: "create", athleteId: "z", goals: [],
      sections: { ...model, competitions: [], slots: [] } };
    await save(foreign);
    principal = coach;
    assert.ok((await api.listAnnualPlans()).every(p => p.groupId === "g"));
    const source = { groupId: "g", planId: foreign.planId, revision: 1 };
    await assert.rejects(read(source), /inaccessible/);
    await assert.rejects(save({ ...fresh(), action: "copy", source, athleteId: "a" }), /inaccessible/);
    await assert.rejects(save({ ...fresh(), planId: foreign.planId, action: "detach", expected: 1 }), /inaccessible/);
    await assert.rejects(preview({ ...publish, expected: 1, planId: foreign.planId, add: [] }), /inaccessible/);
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
