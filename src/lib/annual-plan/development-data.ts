import { compareStages } from "./development";
import { toMontrealDateInputValue } from "../timezone";
import type { z } from "zod";
import { visibleRating, type Scope, type Tx } from "./sources";
import { diveKey, type observation, type Sections } from "./contracts";
import type { Dive, Target } from "./development";
import { worldAquaticsDifficulty } from "../world-aquatics-dd";

type Observation = { date:string; stage:number; note:string };
type Evidence = {
  history:Observation[];
  repetitions?:number;
  golden?:number;
  evaluations:string[];
  results:string[];
};
type LibraryItem = { dive:Dive; name:string; lists:{ id:string; name:string }[]; difficulty:number|null };
export type Development = {
  targets:Target[];
  library:LibraryItem[];
  evidence:Record<string,Evidence>;
  measures:{ goalId:string; unit:string; value:number; day:string }[];
  team:{ planId:string; label:string; stages:number[]; gaps:string[]; next?:string }[];
};

type Member = { planId:string; athleteId:string|null; sections:Partial<Sections>; label:string; model:Sections };
type Rated = { athleteId:string; code:string; height:Dive["height"]; platform:Dive["platform"]; stage:number };

async function latest(tx:Tx, ids:string[], clubId:string) {
  return (await tx.query<Rated>(`
    SELECT DISTINCT ON ("athleteId","diveCode",height,"platformHeight")
      "athleteId","diveCode" AS code,height,"platformHeight" AS platform,stage
    FROM "DevelopmentObservation" WHERE "athleteId"=ANY($1::text[]) AND stage IS NOT NULL
      AND "coachId" IN (SELECT id FROM "Coach" WHERE "clubId"=$2)
    ORDER BY "athleteId","diveCode",height,"platformHeight","observedAt" DESC,id DESC`,[ids,clubId])).rows;
}

async function library(tx:Tx, athleteId:string) {
  return (await tx.query<LibraryItem & { id:string }>(`
    SELECT d.id,json_build_object('code',upper(trim(d."diveCode")),'height',d.height,
      'platform',CASE WHEN d.height='PLATFORM' THEN d."platformHeight" END) AS dive,d."diveName" AS name,d.difficulty,
      json_build_array(json_build_object('id',l.id,'name',l.name)) AS lists
    FROM "CompetitionDive" d JOIN "CompetitionDiveList" l ON l.id=d."listId" AND l."athleteId"=d."athleteId"
    WHERE d."athleteId"=$1 AND (d.height IN ('ONE_METER','THREE_METER') OR
      (d.height='PLATFORM' AND d."platformHeight" IN (5,7.5,10))) ORDER BY l.position,d.position`,[athleteId])).rows;
}

export async function checkDive(tx:Tx, clubId:string, athleteId:string, dive:Dive) {
  if (worldAquaticsDifficulty(dive.code,dive.height) != null) return;
  const found = (await library(tx,athleteId)).some(c => diveKey(c.dive) === diveKey(dive)) ||
    (await latest(tx,[athleteId],clubId)).some(c => diveKey(c) === diveKey(dive));
  if (!found) throw new Error("Code hors répertoire.");
}

export async function checkTargets(tx:Tx, clubId:string, athleteId:string, targets:Target[], meets:{ id:string; date:string }[]) {
  if (!targets.length) return;
  const choices = await library(tx,athleteId);
  const prior = await latest(tx,[athleteId],clubId);
  for (const { dive, meets:links } of targets) {
    const matches = choices.filter(c => diveKey(c.dive) === diveKey(dive));
    if (!matches.length && !prior.some(p => diveKey(p) === diveKey(dive)) &&
      worldAquaticsDifficulty(dive.code,dive.height) == null) throw new Error("Code hors répertoire.");
    for (const link of links) {
      const event = meets.find(m => m.id === link.eventId);
      if (!event || event.date < link.deadline || (link.listId && !matches.some(m => m.lists[0].id === link.listId)))
        throw new Error("Compétition ou liste incompatible.");
    }
  }
}

export async function insertObservation(tx:Tx, scope:Scope, planId:string, athleteId:string,
  item:z.infer<typeof observation>, id:string) {
  const goal = item.kind === "goal" ? item : null;
  const entry = item.kind === "dive" ? item : null;
  const d = entry?.dive;
  await tx.query(`INSERT INTO "DevelopmentObservation"
    (id,"coachId","athleteId","planId","goalId",unit,value,"diveCode",height,"platformHeight",stage,note)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id,scope.coachId,athleteId,goal ? planId : null,goal?.goalId,goal?.unit,goal?.value,
      d?.code,d?.height,d?.platform,entry?.stage,entry?.note ?? ""]);
}

export async function readDevelopment(tx:Tx, scope:Scope, planId:string, athleteId:string|null,
  followers:Member[], data:Sections, from:string, events:{id:string;date:string;title:string}[]):Promise<Development> {
  const result:Development = { targets:data.dives ?? [],library:[],evidence:{},team:[],measures:[] };
  if (!athleteId) {
    if (!followers.length) return result;
    const actual = await latest(tx,followers.flatMap(f => f.athleteId ? [f.athleteId] : []),scope.clubId);
    const today = toMontrealDateInputValue();
    const levels = new Map(actual.map(r => [r.athleteId+"/"+diveKey(r),r.stage]));
    for (const f of followers) {
      const targets = f.sections.dives ?? [];
      const stages = targets.map(t => levels.get(f.athleteId+"/"+diveKey(t.dive)) ?? 0);
      const blocks = (f.sections.structure ?? f.model.structure).blocks;
      const gaps = targets.map((t,i) => compareStages(t,blocks,stages[i],today).gap);
      const next = events.find(e => e.date >= today && targets.some(t => t.meets.some(m => m.eventId === e.id)));
      result.team.push({ planId:f.planId,label:f.label,stages,gaps,next:next?.title });
    }
    return result;
  }
  const catalog = new Map<string,LibraryItem>();
  function register(dive:Dive) {
    const key = diveKey(dive);
    if (!catalog.has(key)) catalog.set(key,{ dive, name:"",lists:[],difficulty:null });
    return result.evidence[key] ??= { history:[], evaluations:[], results:[] };
  }
  for (const t of result.targets) register(t.dive);
  const choices = await library(tx,athleteId);
  for (const c of choices) {
    register(c.dive);
    const item = catalog.get(diveKey(c.dive))!;
    item.name ||= c.name;
    item.difficulty ??= c.difficulty;
    item.lists.push(...c.lists);
  }
  const observations = await tx.query<Observation & Dive & Development["measures"][number]>(`
    SELECT "goalId",unit,value,"diveCode" AS code,height,"platformHeight" AS platform,stage,note,
      to_char("observedAt" AT TIME ZONE 'America/Toronto','YYYY-MM-DD') AS day
    FROM "DevelopmentObservation" WHERE "athleteId"=$1 AND ("planId"=$2 OR "planId" IS NULL)
      AND "coachId" IN (SELECT id FROM "Coach" WHERE "clubId"=$3)
    ORDER BY "observedAt" DESC,id DESC`,[athleteId,planId,scope.clubId]);
  for (const r of observations.rows) {
    if (r.goalId) result.measures.push({ goalId:r.goalId,unit:r.unit,value:r.value,day:r.day });
    else register({ code:r.code,height:r.height,platform:r.platform }).history.push({ date:r.day,stage:r.stage,note:r.note });
  }
  result.library = [...catalog.values()];
  const counts = await tx.query<Dive & { repetitions:number; golden:number }>(`
    SELECT upper(trim(coalesce(l."actualDiveCode",d."diveCode"))) AS code,s.height,
      sum(l."repetitionsCompleted")::int AS repetitions,sum(l."goldenRepetitions")::int AS golden
    FROM "AthleteDiveLog" l JOIN "PoolDive" d ON d.id=l."poolDiveId"
    JOIN "PoolSection" s ON s.id=d."poolSectionId" JOIN "TrainingSession" t ON t.id=l."sessionId"
    JOIN "TrainingWeek" w ON w.id=t."weekId"
    WHERE l."athleteId"=$1 AND w."clubId"=$2 AND w."groupId"=$3 AND t."coachId"=$4
      AND t.date >= $5 AND t.date < $6::date + 1 AND s.height IN ('ONE_METER','THREE_METER')
    GROUP BY 1,2`,[athleteId,scope.clubId,scope.groupId,scope.coachId,from,data.structure.end]);
  for (const r of counts.rows) {
    const fact = result.evidence[diveKey({ ...r,platform:null })];
    if (fact) Object.assign(fact,{ repetitions:r.repetitions,golden:r.golden });
  }
  const ratings = await tx.query<{ id:string; label:string }>(`
    SELECT v."competitionDiveId" AS id,concat(to_char(v."evaluatedAt",'YYYY-MM-DD'),' · ',v.evaluator,' · ',v.rating) AS label
    FROM "AthleteCompetitionDiveEvaluation" v WHERE v."athleteId"=$1
    AND ${visibleRating("$2")} AND (v."sessionId" IS NULL OR EXISTS (
      SELECT 1 FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
      WHERE s.id=v."sessionId" AND w."clubId"=$3 AND w."groupId"=$4 AND s."coachId"=$2))
    ORDER BY v."evaluatedAt" DESC`,[athleteId,scope.coachId,scope.clubId,scope.groupId]);
  const byId = new Map(choices.map(c => [c.id,c.dive]));
  for (const r of ratings.rows) {
    const dive = byId.get(r.id);
    if (dive) result.evidence[diveKey(dive)].evaluations.push(r.label);
  }
  const scores = await tx.query<{ code:string; height:number; apparatus:string; mark:number }>(`
    SELECT p.code,e.height::float8,e.apparatus,p.mark::float8 FROM "AnnualPassage" p
    JOIN "AnnualRound" r USING ("entryId",stage,kind,version)
    JOIN "AnnualEntry" e ON e.id=r."entryId"
    WHERE r."planId"=$1 AND e."athleteId"=$2 AND r.kind='result' AND p.mark IS NOT NULL
      AND r.version=(SELECT max(v.version) FROM "AnnualRound" v WHERE v."entryId"=r."entryId"
        AND v.stage=r.stage AND v.kind=r.kind)`,[planId,athleteId]);
  for (const r of scores.rows) {
    const dive = result.library.find(c => c.dive.code === r.code && (c.dive.height === "PLATFORM"
      ? r.apparatus === "Plateforme" && c.dive.platform === r.height
      : r.apparatus === "Tremplin" && r.height === (c.dive.height === "ONE_METER" ? 1 : 3)));
    if (dive) result.evidence[diveKey(dive.dive)].results.push("Compétition · "+r.mark);
  }
  return result;
}

export async function competitionTargets(tx:Tx, clubId:string, athleteId:string, data:Sections, eventId:string) {
  const actual = await latest(tx,[athleteId],clubId);
  const today = toMontrealDateInputValue();
  return (data.dives ?? []).flatMap(t => {
    const meet = t.meets.find(m => m.eventId === eventId);
    const stage = actual.find(a => diveKey(a) === diveKey(t.dive))?.stage;
    if (!meet && stage !== 4) return [];
    const gap = compareStages(t,data.structure.blocks,stage,today).gap;
    return [{ dive:t.dive, stage, planned:!!meet, gap, listId:meet?.listId }];
  });
}
