import "server-only";
import { blockPriorities } from "./development";
import { competitionTargets, checkDive, checkTargets, readDevelopment, insertObservation } from "./development-data";
import { diveKey, observation } from "./contracts";

import { totals as trainingTotals, trainingSlots, schedulePreview, preparationError, checkSelection } from "./preparation";
import { competitionCommand } from "./competition";
import { meetCalendar, competitionDetail, appendRound } from "./competition-data";
import { APP_TIME_ZONE, parseMontrealDateTimeInput, toMontrealDateInputValue } from "../timezone";
import { suggestedVolumes, weekCommand, updateSchedule, daysOf, copyPreview } from "./week";
import { overlap, plannedVolume, breakdown, inside, totals, type Season, type Session } from "./season";
import { rankCompetitionAthletes, type CompetitionScore } from "../competition-results";
import type { CompetitionTurn } from "../competition-simulation";
import { calendarPoolVolumes, trainingHistory, summarizeHistory, weeklyVolume } from "./weekly-volume";
import { blockFacts, blockMetrics } from "./block";
import { navigation, type Params, type PlanOption } from "./navigation";
import { createHash, randomUUID } from "node:crypto";
import {
  concerns, scheduledLoad, activeRules, staleRules, adjusted, adjustment, aggregateWeeks, applicable, constraintContext, decision, slotKey,
  type Event, type Impact, type Schedule, type Decision
} from "./constraints";
import { requireAthlete, requireFullAccessCoach } from "@/lib/current-user";
import { withTransaction } from "@/lib/db";
import {
  applyChanges, command, configuration, context, duplicateSchedule, effectiveSections, keys, publication, readInput, resolve, seasonUpdate, seasonWeeks, sections, unique, validate,
  type Command, type Configuration, type Goals, type Publication, type Section, type Sections
} from "./contracts";
import { rebase, fieldChanges } from "./publication-merge";
import { sources, type Scope, type Tx } from "./sources";

type Revision = {
  planId: string; revision: number; athleteId: string | null; effectiveFrom: string;
  templateId: string | null; templateRevision: number | null;
  copiedFromId?: string; copiedFromRevision?: number;
  sections: Partial<Sections>; goals: Goals;
};
type Stored = Revision & { locked:boolean; archived:boolean; model?: Sections; createdAt: Date; hasLinkHistory: boolean };
const denied = () => new Error("Plan ou ressource inaccessible.");
const conflict = () => new Error("Conflit de version. Actualisez le plan.");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function checkSize(input: unknown) {
  if (Buffer.byteLength(JSON.stringify(input) ?? "") > 512 * 1024) throw new Error("Plan trop volumineux.");
}

async function run<T>(groupId: string, write: boolean, work: (tx: Tx, scope: Scope) => Promise<T>) {
  const { clubId, coach, user } = await requireFullAccessCoach();
  const scope = { clubId, coachId: coach.id, userId: user.id, groupId };
  return withTransaction(async tx => {
    // Serialize all edits of the same roster, including creation before a plan
    // exists. Recheck the authenticated principal inside the transaction.
    const { rows } = await tx.query(`
      SELECT g.id FROM "TrainingGroup" g
      JOIN "Coach" c ON c.id=g."coachId" AND c."clubId"=g."clubId"
      JOIN "User" u ON u.id=c."userId" AND u."clubId"=g."clubId"
      WHERE g.id=$1 AND g."clubId"=$2 AND c.id=$3 AND u.id=$4 AND u."accessEnabled" AND u.role='COACH'
        AND u.email=$5
      ${write ? "FOR NO KEY UPDATE OF g" : "FOR SHARE OF g"} FOR SHARE OF c,u`,
      [groupId, clubId, coach.id, user.id, user.email]);
    if (!rows.length) throw denied();
    return work(tx, scope);
  });
}

async function members(tx: Tx, scope: Scope, ids: string[]) {
  if (!ids.length) return;
  unique(ids);
  const { rows } = await tx.query(`
    SELECT a.id FROM "Athlete" a JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId"
    WHERE a.id=ANY($1::text[]) AND a."clubId"=$2 AND a."groupId"=$3 AND a.active AND u.role='ATHLETE'
    ORDER BY a.id FOR SHARE OF a,u`, [ids, scope.clubId, scope.groupId]);
  if (rows.length !== ids.length) throw denied();
}

const projection = `p.id AS "planId",p."athleteId",r.revision,r."templateId",r."templateRevision",
  to_char(r."effectiveFrom",'YYYY-MM-DD') AS "effectiveFrom",r.sections,r.goals,r."createdAt"`;

async function load(tx: Tx, scope: Scope, id: string, revision?: number): Promise<Stored> {
  const { rows } = await tx.query<Stored>(`
    SELECT ${projection}, p.locked,p.archived,m.sections AS model, EXISTS (
      SELECT 1 FROM "AnnualPlanRevision" history
      WHERE history."planId"=p.id AND history.revision<=r.revision AND history."templateId" IS NOT NULL
    ) AS "hasLinkHistory"
    FROM "AnnualPlan" p JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=coalesce($4,p.revision)
    LEFT JOIN "AnnualPlan" t ON t.id=r."templateId" AND t."clubId"=p."clubId"
      AND t."groupId"=p."groupId" AND t."athleteId" IS NULL
    LEFT JOIN "AnnualPlanRevision" m ON m."planId"=t.id AND m.revision=r."templateRevision"
    WHERE p.id=$1 AND p."clubId"=$2 AND p."groupId"=$3 AND p."deletedAt" IS NULL AND (r."templateId" IS NULL OR m."planId" IS NOT NULL)`,
    [id, scope.clubId, scope.groupId, revision ?? null]);
  const row = rows[0];
  if (!row) throw denied();
  if (row.athleteId) await members(tx, scope, [row.athleteId]);
  if (row.model) row.model = sections.parse(row.model);
  return row;
}

// Freeze each athlete's own pinned version, including their local overrides.
// Keep the original inheritance mode during assignment checks.
async function detachedRevisions(tx: Tx, scope: Scope, plans: (Revision & { model?: Sections })[]) {
  const revisions = plans.map(current => {
    if (!current.templateId || !current.model) throw conflict();
    const data = effectiveSections(resolve(current.sections, current.model).data, current.effectiveFrom);
    return { ...current, revision:current.revision + 1, sections:data, templateId:null, templateRevision:null };
  });
  const check = await sources(tx, scope, revisions);
  for (const [i,row] of revisions.entries()) {
    check(row.sections, plans[i], "detach");
    validate(row.sections, row.goals, row.effectiveFrom);
  }
  return revisions;
}

// The group lock also serializes edits, enrolment and replacement. Recompute the
// exact set at confirmation, since a member can join without changing the model.
export async function deleteAnnualPlan(input: unknown, confirmation?: string) {
  const { groupId, planId } = context.parse(input);
  const write = confirmation !== undefined;
  if (write && (typeof confirmation !== "string" || !/^[a-f0-9]{64}$/.test(confirmation))) throw conflict();
  return run(groupId, write, async (tx, scope) => {
    const head = await load(tx, scope, planId);
    const { structure } = resolve(head.sections, head.model).data;
    const rows = head.athleteId ? [] : (await tx.query<{
      id: string; revision: number; athleteId: string;
    }>(`
      SELECT id,revision,"athleteId" FROM "AnnualPlan"
      WHERE "templateId"=$1 AND "clubId"=$2 AND "groupId"=$3 AND "deletedAt" IS NULL
      ORDER BY id`, [planId, scope.clubId, groupId])).rows;
    await members(tx, scope, rows.map(p => p.athleteId));
    const token = hash(["delete", scope, planId, head.revision, head.athleteId,
      rows.map(p => [p.id, p.revision, p.athleteId])]);
    // Each choice requires its own preview for this exact set of revisions.
    const preserve = rows.length ? hash(["detach-and-delete",token]) : token;
    const keepIndividuals = rows.length > 0 && confirmation === preserve;
    if (write) {
      if (confirmation !== preserve && confirmation !== token) throw conflict();
      if (keepIndividuals) {
        const children = await linkedPlans(tx,scope,planId);
        if (children.length !== rows.length || children.some((p,i) =>
          p.planId !== rows[i].id || p.revision !== rows[i].revision || p.templateId !== planId)) throw conflict();
        if (children.some(p => p.locked || p.archived))
          throw new Error("Plan individuel verrouillé ou archivé. Déverrouillez ou restaurez les plans concernés avant de réessayer.");
        const revisions = await detachedRevisions(tx,scope,children);
        await persist(tx,scope,revisions,randomUUID(),preserve);
      }
      // Retire only the current links. Pinned revisions, copies, sessions and
      // competition history keep their original IDs and immutable provenance.
      const ids = keepIndividuals ? [planId] : [planId, ...rows.map(p => p.id)];
      const updated = await tx.query(`
        UPDATE "AnnualPlan" SET "deletedAt"=statement_timestamp(), "deletedById"=$4, "templateId"=NULL
        WHERE id=ANY($1::uuid[]) AND "clubId"=$2 AND "groupId"=$3 AND "deletedAt" IS NULL AND NOT locked AND NOT archived
        RETURNING id`, [ids, scope.clubId, groupId, scope.coachId]);
      if (updated.rows.length !== ids.length) throw conflict();
    }
    return { confirmation: preserve, cascadeConfirmation: rows.length ? token : null,
      preservedPlanId: keepIndividuals ? rows[0].id : null,
      athleteId: head.athleteId, name: structure.name,
      start: structure.start, end: structure.end, weekStartsOn: structure.weekStartsOn,
      attached: rows.map(p => p.athleteId) };
  });
}

// Only return selector metadata. Inherited dates come from the pinned revision.
export async function listAnnualPlans() {
  const { clubId, coach, user } = await requireFullAccessCoach();
  return withTransaction(async tx => {
    const result = await tx.query<PlanOption>(`
      SELECT p.id AS "planId", p."groupId", p."athleteId", p."templateId",
        CASE WHEN p."athleteId" IS NULL THEN g.name
             ELSE concat_ws(' ', au."firstName", au."lastName") END AS label,
        s.value->>'name' AS name, s.value->>'start' AS start, s.value->>'end' AS "end",
        (s.value->>'weekStartsOn')::int AS "weekStartsOn"
      FROM "TrainingGroup" g
      JOIN "Coach" c ON c.id=g."coachId" AND c."clubId"=g."clubId"
      JOIN "User" u ON u.id=c."userId" AND u."clubId"=c."clubId"
      JOIN "AnnualPlan" p ON p."groupId"=g.id AND p."clubId"=g."clubId"
      JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
      LEFT JOIN "Athlete" a ON a.id=p."athleteId" AND a."clubId"=g."clubId" AND a."groupId"=g.id AND a.active
      LEFT JOIN "User" au ON au.id=a."userId" AND au."clubId"=g."clubId" AND au.role='ATHLETE'
      LEFT JOIN "AnnualPlan" t ON t.id=r."templateId" AND t."groupId"=g.id AND t."clubId"=g."clubId" AND t."athleteId" IS NULL
      LEFT JOIN "AnnualPlanRevision" m ON m."planId"=t.id AND m.revision=r."templateRevision"
      CROSS JOIN LATERAL (SELECT coalesce(r.sections->'structure',m.sections->'structure') AS value) s
      WHERE g."clubId"=$1 AND c.id=$2 AND u.id=$3 AND u.email=$4 AND u."accessEnabled" AND u.role='COACH'
        AND p."deletedAt" IS NULL AND (p."athleteId" IS NULL OR au.id IS NOT NULL)
        AND (r."templateId" IS NULL OR m."planId" IS NOT NULL)
      ORDER BY start DESC, p."athleteId" NULLS FIRST, label, p.id`,
      [clubId, coach.id, user.id, user.email]);
    return result.rows;
  });
}

export async function readAnnualStructure({ groupId, planId, athleteId }: PlanOption) {
  return run(groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, planId);
    if (row.athleteId !== athleteId) throw denied();
    const { data } = resolve(row.sections, row.model);
    const { structure } = data;
    const blocks = structure.blocks.map(({ id, name, start, end }) => ({ id, name, start, end }));
    return { structure: { ...structure, blocks }, from: row.effectiveFrom };
  });
}

async function snapshot(tx: Tx, scope: Scope, row: Stored) {
  const { data: resolved, modes } = resolve(row.sections, row.model);
  const from = row.effectiveFrom;
  const data = effectiveSections(resolved, from);
  const weeks = seasonWeeks(data.structure).filter(w => w.end >= from);
  const check = await sources(tx, scope, [{ ...row, sections: data }], row.athleteId);
  const matches = check(data, row, "read");
  return { check, plan: {
    planId: row.planId, groupId: scope.groupId, athleteId: row.athleteId,
    revision: row.revision, publishedAt: row.createdAt, effectiveFrom: from,
    templateId: row.templateId, templateRevision: row.templateRevision,
    modes, data, goals: row.goals, weeks, matches, checkedAt: new Date().toISOString()
  } };
}

export async function readAnnualPlan(input: unknown) {
  checkSize(input);
  const c = readInput.parse(input);
  return run(c.groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, c.planId, c.revision);
    return (await snapshot(tx, scope, row)).plan;
  });
}

// Only linked, authorized sessions identify the training discipline. A weekly
// strength focus or free-form slot text cannot establish a dryland session.
async function sessionTypes(tx: Tx, ids: string[], athleteId: string | null) {
  const types = new Map<string, Pick<Session, "pool" | "dryland">>();
  if (!ids.length) return types;
  const { rows } = await tx.query<{ id: string; pool: boolean; dryland: boolean }>(`
    SELECT b."sessionId" AS id, bool_or(b.type='POOL') AS pool, bool_or(b.type='DRYLAND') AS dryland
    FROM "SessionBlock" b WHERE b."sessionId"=ANY($1::text[])
      AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM "SessionBlockAssignment" a
        WHERE a."sessionBlockId"=b.id AND a."athleteId"=$2))
    GROUP BY b."sessionId"`, [ids, athleteId]);
  for (const { id, pool, dryland } of rows) types.set(id, { pool, dryland });
  return types;
}

async function simulationResults(tx: Tx, dates: Map<string, string>, athleteId: string | null, development?: Season["development"]) {
  if (!athleteId || !dates.size) return [];
  const { rows } = await tx.query<{ sessionId: string; turns: CompetitionTurn[]; scores: CompetitionScore[] }>(`
    SELECT c."sessionId", c.turns, coalesce(json_agg(json_build_object(
      'turnIndex', s."turnIndex", 'rating', s.rating) ORDER BY s."turnIndex",s.id)
      FILTER (WHERE s.id IS NOT NULL), '[]') AS scores
    FROM "CompetitionSimulation" c LEFT JOIN "CompetitionSimulationScore" s ON s."simulationId"=c.id
    WHERE c."sessionId"=ANY($1::text[]) AND c.status='COMPLETED'
    GROUP BY c.id`, [[...dates.keys()]]);
  return rows.flatMap(row => {
    const result = rankCompetitionAthletes(row.turns, row.scores).find(a => a.athleteId === athleteId);
    if (!result) return [];
    for (const p of result.passages) {
      const d = development?.library.find(c => c.dive.code === p.turn.diveCode &&
        c.dive.height !== "PLATFORM" && c.dive.height === p.turn.height);
      if (d && development && p.points != null)
        development.evidence[diveKey(d.dive)].results.push("Simulation · "+dates.get(row.sessionId)+" · "+p.points+" points");
    }
    const dd = result.passages.map(p => p.turn.difficulty);
    return [{ date: dates.get(row.sessionId)!, score: result.missingPassages ? null : result.totalPoints,
      difficulty: dd.every(d => d != null) ? dd.reduce((sum, d) => sum + d, 0) : null }];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

async function publicationState(tx: Tx, planId: string) {
  const { rows: [flags] } = await tx.query<{ locked: boolean; archived: boolean }>(
    'SELECT locked, archived FROM "AnnualPlan" WHERE id=$1', [planId]);
  const { rows } = await tx.query<{ revision: number; publishedAt: Date; author: string }>(`
    SELECT h.revision,h."publishedAt",coalesce(nullif(concat_ws(' ',u."firstName",u."lastName"),''),c.id) AS author
    FROM "AnnualPublication" h JOIN "Coach" c ON c.id=h."coachId"
    JOIN "User" u ON u.id=c."userId" WHERE h."planId"=$1 ORDER BY h.revision DESC`, [planId]);
  return { ...flags, publications: rows.map(p => ({ ...p, publishedAt:p.publishedAt.toISOString() })) };
}

type Follower = Revision & {
  published: Revision & { model: Sections };
  model: Sections; locked: boolean; archived: boolean; official: number | null; label: string
};

async function linkedPlans(tx: Tx, scope: Scope, planId: string) {
  const { rows } = await tx.query<Follower>(`
    SELECT ${projection},m.sections AS model,p.locked,p.archived,
      jsonb_build_object('planId',p.id,'athleteId',p."athleteId",'revision',b.revision,
        'templateId',b."templateId",'templateRevision',b."templateRevision",'model',bm.sections,
        'sections',CASE WHEN h.revision IS NULL THEN '{}'::jsonb ELSE b.sections END,
        'goals',CASE WHEN h.revision IS NULL THEN '[]'::jsonb ELSE b.goals END,
        'effectiveFrom',to_char(b."effectiveFrom",'YYYY-MM-DD')) AS published,
      h.revision AS official,
      concat_ws(' ',u."firstName",u."lastName") AS label
    FROM "AnnualPlan" p
    JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
    JOIN "AnnualPlanRevision" m ON m."planId"=r."templateId" AND m.revision=r."templateRevision"
    LEFT JOIN LATERAL (SELECT max(revision) AS revision FROM "AnnualPublication" WHERE "planId"=p.id) h ON true
    JOIN "AnnualPlanRevision" b ON b."planId"=p.id AND b.revision=coalesce(h.revision,
      (SELECT min(x.revision) FROM "AnnualPlanRevision" x WHERE x."planId"=p.id AND x."templateId"=p."templateId"))
    LEFT JOIN "AnnualPlanRevision" bm ON bm."planId"=b."templateId" AND bm.revision=b."templateRevision"
    JOIN "Athlete" a ON a.id=p."athleteId" AND a."clubId"=p."clubId" AND a."groupId"=p."groupId" AND a.active
    JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId" AND u.role='ATHLETE'
    WHERE p."templateId"=$1 AND p."deletedAt" IS NULL AND p."clubId"=$2 AND p."groupId"=$3
    ORDER BY p.id FOR SHARE OF p,a,u`, [planId,scope.clubId,scope.groupId]);
  for (const f of rows) {
    f.model = sections.parse(f.model);
    // A standalone publication predating attachment has no template.
    f.published.model = sections.parse(f.published.model ?? f.published.sections);
  }
  return rows;
}

function elements(data?: Sections) {
  const items = new Map<string, { value: unknown; label: string; section: Section }>();
  if (!data) return items;
  const { blocks, periods, draft, ...season } = data.structure;
  void draft;
  items.set("season", { value:season, label:season.name, section:"structure" });
  for (const p of periods ?? []) items.set("period:"+p.id,{ value:p, label:p.name, section:"structure" });
  for (const { phases,...block } of blocks) {
    items.set("block:"+block.id,{ value:block, label:block.name, section:"structure" });
    for (const phase of phases) items.set("phase:"+phase.id,{
      value:{ ...phase, blockId:block.id }, label:phase.name, section:"structure"
    });
  }
  if (data.dives?.length) items.set("dives",{ value:data.dives, label:"Plan de progression des plongeons", section:"structure" });
  for (const section of keys) {
    if (section === "structure") continue;
    for (const value of data[section]) {
      const id = typeof value === "string" ? value : "id" in value ? value.id : value.week;
      const label = typeof value === "string" ? value : "content" in value ? value.date+" · "+value.content :
        "title" in value ? value.title : "volume" in value ? id+" · "+(value.volume ?? "—") : id+" · "+value.focus;
      items.set(section+":"+id,{ value,label,section });
    }
  }
  return items;
}

function differences(before: Sections | undefined, after: Sections) {
  const old = elements(before);
  const next = elements(after);
  return [...new Set([...old.keys(),...next.keys()])].flatMap(id => {
    const a = old.get(id);
    const b = next.get(id);
    if (a?.value === b?.value) return [];
    const fields = fieldChanges(a?.value,b?.value);
    if (!fields.length) return [];
    const { section,label } = (b ?? a)!;
    return [{ id, section, label, fields, kind:!a ? "Ajout" : !b ? "Suppression" : "Modification" }];
  });
}

function impactOf(f: Follower, model: Sections) {
  if (!f.official) return true;
  return [f.published,f].some(row => {
    const before = effectiveSections(resolve(row.sections,row.model).data,row.effectiveFrom);
    const from = row.sections.structure ? row.effectiveFrom : [row.effectiveFrom,model.structure.start].sort()[1];
    const next = rebase(row.model,row.sections,model,row.goals,[],"preview",resolve(f.published.sections,f.published.model).data,row.effectiveFrom);
    return next.issues.length || differences(before,effectiveSections(next.data,from)).length;
  });
}

export type Decisions = Record<string,string[]>;

export async function publishGroupSeason(input: unknown, expected: number, decisions: Decisions = {}, token?: string) {
  const { groupId,planId } = context.parse(input);
  if (token !== undefined && (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))) throw conflict();
  checkSize(decisions);
  if (!decisions || typeof decisions !== "object" || Array.isArray(decisions) ||
    Object.values(decisions).some(v => !Array.isArray(v) || v.some(k => typeof k !== "string"))) throw denied();
  return run(groupId, token !== undefined, async (tx,scope) => {
    const root = await load(tx,scope,planId);
    const state = await publicationState(tx,planId);
    const official = state.publications[0]?.revision;
    if (root.athleteId || root.revision !== expected || state.archived || official === expected) throw conflict();
    const model = sections.parse(root.sections);
    const baseline = official ? sections.parse((await load(tx,scope,planId,official)).sections) : undefined;
    const changes = differences(baseline,model);
    const followers = await linkedPlans(tx,scope,planId);
    if (Object.keys(decisions).some(id => !followers.some(f => f.planId === id))) throw conflict();
    const fingerprints = [];
    const check = await sources(tx,scope,[root,...followers,...followers.filter(f => f.official !== f.revision).map(f => f.published)]);
    if (model.dives) throw denied();
    validate(model,[],root.effectiveFrom);
    const matches = check(model,root,"write");
    const rows: Revision[] = [];
    const drafts: Revision[] = [];
    const publications = [{ planId, revision:expected, competitions:check.competitions(model.competitions) }];
    const titles = new Map(publications[0].competitions.map(m => [m.id,m.title]));
    if (official) {
      const { rows } = await tx.query<{ competitions:{ id:string; title:string }[] | null }>(
        'SELECT competitions FROM "AnnualPublication" WHERE "planId"=$1 AND revision=$2',[planId,official]);
      for (const m of rows[0].competitions ?? []) if (!titles.has(m.id)) titles.set(m.id,m.title);
    }
    for (const item of changes) {
      if (item.section !== "competitions") continue;
      item.label = titles.get(item.label) ?? item.label;
      for (const field of item.fields) {
        field.before = titles.get(field.before) ?? field.before;
        field.after = titles.get(field.after) ?? field.after;
      }
    }
    const impacts = [];
    for (const f of followers) {
      const choices = decisions[f.planId] ?? [];
      if (new Set(choices).size !== choices.length) throw denied();
      const { published } = f;
      const draft = f.revision !== published.revision || (!f.official && (f.goals.length > 0 || Object.keys(f.sections).length > 0));
      const personalBase = resolve(published.sections,published.model).data;
      const released = rebase(published.model,published.sections,model,published.goals,choices,"official",personalBase,published.effectiveFrom);
      const working = draft ? rebase(f.model,f.sections,model,f.goals,choices,"draft",personalBase,f.effectiveFrom,released.issues) : released;
      const issues = [...released.issues,...(draft ? working.issues : [])];
      if (choices.some(c => !issues.some(i => i.decision && c === i.id+":"+i.decision))) throw denied();
      const custom = keys.filter(k => k in working.sections);
      const preserved = [...new Set([...released.preserved,...working.preserved,...working.goals.map(g => g.title)])];
      let problem: string | null = null;
      const updates:ReturnType<typeof differences> = [];
      const batch:Revision[] = [];
      let competitions: typeof publications[number]["competitions"] = [];
      let applied = !f.official || issues.length > 0;
      for (const [index,result] of (draft ? [released,working] : [released]).entries()) {
        const source = index ? f : published;
        const from = !result.sections.structure && model.structure.start > source.effectiveFrom
          ? model.structure.start : source.effectiveFrom;
        const before = effectiveSections(result.individual,source.effectiveFrom);
        const next = effectiveSections(result.data,from);
        const delta = differences(before,next);
        if (delta.length || hash(result.goals) !== hash(source.goals)) applied = true;
        if (!index) updates.push(...delta);
        else {
          const known = new Set(updates.map(u => u.id));
          updates.push(...delta.filter(d => !known.has(d.id)));
        }
        const row: Revision = { ...source, goals:result.goals, sections:result.sections,
          effectiveFrom:from, templateId:planId, templateRevision:expected, revision:f.revision+1+index };
        try {
          validate(result.data,row.goals,from);
          fingerprints.push(check(next,row,"write"));
          batch.push(row);
          if (!index) competitions = check.competitions(next.competitions);
        } catch (error) {
          problem = error instanceof Error ? error.message : "Conflit de plan.";
          break;
        }
      }
      if (applied && (f.locked || f.archived)) problem = "Plan verrouillé ou archivé.";
      if (!applied && !problem) continue;
      if (applied && !problem) {
        rows.push(batch[0]);
        publications.push({ planId:f.planId,revision:batch[0].revision,competitions });
        if (draft) drafts.push(batch[1]);
      }
      if (problem && !issues.some(i => !i.decision)) issues.push({ id:"validation", element:"Plan individuel", field:"Validation",
        current:problem, incoming:model.structure.name, local:null, group:null,decision:null });
      for (const item of updates) {
        if (item.section === "competitions") item.label = titles.get(item.label) ?? item.label;
      }
      const unresolved = issues.filter(i => !i.decision);
      const status = unresolved.length ? "CONFLICT" : custom.length || preserved.length ? "WARNING" : "SUCCESS";
      impacts.push({ planId:f.planId, label:f.label, custom, preserved, draft, status, issues, unresolved,
        problem, applied, updates });
    }
    const schedule = [model,...(baseline ? [baseline] : [])];
    const changedIds = new Set(changes.map(item => item.id));
    const dates = new Set<string>();
    for (const data of schedule) {
      for (const slot of data.slots) dates.add(slot.date);
      for (const target of [...data.volumes,...data.strength]) dates.add(target.week);
    }
    const resized = !baseline || baseline.structure.start !== model.structure.start ||
      baseline.structure.end !== model.structure.end || baseline.structure.weekStartsOn !== model.structure.weekStartsOn;
    const periods = schedule.flatMap(data => [
      ...(data.structure.periods ?? []).filter(p => changedIds.has("period:"+p.id)),
      ...data.structure.blocks.flatMap(b => [
        ...(changedIds.has("block:"+b.id) ? [b] : []),
        ...b.phases.filter(p => changedIds.has("phase:"+p.id))
      ]),
      ...data.slots.filter(s => changedIds.has("slots:"+s.id)).map(s => ({ start:s.date,end:s.date }))
    ]);
    const planned = [...dates];
    const calendar = seasonWeeks(model.structure);
    const weeks = calendar.filter(w =>
      planned.some(date => inside(date,w)) && (resized || periods.some(p => overlap(p,w)) ||
        changedIds.has("volumes:"+w.start) || changedIds.has("strength:"+w.start))
    ).map(w => w.number);
    const affectedWeeks = weeks.map(n => calendar[n-1]);
    const sessions = [...new Set(schedule.flatMap(data => data.slots
      .filter(s => affectedWeeks.some(w => inside(s.date,w)))
      .map(s => s.date+" · "+s.time+" · "+s.content)))].sort();
    const confirmation = hash([scope,planId,expected,official,state.locked,decisions,impacts,publications,matches,fingerprints,
      followers.map(f => [f.planId,f.revision,f.official,f.locked,f.archived])]);
    const conflicts = impacts.reduce((n,i) => n+i.unresolved.length,0);
    const compatible = impacts.filter(i => i.applied && !i.unresolved.length);
    const preview = { confirmation, impacts, changes, weeks, count:impacts.filter(i => i.applied).length,
      changeCount:changes.length, conflicts, canPublish:conflicts === 0,
      compatibleDrafts:compatible.filter(i => i.draft).length,
      preserved:impacts.reduce((n,i) => n+i.preserved.length,0), weekCount:weeks.length,
      sessions };
    if (token !== undefined) {
      if (token !== confirmation || !preview.canPublish) throw conflict();
      // Keep the original personal head immutable. Publish the rebased official
      // snapshot first, then advance the working head without a publication.
      if (rows.length) await persist(tx,scope,rows,randomUUID(),confirmation);
      if (drafts.length) await persist(tx,scope,drafts,randomUUID(),confirmation);
      await tx.query(`INSERT INTO "AnnualPublication" ("planId",revision,"coachId",competitions)
        SELECT "planId",revision,$2,competitions FROM jsonb_to_recordset($1::jsonb)
        AS x("planId" uuid,revision int,competitions jsonb)`, [JSON.stringify(publications),scope.coachId]);
      await tx.query('UPDATE "AnnualPlan" SET locked=true WHERE id=$1',[planId]);
    }
    return preview;
  });
}

export async function manageAnnualSeason(input: unknown, expected: number, action: "lock" | "unlock" | "publish" | "archive" | "restore") {
  const { groupId, planId } = context.parse(input);
  return run(groupId, true, async (tx, scope) => {
    const row = await load(tx, scope, planId);
    const state = await publicationState(tx, planId);
    if (row.revision !== expected) throw conflict();
    if (action === "archive" || action === "restore") {
      if ((action === "archive") === state.archived) throw conflict();
      await tx.query('UPDATE "AnnualPlan" SET archived=$2 WHERE id=$1', [planId,action === "archive"]);
      return publicationState(tx,planId);
    }
    if (state.archived) throw conflict();
    if (action === "publish") {
      if (!row.athleteId || state.publications[0]?.revision === expected) throw conflict();
      const { data } = resolve(row.sections, row.model);
      validate(data, row.goals, row.effectiveFrom);
      const check = await sources(tx, scope, [{ ...row, sections:data }], row.athleteId);
      check(data, row, "write");
      // Calendar records are mutable. Freeze their visible labels and dates as
      // well as the immutable plan revision and its pinned group revision.
      const competitions = check.competitions(data.competitions);
      await tx.query(`INSERT INTO "AnnualPublication" ("planId",revision,"coachId",competitions)
        VALUES ($1,$2,$3,$4::jsonb)`, [planId,expected,scope.coachId,JSON.stringify(competitions)]);
    } else if (action !== "lock" && action !== "unlock") throw denied();
    await tx.query('UPDATE "AnnualPlan" SET locked=$2 WHERE id=$1', [planId,action !== "unlock"]);
    return publicationState(tx, planId);
  });
}

export async function readPublishedSeason(input: unknown, revision: number) {
  const { groupId, planId } = context.parse(input);
  if (!Number.isSafeInteger(revision) || revision < 1) throw denied();
  return run(groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, planId, revision);
    const { rows:[publication] } = await tx.query<{ competitions: Season["meets"] | null }>(
      'SELECT competitions FROM "AnnualPublication" WHERE "planId"=$1 AND revision=$2', [planId,revision]);
    if (!publication) throw denied();
    const { plan, check } = await snapshot(tx, scope, row);
    return {
      meets:publication.competitions ?? check.competitions(plan.data.competitions),
      templateRevision:row.templateRevision,
      structure:plan.data.structure, dives:plan.data.dives, goals:[...plan.goals,...plan.data.commonGoals],
      volumes:plan.data.volumes, strength:plan.data.strength,
      slots:plan.data.slots
    };
  });
}

type CalendarEvent = Awaited<ReturnType<typeof meetCalendar>>[number];

function seasonCompetition(event: CalendarEvent, start: string, end: string) {
  return event.shared && event.visibleAtReference && event.type === "COMPETITION" &&
    !event.cancelled && event.date >= start && event.end <= end;
}

// Calendar additions are live. Keep the initial revision, publications and
// explicit athlete selections independent of subsequent calendar changes.
async function annualCalendar(tx: Tx, scope: Scope, row: Revision, data: Sections) {
  const { start, end, preparation } = data.structure;
  const from = row.effectiveFrom > start ? row.effectiveFrom : start;
  const calendar = await meetCalendar(tx, scope, row.athleteId, from, end, preparation?.reference);
  const selected = new Set(data.competitions);
  const excluded = new Set(preparation?.excludedMeetIds);
  const custom = row.templateId && row.sections.competitions !== undefined;
  const meets = calendar.filter(e => {
    const entries = preparation?.meets.find(m => m.eventId === e.id)?.entries;
    if (!custom && row.athleteId && entries?.length && !entries.some(entry => entry.athleteId === row.athleteId)) return false;
    if (selected.has(e.id)) return !e.cancelled && e.type === "COMPETITION" && e.date >= from && e.date <= end;
    return !custom && !excluded.has(e.id) && seasonCompetition(e, from, end);
  });
  return { calendar, meets };
}

export async function recordObservation(input: unknown, item: unknown) {
  checkSize(item);
  const { groupId,planId } = context.parse(input);
  const entry = observation.parse(item);
  await run(groupId,true,async (tx,scope) => {
    const row = await load(tx,scope,planId);
    if (!row.athleteId) throw denied();
    const { plan } = await snapshot(tx,scope,row);
    if (entry.kind === "dive") await checkDive(tx,scope.clubId,row.athleteId,entry.dive);
    if (entry.kind === "goal" && ![...plan.data.commonGoals,...plan.goals].some(g =>
      g.id === entry.goalId && g.unit === entry.unit && g.measureMode !== "quality" && g.status !== "CANCELLED")) throw denied();
    await insertObservation(tx,scope,planId,row.athleteId,entry,randomUUID());
  });
}

export async function readAnnualSeason({ groupId, planId, athleteId }: PlanOption, includeDevelopment = true, blockParams?: Params) {
  return run(groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, planId);
    if (row.athleteId !== athleteId) throw denied();
    const { check, plan } = await snapshot(tx, scope, row);
    const { data, weeks, effectiveFrom: from, revision, checkedAt } = plan;
    const period = { start: from, end: data.structure.end };
    const first = revision === 1 ? row : await load(tx, scope, planId, 1);
    const original = effectiveSections(resolve(first.sections, first.model).data, first.effectiveFrom);
    const initialCheck = revision === 1 ? check : await sources(tx, scope, [{ ...first, sections: original }], athleteId);
    const initialMatches = revision === 1 ? plan.matches : initialCheck(original, first, "read");
    const ids = [...plan.matches, ...initialMatches].flatMap(m => m.sessionId ? [m.sessionId] : []);
    const types = await sessionTypes(tx, ids, athleteId);
    const completed = new Map<string, string>();
    const absences: string[] = [];
    function schedule(sections: Sections, matches: typeof plan.matches, meets: Season["meets"]) {
      const sessions: Session[] = [];
      for (const [index, slot] of sections.slots.entries()) {
        const match = matches[index];
        if (match.state === "CANCELLED" || match.state === "NOT_APPLICABLE") continue;
        const kind = match.sessionId && types.get(match.sessionId);
        sessions.push({ sourceId: match.sessionId, date: slot.date, volume: slot.volume, pool: !!kind && kind.pool, dryland: !!kind && kind.dryland,
          unknown: !kind || (!kind.pool && !kind.dryland) });
      }
      return { sessions, meets };
    }
    const events = athleteId ? await history(tx, planId, true) : [];
    const adjustedData = events.length ? { ...data, slots: adjusted(applicable(plan), adjustment(events)) } : data;
    const bySlot = new Map(plan.matches.map(m => [m.slotId, m]));
    const { meets, calendar:eventsCalendar } = await annualCalendar(tx, scope, row, data);
    const current = schedule(adjustedData, adjustedData.slots.map(s => bySlot.get(s.id)!), meets);
    const initial = schedule(original, initialMatches, initialCheck.competitions(original.competitions)
      .filter(e => inside(e.date, original.structure)));
    for (const [i, m] of plan.matches.entries()) {
      if (m.state === "ABSENT") absences.push(data.slots[i].date);
      if (m.sessionId && m.date && m.state === "COMPLETED" && inside(m.date, period)) completed.set(m.sessionId, m.date);
    }
    const sessions = Array.from(completed, ([id, date]) => ({ date, pool: false, dryland: false, ...types.get(id) }));
    const { annual, blocks } = breakdown(data, current, weeks, from);
    const priorities = new Map(data.structure.preparation?.meets.map(m => [m.eventId,m]));
    const weeklyVolumes = new Map(data.volumes.map(v => [v.week,v.volume]));
    const sourcesForVolume = [...new Set(ids)];
    const facts = await blockFacts(tx, scope, athleteId, sourcesForVolume);
    const today = toMontrealDateInputValue(new Date(checkedAt));
    const activity = await trainingHistory(tx, scope, athleteId, data.structure, today);
    const calendar = await calendarPoolVolumes(tx, scope, athleteId, period);
    const groupSize = athleteId ? undefined : (await tx.query<{ size:number }>(`
      SELECT count(*)::int AS size FROM "Athlete" a
      JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId" AND u.role='ATHLETE'
      WHERE a."clubId"=$1 AND a."groupId"=$2 AND a.active`,[scope.clubId,scope.groupId])).rows[0].size;
    const followers = athleteId ? [] : await linkedPlans(tx,scope,planId);
    const collectiveRules = new Map<string,Map<string,number>>();
    if (followers.length) {
      const latest = await latestDecisions(tx,followers.map(p=>p.planId));
      for (const person of followers) {
        const rules = adjustment(latest.get(person.planId) ?? []);
        if (!rules.size) continue;
        const personal = effectiveSections(resolve(person.sections,person.model).data,person.effectiveFrom);
        for (const slot of personal.slots) {
          const key=slotKey(slot);
          const percentage=rules.get(key);
          if (!percentage) continue;
          const people = collectiveRules.get(key) ?? new Map<string,number>();
          people.set(person.athleteId!,percentage);
          collectiveRules.set(key,people);
        }
      }
    }
    const development = includeDevelopment ? await readDevelopment(tx,scope,planId,athleteId,followers,data,from,meets) : undefined;
    const season: Season = {
      development,
      history: summarizeHistory(activity),
      weekly: weeklyVolume(plan, original, adjustedData.slots, facts, today, activity.rows, groupSize, calendar, { initialMatches, events, collectiveRules }),
      ...await publicationState(tx, planId),
      affected: athleteId ? 0 : followers.filter(f => impactOf(f,data)).length,
      volumeTargets:data.volumes, strength:data.strength,
      sessions:data.slots.map(({ date,time,content,duration,volume }) => ({ date,time,content,duration,volume })),
      volumes:weeks.map(w => ({
        week:w.start, volume:weeklyVolumes.get(w.start) ?? plannedVolume(current,w)
      })),
      competitionIds:meets.map(m => m.id),
      plannedWeeks: weeks.filter(w => data.volumes.some(v => v.week === w.start) || data.strength.some(s => s.week === w.start)
        || current.sessions.some(s => inside(s.date,w))).map(w => w.start),
      structure: data.structure, personalGoals: plan.goals, revision, checkedAt, planned: annual, blocks, absences,
      meets: annual.meets.map(event => {
        const meet = event.id ? priorities.get(event.id) : undefined;
        const entry = meet?.entries.find(e => e.athleteId === athleteId);
        return { ...event, priority:entry?.priority ?? (athleteId && meet?.entries.length ? undefined : meet?.priority) };
      }),
      initial: totals(initial, { start: first.effectiveFrom, end: original.structure.end }),
      completed: totals({ sessions, meets: [] }, period),
      missing: plan.matches.filter(m => m.state === "UNAVAILABLE").length,
      goals: [...plan.goals, ...data.commonGoals],
      results: await simulationResults(tx, completed, athleteId,development),
      inherited: keys.filter(k => plan.modes[k] === "INHERITED")
    };
    const blocksForNavigation = data.structure.blocks.filter(b => b.end >= from)
      .map(({ id, name, start, end }) => ({ id, name, start, end }));
    // The publication controls and the matrix must describe the same revision.
    const block = blockParams && await blockView(tx,scope,row,plan,blockParams,false,{
      original:{ data:original, matches:initialMatches, weeks:seasonWeeks(original.structure), effectiveFrom:first.effectiveFrom },
      events, facts, types, meets, calendar:eventsCalendar
    });
    return { structure: { ...data.structure, blocks: blocksForNavigation }, from, season, metrics:block?.metrics };
  });
}

// Keep the same authenticated snapshot and approved slot keys as readConstraintWeeks.
export async function readAnnualBlock({ groupId, planId, athleteId }: PlanOption, params: Params, full = false) {
  return run(groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, planId);
    if (row.athleteId !== athleteId) throw denied();
    const { plan } = await snapshot(tx, scope, row);
    return blockView(tx,scope,row,plan,params,full);
  });
}

type SeasonSources = {
  original: Schedule;
  events: Event[];
  facts: Awaited<ReturnType<typeof blockFacts>>;
  types: Awaited<ReturnType<typeof sessionTypes>>;
  meets: Season["meets"];
  calendar: Awaited<ReturnType<typeof annualCalendar>>["calendar"];
};

async function blockView(tx:Tx, scope:Scope, row:Stored, plan:Awaited<ReturnType<typeof snapshot>>["plan"],
  params:Params, full:boolean, cache?:SeasonSources) {
  const { planId, athleteId } = row;
  const { data, effectiveFrom: from, revision, checkedAt } = plan;
  const { blocks, block, week } = navigation(data.structure, from, params);
  const structure = { name:data.structure.name,start:data.structure.start,end:data.structure.end,weekStartsOn:data.structure.weekStartsOn,
    blocks: blocks.map(({ id, name, start, end }) => ({ id, name, start, end })) };
  const selected = data.structure.blocks.find(b => b.id === block?.id);
  if (!selected) return { structure, from, metrics: undefined };

  const original = cache?.original ?? (revision === 1
    ? plan
    : (await snapshot(tx, scope, await load(tx, scope, planId, 1))).plan);
  const events = cache?.events ?? (athleteId ? await history(tx, planId) : []);
  const ids = new Set(plan.matches.flatMap(m =>
    m.sessionId && m.date && m.date >= from && inside(m.date, selected) && m.state !== "CANCELLED" ? [m.sessionId] : []));
  const facts = cache ? cache.facts.filter(f => ids.has(f.id)) : await blockFacts(tx,scope,athleteId,[...ids]);
  const stale = staleRules(plan, events).length;
  const completed = new Map(facts.filter(f => f.done).map(f => [f.id, f.date]));
  const results = await simulationResults(tx, completed, athleteId);
  const { calendar, meets } = cache ?? await annualCalendar(tx, scope, row, data);
  const types = cache?.types ?? await sessionTypes(tx, [...ids], athleteId);
  const today = toMontrealDateInputValue(new Date(checkedAt));
  const currentWeek = !params.week && inside(today,selected) ? plan.weeks.find(w => inside(today,w)) : undefined;
  const summary = blockMetrics(selected, plan, original, events, facts,
    meets, [...plan.goals, ...data.commonGoals], !!athleteId, currentWeek?.number ?? week.number, full, types);
  const template = row.model?.structure.blocks.find(b => b.id === selected.id);
  const priority = new Map(data.structure.preparation?.meets.map(m => [m.eventId,m]));
  const relevant = new Set(summary.competitions.map(m => m.id));
  const memberIds = athleteId ? [] : [...new Set([...priority.values()].flatMap(m =>
    relevant.has(m.eventId) ? m.entries.map(e => e.athleteId) : []))];
  const roster = new Map<string,string>();
  if (memberIds.length) {
    const { rows } = await tx.query<{id:string; label:string}>(`
      SELECT a.id,concat_ws(' ',u."firstName",u."lastName") AS label
      FROM "Athlete" a JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId" AND u.role='ATHLETE'
      WHERE a."clubId"=$1 AND a."groupId"=$2 AND a.active AND a.id=ANY($3::text[])`,
      [scope.clubId,scope.groupId,memberIds]);
    for (const a of rows) roster.set(a.id,a.label);
  }
  const competitions = summary.competitions.map(m => {
    const match = m.id ? priority.get(m.id) : undefined;
    const entry = match?.entries.find(e => e.athleteId === athleteId);
    const audience = athleteId ? undefined : match?.entries.map(e => roster.get(e.athleteId)).filter(Boolean).join(", ");
    return { ...m, audience, priority:entry?.priority ?? (athleteId && match?.entries.length ? undefined : match?.priority ?? m.priority) };
  });
  return { structure, from, metrics: { ...summary, competitions,
    camps:calendar.filter(e => e.type === "CAMP" && !e.cancelled && e.date <= selected.end && e.end >= from && e.end >= selected.start)
      .map(({title,date,end}) => ({title,date,end})),
    breaks:data.structure.preparation?.breaks.filter(b => b.start <= selected.end && b.end >= selected.start) ?? [],
    // Reuse the authorized, resolved structure (including individual overrides).
    blockWeeks:plan.weeks.filter(w => w.start <= selected.end && w.end >= selected.start && w.end >= from).map(w => w.start),
    sources:data.structure.blocks.filter(b => b.id !== selected.id && b.end >= from && (b.capabilities?.length || (!b.capabilities && data.structure.axes?.some(a => a.cells.some(c => c.id === b.id)))))
      .map(({id,name,start,end,capabilities}) => ({id,name,start,end,capabilities:capabilities ?? (data.structure.axes ?? []).filter(a => a.cells.some(c => c.id === id)).map(a => ({id:a.id,axisId:a.id,area:a.kind,levels:[],hidden:false})),
        weeks:plan.weeks.filter(w => w.end >= from && overlap(w,{start,end})).map(w => w.start)})),
    block:selected, axes:data.structure.axes ?? [], personal:plan.goals, common:data.commonGoals,
    inherited:plan.modes.structure === "INHERITED", template, readOnly:row.locked || row.archived,
    priorities:blockPriorities(data,selected.id,plan.goals), stale, checkedAt, revision, sequence: events.at(-1)?.sequence ?? 0, results } };
}

type Individual = { planId: string; groupId: string; athleteId: string };

async function latestDecisions(tx: Tx, planIds:string[]) {
  const latest = await tx.query<Pick<Event,"sequence"|"decision"> & {planId:string; previous:Decision["rule"]}>(`
      SELECT DISTINCT ON ("planId",decision->>'id') "planId",decision,sequence,
        lead(decision->'rule') OVER (PARTITION BY "planId",decision->>'id' ORDER BY sequence DESC) AS previous
      FROM "AnnualPlanConstraint" WHERE "planId"=ANY($1::uuid[])
      ORDER BY "planId",decision->>'id',sequence DESC`,[planIds]);
    return Map.groupBy(latest.rows, e => e.planId);
}

// Preserve the calendar's audience and private notes on the server.
export async function logisticsTarget(input: unknown, revision:number, eventId:string) {
  const c = context.parse(input);
  return run(c.groupId,false,async (tx,scope) => {
    const row=await load(tx,scope,c.planId);
    if (row.locked || row.archived) throw denied();
    if (row.revision!==revision) throw conflict();
    const target=row.athleteId ? "athlete:"+row.athleteId : "group:"+scope.groupId;
    if (!eventId) return {target,notes:""};
    const data=resolve(row.sections,row.model).data;
    const {calendar}=await annualCalendar(tx,scope,row,data);
    const event=calendar.find(e=>e.id===eventId && !e.cancelled);
    if (!event) throw denied();
    const {rows:[source]}=await tx.query<{notes:string|null}>(`
      SELECT notes FROM "PlanningEvent" WHERE id=$1 AND "clubId"=$2 AND "cancelledAt" IS NULL`,
      [event.id,scope.clubId]);
    if (!source) throw conflict();
    return { target:!event.shared ? target : event.groupId ? "group:"+event.groupId : "club", notes:source.notes ?? "" };
  });
}

export async function readLogistics(input: unknown) {
  const c = context.parse(input);
  return run(c.groupId,false,async (tx,scope) => {
    const root = await load(tx,scope,c.planId);
    const { plan } = await snapshot(tx,scope,root);
    const { calendar, meets } = await annualCalendar(tx,scope,root,plan.data);
    const selected = new Set(meets.map(m => m.id));
    const roster = await tx.query<{ athleteId:string; label:string }>(`
      SELECT a.id AS "athleteId",concat_ws(' ',u."firstName",u."lastName") AS label
      FROM "Athlete" a JOIN "User" u ON u.id=a."userId" AND u."clubId"=a."clubId" AND u.role='ATHLETE'
      WHERE a.active AND a."clubId"=$1 AND a."groupId"=$2 AND ($3::text IS NULL OR a.id=$3)
      ORDER BY label,a.id`,[scope.clubId,scope.groupId,root.athleteId]);
    const people = root.athleteId ? [root] : await linkedPlans(tx,scope,c.planId);
    const resolved = people.map(row => ({
      ...row, data:effectiveSections(resolve(row.sections,row.model).data,row.effectiveFrom)
    }));
    const check = await sources(tx,scope,resolved.map(r => ({...r,sections:r.data})),root.athleteId);
    const byPlan = await latestDecisions(tx,people.map(p=>p.planId));
    const persons = resolved.map(row => {
      const matches = check(row.data,row,"read");
      const events = (byPlan.get(row.planId) ?? []).sort((a,b) => a.sequence-b.sequence);
      const cancelled = events.flatMap(e => !e.decision.rule && e.previous ? [e.previous] : []);
      const schedule = { ...row,matches,weeks:seasonWeeks(row.data.structure) };
      const stale = new Set(staleRules(schedule,events));
      const slots = applicable(schedule);
      const rules = activeRules(events).map(rule => {
        const approved = new Set(events.find(e => e.decision.id === rule.id)!.decision.approved);
        const affected = slots.filter(s => approved.has(slotKey(s)));
        const remaining = events.filter(e => e.decision.id !== rule.id);
        const before = adjusted(affected,adjustment(remaining));
        const after = adjusted(affected,adjustment(events));
        const minutes = (rows: Sections["slots"]) => rows.reduce((sum,s) => sum+s.duration,0);
        return { rule, stale:stale.has(rule.id), sessions:affected.length,
          before:scheduledLoad(before), after:scheduledLoad(after), minutes:minutes(after)-minutes(before) };
      });
      return { planId:row.planId, athleteId:row.athleteId!, revision:row.revision,
        label:roster.rows.find(a => a.athleteId === row.athleteId)?.label ?? "Athlète",
        sequence:events.at(-1)?.sequence ?? 0, locked:row.locked || row.archived,
        start:row.effectiveFrom,end:row.data.structure.end,rules,cancelled,
        competitions:row.sections.competitions ?? null,
        absences:matches.flatMap((m,i) => m.state === "ABSENT" ? [m.date ?? row.data.slots[i].date] : []) };
    });
    return { roster:roster.rows, persons, slots:plan.data.slots, start:plan.effectiveFrom,
      revision:plan.revision, calendar:calendar.filter(m => !m.cancelled).map(m => ({...m,planned:selected.has(m.id)})) };
  });
}

async function history(tx: Tx, planId: string, recent = false) {
  const { rows } = await tx.query<Event>(`
    WITH latest AS (
      SELECT DISTINCT ON (decision->>'id') sequence
      FROM "AnnualPlanConstraint" WHERE "planId"=$1
      ORDER BY decision->>'id', sequence DESC
    ), recent AS (
      SELECT sequence FROM "AnnualPlanConstraint" WHERE "planId"=$1 ORDER BY sequence DESC LIMIT $2
    )
    SELECT sequence, revision, "createdAt", decision,
      CASE WHEN sequence IN (SELECT sequence FROM recent) THEN impact ELSE '{"weeks":[]}'::jsonb END AS impact
    FROM "AnnualPlanConstraint" WHERE "planId"=$1 AND
      (sequence IN (SELECT sequence FROM latest) OR sequence IN (SELECT sequence FROM recent))
    ORDER BY sequence`, [planId, recent ? 50 : 0]);
  return rows;
}

async function personal(tx: Tx, scope: Scope, c: Individual, recent = false) {
  const row = await load(tx, scope, c.planId);
  if (row.athleteId !== c.athleteId) throw denied();
  const { plan } = await snapshot(tx, scope, row);
  const events = await history(tx,c.planId,recent);
  return { plan, events, readOnly: row.locked || row.archived };
}

async function constraintData(input: unknown, recent: boolean) {
  const c = constraintContext.parse(input);
  return run(c.groupId, false, async (tx, scope) => {
    const { events, plan } = await personal(tx, scope, c, recent);
    const first = plan.revision === 1 ? plan : (await snapshot(tx, scope, await load(tx, scope, c.planId, 1))).plan;
    const weeks = aggregateWeeks(plan, first, events);
    const rules = activeRules(events);
    return {
      revision: plan.revision, sequence: events.at(-1)?.sequence ?? 0,
      start: plan.effectiveFrom, end: plan.data.structure.end, checkedAt: plan.checkedAt,
      blocks: plan.data.structure.blocks.filter(b => b.end >= plan.effectiveFrom)
        .map(({ id, start, end, name }) => ({ id, start: start < plan.effectiveFrom ? plan.effectiveFrom : start, end, name })),
      weeks, rules,
      stale: staleRules(plan, events),
      absences: plan.matches.flatMap((m, i) => m.state === "ABSENT" ? [m.date ?? plan.data.slots[i].date] : []),
      history: events.slice(-50).reverse().map(({ decision, createdAt, ...event }) => ({
        ...event, id: decision.id, rule: decision.rule, date: createdAt.toISOString()
      }))
    };
  });
}

export function readAnnualConstraints(input: unknown) {
  return constraintData(input, true);
}

// 06: no coach notes, medical details or raw session identifiers.
export async function readConstraintWeeks(input: unknown) {
  const { weeks, revision, sequence, checkedAt, stale } = await constraintData(input, false);
  return { weeks, revision, sequence, checkedAt, stale };
}

export async function readOwnRestrictions(input: unknown) {
  const { groupId, planId } = context.parse(input);
  const { user, clubId, athlete } = await requireAthlete();
  return withTransaction(async tx => {
    const result = await tx.query(`
      SELECT p.id FROM "AnnualPlan" p
      JOIN "Athlete" a ON a.id=p."athleteId" AND a."clubId"=p."clubId" AND a."groupId"=p."groupId"
      JOIN "User" u ON u.id=a."userId" AND u."clubId"=p."clubId"
      JOIN "TrainingGroup" g ON g.id=p."groupId" AND g."clubId"=p."clubId"
      WHERE p.id=$1 AND p."groupId"=$2 AND p."clubId"=$3 AND a.id=$4 AND a.active AND p."deletedAt" IS NULL
        AND u.id=$5 AND u.role='ATHLETE' AND u."accessEnabled" AND u."passwordSetAt" IS NOT NULL
      FOR SHARE OF p,a,u,g`, [planId, groupId, clubId, athlete.id, user.id]);
    if (!result.rows.length) throw denied();
    return activeRules(await history(tx, planId)).map(({ status, start, end, instruction, review }) =>
      ({ status, start, end, instruction, review }));
  });
}

export async function decideConstraint(input: unknown, confirmation?: string) {
  checkSize(input);
  const c = decision.parse(input);
  return run(c.groupId, confirmation !== undefined, async (tx, scope) => {
    return reviewDecision(tx, scope, c, confirmation);
  });
}

export async function decideAdaptations(input: unknown, confirmations?: string[]) {
  checkSize(input);
  if (!Array.isArray(input) || !input.length || input.length > 250) throw denied();
  const commands = input.map(item => decision.parse(item));
  const first = commands[0];
  unique(commands.map(c => c.planId));
  if (commands.some(c => c.groupId !== first.groupId) ||
      (confirmations && confirmations.length !== commands.length)) throw denied();
  return run(first.groupId, confirmations !== undefined, async (tx,scope) => {
    const results = [];
    for (const [i,c] of commands.entries()) {
      if (confirmations && typeof confirmations[i] !== "string") throw denied();
      results.push(await reviewDecision(tx,scope,c,confirmations?.[i]));
    }
    return results;
  });
}

async function reviewDecision(tx: Tx, scope: Scope, c: Decision, confirmation?: string) {
    const { plan, events, readOnly } = await personal(tx, scope, c);
    const digest = hash([scope, c, confirmation]);
    if (confirmation !== undefined) {
      const { rows: [receipt] } = await tx.query<{ requestHash: string; sequence: number; impact: { weeks: Impact[] } }>(`
        SELECT "requestHash", sequence, impact FROM "AnnualPlanConstraint" WHERE "planId"=$1 AND "requestId"=$2`,
        [c.planId, c.requestId]);
      if (receipt) {
        if (receipt.requestHash !== digest) throw conflict();
        return { sequence: receipt.sequence, weeks: receipt.impact.weeks, confirmation };
      }
    }
    if (readOnly) throw denied();
    if (plan.revision !== c.revision || (events.at(-1)?.sequence ?? 0) !== c.sequence) throw conflict();
    const prior = activeRules(events).find(r => r.id === c.id);
    if (!prior && (c.rule === null || c.id !== c.requestId)) throw denied();
    if (c.rule && (c.rule.start < plan.effectiveFrom || c.rule.end > plan.data.structure.end ||
        (c.rule.review && c.rule.review > plan.data.structure.end))) throw new Error("Période hors saison.");
    const period = c.rule;
    const approved = period ? applicable(plan).filter(s => concerns(s, period)).map(slotKey) : [];
    if ((period?.position || period?.equipment) && !approved.length)
      throw new Error("Aucune séance correspondante sur ce plan.");
    const sequence = c.sequence + 1;
    const event: Event = { sequence, revision: plan.revision, createdAt: new Date(),
      decision: { id: c.id, rule: c.rule, approved }, impact: { weeks: [] } };
    const before = aggregateWeeks(plan, plan, events);
    const after = aggregateWeeks(plan, plan, [...events, event]);
    const others = activeRules(events).filter(r => r.id !== c.id);
    const priorKeys = events.find(e => e.decision.id === c.id)?.decision.approved ?? [];
    const relevant = new Set([...priorKeys,...approved]);
    const affected = applicable(plan).filter(s => relevant.has(slotKey(s)));
    const oldLoad = adjusted(affected, adjustment(events));
    const newLoad = adjusted(affected, adjustment([...events,event]));
    const duration = (slots: Sections["slots"], week: {start:string;end:string}) =>
      slots.reduce((sum,s) => sum+(inside(s.date,week) ? s.duration : 0),0);
    const weeks: Impact[] = after.flatMap((w, i) => {
      if (!(prior && overlap(prior, w)) && !(c.rule && overlap(c.rule, w))) return [];
      const overlaps = others.filter(r => c.rule && overlap(r, c.rule) && overlap(r, w) && overlap(c.rule, w)).length;
      return [{ number: w.number, start: w.start, end: w.end, before: before[i].adjusted, after: w.adjusted, overlaps,
        affected:affected.filter(s => inside(s.date,w)).length, minuteDelta:duration(newLoad,w)-duration(oldLoad,w) }];
    });
    const token = hash([scope, c, approved, weeks, plan.matches]);
    if (confirmation !== undefined) {
      if (confirmation !== token) throw conflict();
      await tx.query(`
        INSERT INTO "AnnualPlanConstraint"
          ("planId",revision,sequence,"requestId","requestHash","coachId",decision,impact)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [c.planId, plan.revision, sequence, c.requestId, digest, scope.coachId, event.decision, { weeks }]);
    }
    return { sequence, weeks, confirmation: token };
}

async function prepare(tx: Tx, scope: Scope, c: Publication) {
  const { planId, expected, sections: model } = c;
  if (expected) {
    const head = await load(tx, scope, planId);
    if (head.athleteId) throw denied();
    if (head.revision !== expected) throw conflict();
  }
  // Collective confirmation updates working revisions. The publication
  // table alone determines which revision is official.
  if (expected) model.structure.draft = true;
  if (model.dives) throw denied();
  validate(model, [], model.structure.start);
  const followers = expected ? (await tx.query<Revision>(`
    SELECT ${projection} FROM "AnnualPlan" p
    JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
    JOIN "Athlete" a ON a.id=p."athleteId" AND a."clubId"=p."clubId" AND a."groupId"=p."groupId" AND a.active
    WHERE p."templateId"=$1 AND p."deletedAt" IS NULL AND p."clubId"=$2 AND p."groupId"=$3 ORDER BY p.id`,
    [planId, scope.clubId, scope.groupId])).rows : [];
  const template: Revision = { planId, revision: expected + 1, sections: model, goals: [],
    effectiveFrom: model.structure.start, athleteId: null, templateId: null, templateRevision: null };
  const attached: Revision[] = [
    ...followers.map(f => ({ ...f, revision: f.revision + 1, templateRevision: template.revision,
      effectiveFrom: !f.sections.structure && model.structure.start > f.effectiveFrom
        ? model.structure.start : f.effectiveFrom })),
    ...c.add.map(a => ({ ...a, templateId: planId, templateRevision: template.revision,
      revision: 1, sections: {}, goals: [] }))
  ];
  unique([planId, ...attached.map(p => p.planId)]);
  await members(tx, scope, attached.map(p => p.athleteId!));
  const rows = [template, ...attached];
  const check = await sources(tx, scope, rows);
  check(model, template, "write");
  const impacts = attached.map(row => {
    const { data } = resolve(row.sections, model);
    let problem: string | null = null;
    try {
      validate(data, row.goals, row.effectiveFrom);
      check(data, row, "write");
    } catch (error) {
      problem = error instanceof Error ? error.message : "Conflit de plan.";
    }
    return { athleteId: row.athleteId, planId: row.planId, expected: row.revision - 1,
      effectiveFrom: row.effectiveFrom, end: data.structure.end,
      custom: keys.filter(k => k in row.sections), problem };
  });
  const preview = { impacts, confirmation: hash([scope, c, impacts]) };
  return { preview, rows };
}

export async function previewAnnualPublication(input: unknown) {
  checkSize(input);
  const c = publication.parse(input);
  return run(c.groupId, false, async (tx, scope) => (await prepare(tx, scope, c)).preview);
}

async function individual(tx: Tx, scope: Scope, c: Exclude<Command, Publication>): Promise<Revision> {
  let row: Revision;
  let model: Sections | undefined;
  if (c.action === "create" || c.action === "copy") {
    await members(tx, scope, [c.athleteId]);
    let data: Sections;
    if (c.action === "create") data = c.sections;
    else {
      if (c.source.groupId !== scope.groupId) throw denied();
      const source = await load(tx, scope, c.source.planId, c.source.revision);
      data = effectiveSections(resolve(source.sections, source.model).data, source.effectiveFrom);
      // Copy the schedule, never the execution, evidence or personal objectives.
      data.competitions = [];
      delete data.portrait;
      delete data.dives;
      delete data.structure.axes;
      delete data.structure.preparation;
      data.commonGoals = [];
      for (const slot of data.slots) {
        delete slot.sessionId;
        delete slot.planningEventId;
      }
    }
    row = { planId: c.planId, athleteId: c.athleteId, revision: 1, effectiveFrom: data.structure.start,
      sections: data, goals: c.action === "create" ? c.goals : [], templateId: null, templateRevision: null };
    if (c.action === "copy") {
      row.copiedFromId = c.source.planId;
      row.copiedFromRevision = c.source.revision;
    }
  } else {
    const current = await load(tx, scope, c.planId);
    if (!current.athleteId) throw denied();
    if (current.revision !== c.expected) throw conflict();
    if (c.action === "detach") return (await detachedRevisions(tx,scope,[current]))[0];
    row = { ...current, revision: current.revision + 1 };
    model = current.model;
    row.sections = applyChanges(current.sections, c.changes, !!current.templateId);
    row.goals = c.goals ?? current.goals;
    const start = (row.sections.structure ?? model!.structure).start;
    if (start > current.effectiveFrom || !current.hasLinkHistory) row.effectiveFrom = start;
  }
  const { data } = resolve(row.sections, model);
  validate(data, row.goals, row.effectiveFrom);
  if ((c.action === "create" || (c.action === "edit" && c.changes.dives)) && row.athleteId) {
    const { meets } = await annualCalendar(tx, scope, row, data);
    await checkTargets(tx,scope.clubId,row.athleteId,data.dives ?? [],meets);
  }
  // A past model session can have been cancelled since publication. It is
  // outside this membership, but explicit personal references must be checked.
  if (!row.sections.slots) data.slots = data.slots.filter(s => s.date >= row.effectiveFrom);
  const check = await sources(tx, scope, [{ ...row, sections: data }]);
  check(data, row, "write");
  return row;
}

async function persist(tx: Tx, scope: Scope, rows: Revision[], requestId: string, digest: string) {
  // Heads and snapshots are written in batches. The deferred FK requires all
  // heads to point at a published revision at commit, including on first insert.
  const batch = JSON.stringify(rows.map(({ planId, revision, templateId, templateRevision, copiedFromId, copiedFromRevision,
    athleteId, effectiveFrom, goals, sections }) =>
    ({ planId, revision, templateId, templateRevision, copiedFromId, copiedFromRevision, athleteId, effectiveFrom, goals, sections })));
  const result = await tx.query(`
    WITH changes AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS x("planId" uuid, revision int,"templateId" uuid,"athleteId" text)
    ), inserted AS (
      INSERT INTO "AnnualPlan" (id,"clubId","groupId","athleteId","templateId",revision)
      SELECT "planId",$2,$3,"athleteId","templateId",1 FROM changes WHERE revision=1
      ON CONFLICT DO NOTHING RETURNING id
    ), updated AS (
      UPDATE "AnnualPlan" p SET revision=x.revision,"templateId"=x."templateId" FROM changes x
      WHERE x.revision>1 AND p.id=x."planId" AND p."clubId"=$2 AND p."groupId"=$3
        AND p."deletedAt" IS NULL AND NOT p.locked AND NOT p.archived AND p.revision=x.revision-1 RETURNING p.id
    ) SELECT id FROM inserted UNION ALL SELECT id FROM updated`, [batch, scope.clubId, scope.groupId]);
  if (result.rows.length !== rows.length) {
    const blocked = await tx.query('SELECT id FROM "AnnualPlan" WHERE id=ANY($1::uuid[]) AND (locked OR archived)',
      [rows.map(r => r.planId)]);
    if (blocked.rows.length) throw new Error("Plan verrouillé ou archivé. Vérifiez aussi les plans liés.");
    throw conflict();
  }
  await tx.query(`
    INSERT INTO "AnnualPlanRevision" ("planId",revision,"templateId","templateRevision","coachId",
      "requestId","requestHash","effectiveFrom",sections,goals,"copiedFromId","copiedFromRevision")
    SELECT "planId",revision,"templateId","templateRevision",$2,$3,$4,"effectiveFrom",sections,goals,"copiedFromId","copiedFromRevision"
    FROM jsonb_to_recordset($1::jsonb) AS x("planId" uuid,revision int,"templateId" uuid,
      "templateRevision" int,"effectiveFrom" date,sections jsonb,goals jsonb,"copiedFromId" uuid,"copiedFromRevision" int)`,
    [batch, scope.coachId, requestId, digest]);
}

export async function mutateAnnualPlan(input: unknown) {
  checkSize(input);
  const c = command.parse(input);
  const digest = hash(c);
  return run(c.groupId, true, async (tx, scope) => {
    const { rows: [previous] } = await tx.query<{ revision: number; requestHash: string; athleteId: string | null }>(`
      SELECT r.revision,r."requestHash",p."athleteId" FROM "AnnualPlanRevision" r
      JOIN "AnnualPlan" p ON p.id=r."planId" AND p."deletedAt" IS NULL
      WHERE p.id=$1 AND r."requestId"=$2 AND p."clubId"=$3 AND p."groupId"=$4 AND r."coachId"=$5`,
      [c.planId, c.requestId, scope.clubId, c.groupId, scope.coachId]);
    if (previous) {
      if (previous.athleteId) await members(tx, scope, [previous.athleteId]);
      if (previous.requestHash !== digest) throw conflict();
      return { planId: c.planId, revision: previous.revision };
    }
    let rows: Revision[];
    if (c.action === "publish") {
      if (c.expected && (await publicationState(tx,c.planId)).publications.length) throw conflict();
      const { confirmation, ...proposal } = c;
      const prepared = await prepare(tx, scope, proposal);
      if (prepared.preview.confirmation !== confirmation || prepared.preview.impacts.some(i => i.problem)) throw conflict();
      rows = prepared.rows;
    } else rows = [await individual(tx, scope, c)];
    await persist(tx, scope, rows, c.requestId, digest);
    return { planId: c.planId, revision: rows[0].revision };
  });
}

async function groupDraft(tx: Tx, scope: Scope, head: Revision, data: Sections): Promise<Revision> {
  if (data.dives) throw denied();
  data.structure.draft = true;
  const draft = { ...head, revision:head.revision+1, sections:data, effectiveFrom:data.structure.start };
  validate(data,[],draft.effectiveFrom);
  const check = await sources(tx,scope,[draft]);
  check(data,draft,"write");
  return draft;
}

// Undo is a new immutable draft. A stale snackbar cannot undo another
// coach's edit or a publication, even after an unlock.
export async function undoGroupDraft(input: unknown, revision: number, requestId: string) {
  const { groupId,planId } = context.parse(input);
  if (!Number.isSafeInteger(revision) || revision < 2 || typeof requestId !== "string" ||
    !/^[a-f0-9-]{36}$/i.test(requestId)) throw denied();
  return run(groupId,true,async (tx,scope) => {
    const head = await load(tx,scope,planId);
    if (head.revision !== revision) throw conflict();
    const receipt = await tx.query(`SELECT 1 FROM "AnnualPlanRevision" r
      WHERE r."planId"=$1 AND r.revision=$2 AND r."requestId"=$3 AND r."coachId"=$4
        AND NOT EXISTS (SELECT 1 FROM "AnnualPublication" h WHERE h."planId"=$1 AND h.revision=$2)`,
      [planId,revision,requestId,scope.coachId]);
    if (!receipt.rows.length) throw conflict();
    const prior = await load(tx,scope,planId,revision-1);
    // An undo must never detach, rebase a linked plan or replace a training slot.
    if (head.athleteId !== prior.athleteId || head.templateId !== prior.templateId ||
        head.templateRevision !== prior.templateRevision ||
        hash(head.sections.slots ?? null) !== hash(prior.sections.slots ?? null)) throw conflict();
    const restored = head.athleteId ? await individual(tx,scope,{
      action:"edit", groupId,planId,expected:revision,requestId,goals:prior.goals,
      changes:Object.fromEntries((["structure","volumes","strength","competitions"] as const).flatMap(key => {
        const value = prior.sections[key];
        if (hash(value ?? null) === hash(head.sections[key] ?? null)) return [];
        return [[key,value ? { mode:"CUSTOM",value } : { mode:"INHERITED" }]];
      }))
    }) : await groupDraft(tx,scope,head,sections.parse(prior.sections));
    await persist(tx,scope,[restored],randomUUID(),hash([scope,planId,revision,"undo"]));
    return restored.revision;
  });
}

export async function changeAnnualSeason(input: unknown) {
  checkSize(input);
  const c = seasonUpdate.parse(input);
  const { groupId, planId, expected, requestId, dives, goals, competitions, volumes, strength } = c;
  return run(groupId,true,async (tx,scope) => {
    const row = await load(tx,scope,planId);
    const digest = hash([scope,c]);
    if (row.revision !== expected) {
      const receipt = await tx.query('SELECT 1 FROM "AnnualPlanRevision" WHERE "planId"=$1 AND revision=$2 AND "requestId"=$3 AND "requestHash"=$4 AND "coachId"=$5',
        [planId,expected+1,requestId,digest,scope.coachId]);
      if (!receipt.rows.length) throw conflict();
      return { saved:{ planId,revision:expected+1 } };
    }
    if (c.expectedPublication !== undefined) {
      const { publications } = await publicationState(tx,planId);
      if ((publications[0]?.revision ?? null) !== c.expectedPublication) throw conflict();
    }
    if (dives && !row.athleteId) throw denied();
    let structure = c.structure;
    if (c.blockPlan) {
      const { id, copy, ...fields } = c.blockPlan;
      const { capabilities } = fields;
      const current = resolve(row.sections,row.model).data.structure;
      const b = current.blocks.find(item => item.id === id);
      const validWeeks = new Set(seasonWeeks(current).filter(w => b && overlap(w,b) && w.end >= row.effectiveFrom).map(w => w.start));
      if (capabilities?.some(r => r.levels.some(l => !validWeeks.has(l.week) &&
          !b?.capabilities?.find(x => x.id === r.id)?.levels.some(old => old.week === l.week && old.value === l.value))))
        throw new Error("Semaine hors du bloc.");
      if (structure || !b || b.end < row.effectiveFrom) throw denied();
      structure = { ...current, blocks:current.blocks.map(b => {
        if (b.id === id) return { ...b, ...fields };
        if (!copy || !capabilities?.length || b.end < row.effectiveFrom) return b;
        const existing: NonNullable<typeof b.capabilities> = b.capabilities ?? (current.axes ?? []).filter(a => a.cells.some(cell => cell.id === b.id))
          .map(a => ({ id:a.id, axisId:a.id, area:a.kind, levels:[] }));
        const additions = capabilities.filter(r => !existing.some(other => other.id === r.id ||
          (r.axisId ? r.axisId === other.axisId : r.label === other.label && r.area === other.area)));
        return additions.length ? { ...b, capabilities:[...existing,...additions.map(r => ({...r,levels:[]}))] } : b;
      }) };
    }
    let slots: Sections["slots"] | undefined;
    if (structure?.preparation) {
      const current = resolve(row.sections,row.model).data;
      const prep = structure.preparation;
      const issue = preparationError(prep, structure);
      if (issue) throw new Error(issue);
      const prior = current.structure.preparation;
      const existing = new Set(prior?.meets.flatMap(m => m.entries.map(e => e.athleteId)));
      await members(tx,scope,[...new Set(prep.meets.flatMap(m => m.entries.map(e => e.athleteId))
        .filter(id => !existing.has(id)))]);
      if (c.applyScheduleFrom) {
        if (c.applyScheduleFrom <= toMontrealDateInputValue() || c.applyScheduleFrom < row.effectiveFrom ||
            c.applyScheduleFrom > current.structure.end) throw denied();
        const result = schedulePreview(current,prep,c.applyScheduleFrom);
        if (result.changed.length) slots = result.slots.filter(s => s.date >= row.effectiveFrom);
      }
    }
    const patch = { ...(slots && { slots }), ...(competitions && { competitions }), ...(structure && { structure }), ...(volumes && { volumes }), ...(strength && { strength }) };
    const draft = row.athleteId ? await individual(tx,scope,{
      groupId,planId,expected,requestId,action:"edit",goals,changes:{
        ...(dives && { dives:{ mode:"CUSTOM",value:dives } }),
        ...(structure && { structure:{ mode:"CUSTOM",value:structure } }),
        ...(slots && { slots:{ mode:"CUSTOM",value:slots } }),
        ...(competitions && { competitions:{ mode:"CUSTOM",value:competitions } }),
        ...(volumes && { volumes:{ mode:"CUSTOM",value:volumes } }),
        ...(strength && { strength:{ mode:"CUSTOM",value:strength } })
      }
    }) : await groupDraft(tx,scope,row,sections.parse({ ...row.sections,...patch,...(goals && { commonGoals:goals }) }));
    await persist(tx,scope,[draft],requestId,digest);
    return { saved:{ planId,revision:draft.revision } };
  });
}

export async function configurationRoster() {
  const { clubId, coach, user } = await requireFullAccessCoach();
  return withTransaction(async tx => {
    const result = await tx.query<{ groupId: string; name: string; athleteId: string | null; label: string; level: string | null }>(`
      SELECT g.id AS "groupId",g.name,a.id AS "athleteId",a.level,concat_ws(' ',au."firstName",au."lastName") AS label
      FROM "TrainingGroup" g
      JOIN "Coach" c ON c.id=g."coachId" AND c."clubId"=g."clubId"
      JOIN "User" u ON u.id=c."userId" AND u."clubId"=c."clubId"
      LEFT JOIN ("Athlete" a JOIN "User" au ON au.id=a."userId" AND au."clubId"=a."clubId" AND au.role='ATHLETE')
        ON a."groupId"=g.id AND a."clubId"=g."clubId" AND a.active
      WHERE g."clubId"=$1 AND c.id=$2 AND u.id=$3 AND u.email=$4 AND u."accessEnabled" AND u.role='COACH'
      ORDER BY g.name,g.id,label,a.id`, [clubId, coach.id, user.id, user.email]);
    return { roster: result.rows, coachId: coach.id };
  });
}

function checkPreparationPeriod(groupId: string, start: string, end: string, reference?: string) {
  if (typeof groupId !== "string" || !groupId || groupId.length > 128 || (reference && reference > toMontrealDateInputValue()) || ![start, end, reference ?? start].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d)) ||
      start > end || Date.parse(end) - Date.parse(start) > 6998 * 86400000) throw denied();
}

export async function preparationContext(groupId: string, start: string, end: string, reference?: string) {
  checkPreparationPeriod(groupId, start, end, reference);
  return run(groupId, false, async (tx, scope) => {
    const calendar = await meetCalendar(tx, scope, null, start, end, reference);
    const meets = calendar.filter(e => seasonCompetition(e, start, end))
      .map(({ id, title, date, end }) => ({ id, title, date, end }));
    return { meets };
  });
}

export async function preparationSchedule(groupId: string, start: string, end: string, reference?: string) {
  checkPreparationPeriod(groupId, start, end, reference);
  return run(groupId, false, async (tx, scope) => {
    const schedule = await tx.query<{ date: string; time: string; title: string; duration: number | null }>(`
      SELECT to_char(training.start_time AT TIME ZONE 'UTC' AT TIME ZONE $3,'YYYY-MM-DD') AS date,
        to_char(training.start_time AT TIME ZONE 'UTC' AT TIME ZONE $3,'HH24:MI') AS time,
        training.title, training.duration
      FROM (
        SELECT e.id, e."startsAt" AS start_time, e.title,
          coalesce(e.duration,extract(epoch from (e."endsAt"-e."startsAt"))::int/60) AS duration,
          e."createdAt" AS created
        FROM "PlanningEvent" e
        WHERE e."clubId"=$1 AND e."groupId"=$2 AND e."athleteId" IS NULL
          AND e.type='TRAINING_SCHEDULE' AND e."cancelledAt" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "TrainingSession" s WHERE s."planningEventId"=e.id)
        UNION ALL
        SELECT s.id, s.date, s.title, s.duration, e."createdAt"
        FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
        LEFT JOIN "PlanningEvent" e ON e.id=s."planningEventId"
        WHERE w."clubId"=$1 AND w."groupId"=$2 AND s."coachId"=$7
          AND s.status <> 'CANCELLED' AND s."calendarHiddenAt" IS NULL
          AND (s."planningEventId" IS NULL OR (e."clubId"=$1 AND (e."groupId"=$2 OR e."groupId" IS NULL)
            AND e."athleteId" IS NULL AND e."cancelledAt" IS NULL AND e.type='TRAINING_SCHEDULE'))
      ) training
      WHERE training.start_time >= ($4::date::timestamp AT TIME ZONE $3 AT TIME ZONE 'UTC')
        AND training.start_time < (($5::date+1)::timestamp AT TIME ZONE $3 AT TIME ZONE 'UTC')
        AND ($6::date IS NULL OR training.created < (($6::date+1)::timestamp AT TIME ZONE $3 AT TIME ZONE 'UTC'))
      ORDER BY training.start_time,training.id LIMIT 5000`, [scope.clubId, groupId, APP_TIME_ZONE, start, end, reference ?? null, scope.coachId]);
    return schedule.rows;
  });
}

export async function preparationAssessments(groupId: string, reference = toMontrealDateInputValue()) {
  if (typeof groupId !== "string" || !groupId || groupId.length > 128 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(reference) || reference > toMontrealDateInputValue()) throw denied();
  return run(groupId, false, async (tx, scope) => {
    const assessments = await tx.query<{ id: string; date: string; rating: number; dive: string }>(`
      SELECT DISTINCT ON (a.id) a.id, e."diveCode" AS dive, e.rating,
        to_char(e."evaluatedAt" AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS date
      FROM "Athlete" a JOIN "AthleteCompetitionDiveEvaluation" e ON e."athleteId"=a.id AND (to_jsonb(e)->>'coachId')=$3
      WHERE a."clubId"=$1 AND a."groupId"=$2 AND a.active
        AND e."evaluatedAt" < (($5::date+1)::timestamp AT TIME ZONE $4 AT TIME ZONE 'UTC')
      ORDER BY a.id,e."evaluatedAt" DESC,e.id`, [scope.clubId, groupId, scope.coachId, APP_TIME_ZONE, reference]);
    return assessments.rows;
  });
}

export async function configurationSource(input: unknown) {
  const c = context.parse(input);
  return run(c.groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, c.planId);
    const { structure, commonGoals } = resolve(row.sections, row.model).data;
    return { structure, objectives: [...commonGoals, ...row.goals].map(({ title, category, target, unit, due }) => ({ title, category, target, unit, due })), revision: row.revision, athleteId: row.athleteId };
  });
}

function scopeSummary(data: Sections) {
  return {
    structure: data.structure.blocks.length, competitions: data.competitions.length,
    volumes: data.volumes.length, strength: data.strength.length,
    slots: data.slots.length
  };
}

// The group lock protects this check through commit, including concurrent creations.
async function checkCalendar(tx: Tx, scope: Scope, c: Configuration, templateId?: string) {
  const ids = c.participants.map(p => p.athleteId);
  const { start, end } = c.structure;
  const { rows } = await tx.query<{ athleteId: string | null; planId: string; templateId: string | null }>(`
    SELECT p."athleteId",p.id AS "planId",p."templateId"
    FROM "AnnualPlan" p JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
    LEFT JOIN "AnnualPlanRevision" m ON m."planId"=r."templateId" AND m.revision=r."templateRevision"
    CROSS JOIN LATERAL (SELECT coalesce(r.sections->'structure',m.sections->'structure') AS value) s
    WHERE p."groupId"=$1 AND p."clubId"=$2 AND p."deletedAt" IS NULL
      AND (p."athleteId"=ANY($3::text[]) OR ($4 AND p."athleteId" IS NULL))
      AND ((s.value->>'start' <= $5 AND s.value->>'end' >= $6) OR p."templateId"=$7)`,
    [scope.groupId, scope.clubId, ids, c.group && !templateId, end, start, templateId ?? null]);
  const conflicts = new Map<string, string>();
  for (const row of rows) {
    if (!row.athleteId) throw new Error("Une saison de groupe chevauche ces dates.");
    if (row.templateId || !templateId || conflicts.has(row.athleteId))
      throw new Error("Un membre a déjà un plan sur cette période. Vérifiez la sélection.");
    conflicts.set(row.athleteId, row.planId);
  }
  return conflicts;
}

function customizeOnJoin(row: Revision, member: Configuration["participants"][number], model: Sections,
  structure: Sections["structure"]) {
  unique(member.custom);
  const visible = effectiveSections(model, member.effectiveFrom);
  for (const key of member.custom) {
    if (key in row.sections) continue;
    switch (key) {
      case "structure":
        row.sections.structure = structure;
        break;
      case "slots":
        row.sections.slots = visible.slots.map(s => ({ ...s, sessionId: undefined, planningEventId: undefined }));
        break;
      case "competitions":
        row.sections.competitions = [];
        break;
      case "strength":
        row.sections.strength = visible.strength;
        break;
      case "volumes":
        row.sections.volumes = visible.volumes;
        break;
    }
  }
}

async function configure(tx: Tx, scope: Scope, c: Configuration) {
  const link = c.source === "link";
  const ids = c.participants.map(p => p.athleteId);
  if (c.participants.some(p => p.effectiveFrom < c.structure.start || p.effectiveFrom > c.structure.end))
    throw new Error("Rattachement hors saison.");
  if (!link && c.participants.some(p => p.custom.length || (!c.group && p.effectiveFrom !== c.structure.start)))
    throw denied();
  unique([c.requestId, c.planId, c.origin?.planId, ...c.participants.map(p => p.planId)]);
  const origin = c.origin && await load(tx, scope, c.origin.planId);
  if (origin && origin.revision !== c.origin?.revision) throw conflict();
  const athleteId = c.group ? null : ids[0];
  let data: Sections = { structure: c.structure, slots: [], competitions: [], volumes: [], strength: [], commonGoals: [] };
  if (origin) {
    const source = resolve(origin.sections, origin.model).data;
    if (link) {
      if (origin.athleteId) throw denied();
      if (hash({ ...source.structure, draft: undefined }) !== hash({ ...c.structure, draft: undefined }) && !c.participants.every(p => p.custom.includes("structure")))
        throw new Error("Personnalisez les blocs ou reprenez les dates du modèle.");
      data = source;
    } else {
      if (c.source === "previous" && (origin.athleteId !== athleteId || source.structure.end >= c.structure.start))
        throw new Error("Choisissez une saison antérieure du même propriétaire.");
      if (c.source === "template" && origin.athleteId) throw denied();
      if (c.source === "athlete" && origin.athleteId === athleteId) throw denied();
      if (c.importSchedule !== false) data = duplicateSchedule(effectiveSections(source, origin.effectiveFrom), c.structure);
    }
  }
  // A configuration creates the coach's working revision. Only a subsequent
  // confirmed group publication releases the template.
  if (!link) data.structure = { ...data.structure, draft: true };
  const prep = c.structure.preparation;
  if (link && (c.objectives?.length || c.importSchedule)) throw denied();
  if (!link) {
    if (prep) {
      const issue = preparationError(prep, c.structure);
      if (issue) throw new Error(issue);
      checkSelection(c);
      const repeated = new Set<string>();
      for (const meet of prep.meets) {
        if (meet.eventId && repeated.has(meet.eventId)) throw new Error("Référence de compétition en double.");
        if (meet.eventId) repeated.add(meet.eventId);
      }
      if (prep.reference && prep.reference > toMontrealDateInputValue()) throw new Error("Période de référence future.");
      if (prep.meets.some(m => m.eventId)) {
        const events = await meetCalendar(tx, scope, null, c.structure.start, c.structure.end);
        const byId = new Map(events.map(e => [e.id,e]));
        for (const m of prep.meets) {
          if (!m.eventId) continue;
          const event = byId.get(m.eventId);
          if (!event || event.cancelled || event.date !== m.start || event.end !== m.end || event.type !== "COMPETITION")
            throw new Error("Référence de compétition modifiée.");
        }
      }
      if (trainingTotals(prep.week).days) {
        data.slots = trainingSlots(prep, c.structure);
      } else if (prep.breaks.length) {
        data.slots = data.slots.filter(slot => !prep.breaks.some(b => !b.reduced && slot.date >= b.start && slot.date <= b.end));
      }
      data.competitions = prep.meets.flatMap(m => m.eventId &&
        (c.group || !m.entries.length || m.entries.some(e => e.athleteId === athleteId)) ? [m.eventId] : []);
    }
    if (c.objectives?.some(g => g.status !== "PLANNED" || g.evaluationId || g.competitionId || g.evidence))
      throw new Error("Objectif initial invalide.");
    if (c.group) data.commonGoals = c.objectives ?? [];
  }
  const templateId = link ? origin!.planId : null;
  const overlaps = await checkCalendar(tx, scope, c, templateId ?? undefined);
  const root: Revision = {
    planId: c.planId, revision: 1, athleteId, sections: data, goals: [],
    effectiveFrom: data.structure.start, templateId: null, templateRevision: null,
    copiedFromId: origin?.planId, copiedFromRevision: origin?.revision
  };
  const rows: Revision[] = link ? [] : [root];
  if (link || c.group) {
    for (const member of c.participants) {
      const existing = overlaps.get(member.athleteId);
      if (existing && existing !== member.planId) throw conflict();
      rows.push({ planId: member.planId, athleteId: member.athleteId, effectiveFrom: member.effectiveFrom,
        revision: 1, sections: {}, goals: [], templateId: templateId ?? root.planId,
        templateRevision: link ? origin!.revision : 1 });
    }
  }
  // Read all standalone overrides together. Never replace a linked plan or
  // discard a local section implicitly when joining an existing season.
  if (overlaps.size) {
    const previous = await tx.query<Revision>(`
      SELECT ${projection} FROM "AnnualPlan" p JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
      WHERE p.id=ANY($1::uuid[]) AND p."groupId"=$2 AND p."clubId"=$3 AND p."templateId" IS NULL AND p."deletedAt" IS NULL`,
      [Array.from(overlaps.values()), scope.groupId, scope.clubId]);
    const byId = new Map(previous.rows.map(p => [p.planId, p]));
    for (const row of rows) {
      const prior = byId.get(row.planId);
      if (!prior) continue;
      if (prior.athleteId !== row.athleteId || prior.effectiveFrom > row.effectiveFrom) throw conflict();
      row.revision = prior.revision + 1;
      row.goals = prior.goals;
      if (prior.sections.commonGoals?.length) throw new Error("Objectifs communs incompatibles avec ce lien.");
      row.sections = prior.sections;
      delete row.sections.commonGoals;
    }
  }
  if (link) {
    c.participants.forEach((member, i) => customizeOnJoin(rows[i], member, data, c.structure));
  }
  const assignments = new Map(c.participants.map(p => [p.athleteId, p]));
  for (const row of rows) {
    if (!row.athleteId) continue;
    const member = assignments.get(row.athleteId)!;
    if (member.portrait) {
      if (row.sections.portrait) throw new Error("Un portrait existe déjà. Conservez-le avant de rattacher le plan.");
      row.sections.portrait = member.portrait;
    }
    const goals = [...(!c.group && !link ? c.objectives ?? [] : []), ...member.objectives ?? []];
    if (goals.some(g => g.status !== "PLANNED" || g.evaluationId || g.competitionId || g.evidence))
      throw new Error("Objectif individuel invalide.");
    row.goals = [...row.goals, ...goals];
    if (!link && prep && c.group && prep.meets.some(m => m.entries.length)) {
      const competitions = prep.meets.flatMap(m => m.eventId && (!m.entries.length || m.entries.some(e => e.athleteId === row.athleteId)) ? [m.eventId] : []);
      if (competitions.length !== data.competitions.length) row.sections.competitions = competitions;
    }
  }
  const check = await sources(tx, scope, link ? [origin!, ...rows] : rows);
  const impacts = rows.map(row => {
    const resolved = resolve(row.sections, row.templateId ? data : undefined).data;
    validate(resolved, row.goals, row.effectiveFrom);
    const visible = effectiveSections(resolved, row.effectiveFrom);
    check(visible, row, "write");
    return { planId: row.planId, athleteId: row.athleteId, from: row.effectiveFrom, end: visible.structure.end,
      revision: row.revision, custom: keys.filter(k => k in row.sections), counts: scopeSummary(visible) };
  });
  const planId = c.group ? templateId ?? c.planId : rows[0].planId;
  const confirmation = hash([scope, c, impacts]);
  return { rows, preview: { planId, athleteId, impacts, confirmation } };
}

export async function configureAnnualPlan(input: unknown, confirmation?: string) {
  checkSize(input);
  const c = configuration.parse(input);
  if (!!c.origin !== (c.source !== "blank") || (!c.group && c.participants.length !== 1)
    || (c.source === "link" && !c.participants.length)) throw new Error("Sélection incomplète.");
  return run(c.groupId, confirmation !== undefined, async (tx, scope) => {
    await members(tx, scope, c.participants.map(p => p.athleteId));
    if (confirmation !== undefined) {
      const anchor = c.source === "link" ? c.participants[0]?.planId : c.planId;
      const receipt = await tx.query<{ requestHash: string }>(`
        SELECT r."requestHash" FROM "AnnualPlan" p JOIN "AnnualPlanRevision" r ON r."planId"=p.id
        WHERE p.id=$1 AND p."clubId"=$2 AND p."groupId"=$3 AND p."deletedAt" IS NULL AND r."coachId"=$4 AND r."requestId"=$5`,
        [anchor, scope.clubId, scope.groupId, scope.coachId, c.requestId]);
      if (receipt.rows.length) {
        if (receipt.rows[0].requestHash !== hash([c, confirmation])) throw conflict();
        const destination = c.source === "link" && c.group ? c.origin!.planId : anchor;
        return { planId: destination,
          athleteId: c.group ? null : c.participants[0].athleteId, impacts: [], confirmation };
      }
    }
    const { rows, preview } = await configure(tx, scope, c);
    if (confirmation !== undefined) {
      if (confirmation !== preview.confirmation) throw conflict();
      await persist(tx, scope, rows, c.requestId, hash([c, confirmation]));
    }
    return preview;
  });
}

export async function readAnnualCompetitions({ groupId, planId, athleteId }: PlanOption, params: Params) {
  return run(groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, planId);
    if (row.athleteId !== athleteId) throw denied();
    const { plan } = await snapshot(tx, scope, row);
    const { structure } = plan.data;
    const from = plan.effectiveFrom;
    const { block } = navigation(structure, from, params);
    const { calendar, meets } = await annualCalendar(tx, scope, row, plan.data);
    const planned = new Set(meets.map(m => m.id));
    const events = calendar.filter(e => block
      ? e.date <= block.end && e.end >= block.start
      : !structure.blocks.some(b => b.start <= e.date && b.end >= e.date))
      .map(e => ({ ...e, planned: planned.has(e.id) }));
    const selected = events.find(e => e.id === params.meet) ?? events[0];
    const detail = selected?.type === "COMPETITION" && athleteId
      ? await competitionDetail(tx, scope, athleteId, selected) : null;
    return { structure, from, competition: {
      targets: selected && athleteId ? await competitionTargets(tx,scope.clubId,athleteId,plan.data,selected.id) : [],
      events, selected, detail, revision: row.revision, checkedAt: plan.checkedAt
    } };
  });
}

export async function saveAnnualCompetition(input: unknown) {
  checkSize(input);
  const c = competitionCommand.parse(input);
  return run(c.groupId, true, async (tx, scope) => {
    const row = await load(tx, scope, c.planId);
    if (row.athleteId !== c.athleteId) throw denied();
    if (row.revision !== c.revision) throw conflict();
    const { data } = resolve(row.sections, row.model);
    const events = await meetCalendar(tx, scope, c.athleteId, row.effectiveFrom, data.structure.end);
    const meet = events.find(e => e.id === c.eventId && e.type === "COMPETITION");
    if (!meet) throw denied();
    return appendRound(tx, scope, meet, c);
  });
}

function volumeSuggestions(plan: Awaited<ReturnType<typeof snapshot>>["plan"], week: {start:string;end:string}, events: Awaited<ReturnType<typeof history>>) {
  const rules = adjustment(events);
  const active = activeRules(events).filter(rule => rule.status !== "Normal");
  const slots = adjusted(applicable(plan).filter(s => inside(s.date, week)),rules);
  const target = plan.data.volumes.find(v => v.week === week.start)?.volume;
  const proposals = suggestedVolumes(slots, target);
  const linked = new Set(plan.matches.filter(m => m.sessionId).map(m => m.slotId));
  const result = new Map<string,number>();
  for (const [i,s] of slots.entries()) {
    const value = proposals[i];
    if (value == null || s.volume != null || s.duration === s.dryland || s.sessionId ||
        linked.has(s.id) ||
        active.some(r => inside(s.date,r))) continue;
    result.set(s.id,value);
  }
  return result;
}

export async function readAnnualWeek({ groupId, planId, athleteId }: PlanOption, params: Params) {
  return run(groupId, false, async (tx, scope) => {
    const row = await load(tx, scope, planId);
    if (row.athleteId !== athleteId) throw denied();
    const { plan } = await snapshot(tx, scope, row);
    const { data, revision, checkedAt, effectiveFrom: from } = plan;
    const today = toMontrealDateInputValue(new Date(checkedAt));
    const current = plan.weeks.find(w => inside(today,w));
    const { week, blocks } = navigation(data.structure, from, { ...params,
      week: params.week ?? (!params.block && current ? String(current.number) : undefined) });
    const structure = { ...data.structure, blocks: blocks.map(({ id, name, start, end }) => ({ id, name, start, end })) };
    const dates = daysOf(week, from);
    const range = { ...week, start: dates[0] };
    const first = revision === 1 ? plan : (await snapshot(tx, scope, await load(tx, scope, planId, 1))).plan;
    const events = athleteId ? await history(tx, planId) : [];
    const ids = new Set(plan.matches.flatMap(m => m.sessionId && m.date && inside(m.date, range) &&
      m.state !== "CANCELLED" ? [m.sessionId] : []));
    const facts = await blockFacts(tx, scope, athleteId, [...ids]);
    const factsById = new Map(facts.map(f => [f.id, f]));
    const { meets } = await annualCalendar(tx, scope, row, data);
    const summary = blockMetrics({ id: "week", name: "", ...range, phases: [] }, plan, first, events,
      facts, [], [], !!athleteId, week.number);
    const total = summary.total;
    const proposals = volumeSuggestions(plan, week, events);
    const blocksThisWeek = data.structure.blocks.filter(b => overlap(b,range));
    const priorities = blocksThisWeek.flatMap(b => blockPriorities(data,b.id,plan.goals,week.start));
    const ranks = new Map<string,"A"|"B"|"C">();
    for (const goal of [...data.commonGoals,...plan.goals]) {
      if (goal.priority && priorities.includes(goal.title)) ranks.set(goal.title,goal.priority);
    }
    for (const title of priorities) {
      const level = / · priorité ([123])$/.exec(title)?.[1];
      if (level) ranks.set(title,level === "3" ? "A" : level === "2" ? "B" : "C");
    }
    const target = data.volumes.find(v => v.week === week.start);
    const limits = adjustment(events);
    const bySlotId = new Map(adjusted(applicable(plan), limits).map(s => [s.id, s.volume]));
    const stale = new Set(staleRules(plan, events));
    const restrictions = activeRules(events).filter(r => overlap(r, range)).map(r => ({ ...r, stale: stale.has(r.id) }));
    const base = new Map((row.model ?? first.data).slots.map(s => [s.id,s]));
    const prior = new Map<string, Sections["slots"][number]>();
    for (const s of applicable(plan)) {
      if (s.date >= range.start) continue;
      const key = new Date(s.date).getUTCDay()+s.position;
      const previous = prior.get(key);
      if (!previous || previous.date < s.date) prior.set(key,s);
    }
    const slots = data.slots.flatMap((slot, index) => {
      if (!inside(slot.date, range)) return [];
      const match = plan.matches[index];
      const fact = match.sessionId ? factsById.get(match.sessionId) : undefined;
      const reference = match.state === "NOT_APPLICABLE" ? undefined : base.get(slot.id);
      const adapted = !!athleteId && !!row.model && plan.modes.slots === "CUSTOM" && hash(reference ?? null) !== hash(slot);
      const last = prior.get(new Date(slot.date).getUTCDay()+slot.position);
      const previous = last && { date:last.date,content:last.content };
      return [{ slot, match, reference, previous, adapted, proposal: proposals.get(slot.id), applicable: bySlotId.has(slot.id), adjusted: bySlotId.get(slot.id),
        done: fact?.done, dives: fact?.dives, people: fact?.people, absent: fact?.absent }];
    });
    const choices = await sessionChoices(tx, scope, athleteId, range.start, range.end);
    const roster = (await tx.query<{id:string; revision:number; changes:number; issue:string|null}>(`
      SELECT p.id, p.revision, caution.issue, count(*) FILTER (WHERE s.value IS DISTINCT FROM original.value AND s.value IS NOT NULL)::int AS changes
      FROM "AnnualPlan" p JOIN "AnnualPlanRevision" r ON r."planId"=p.id AND r.revision=p.revision
      JOIN "AnnualPlanRevision" m ON m."planId"=r."templateId" AND m.revision=r."templateRevision"
      JOIN "Athlete" a ON a.id=p."athleteId" AND a."clubId"=$1 AND a."groupId"=$2 AND a.active
      LEFT JOIN LATERAL (
        SELECT string_agg(DISTINCT rule->>'instruction',' · ') AS issue FROM (
          SELECT DISTINCT ON (decision->>'id') decision->'rule' AS rule
          FROM "AnnualPlanConstraint" WHERE "planId"=p.id ORDER BY decision->>'id',sequence DESC
        ) latest WHERE rule->>'start' <= $5 AND rule->>'end' >= $4 AND rule->>'status'<>'Normal'
      ) caution ON true
      LEFT JOIN LATERAL jsonb_array_elements(r.sections->'slots') s ON s.value->>'date' BETWEEN $4 AND $5
      LEFT JOIN LATERAL (SELECT value FROM jsonb_array_elements(m.sections->'slots')
        WHERE value->>'id'=s.value->>'id') original ON true
      WHERE p."clubId"=$1 AND p."groupId"=$2 AND p."deletedAt" IS NULL AND r."templateId"=$3
      GROUP BY p.id,p.revision,caution.issue`,[scope.clubId,groupId,row.templateId ?? planId,range.start,range.end])).rows;
    const completed = facts.filter(f => f.done);
    const minutes = (await tx.query<{ pool:number|null; dry:number|null }>(`
      SELECT sum(b.duration) FILTER (WHERE b.type='POOL')::int AS pool,
        sum(b.duration) FILTER (WHERE b.type='DRYLAND')::int AS dry
      FROM "SessionBlock" b WHERE b."sessionId"=ANY($1::text[]) AND ($2::text IS NULL OR EXISTS
        (SELECT 1 FROM "SessionBlockAssignment" a WHERE a."sessionBlockId"=b.id AND a."athleteId"=$2))`,
      [completed.map(f => f.id),athleteId])).rows[0];
    return { structure, from, calendar: {
      today, current: current?.number, roster, minutes, actual: total.meanDives,
      phase: data.structure.blocks.flatMap(b => b.phases).find(p => inside(inside(today,range) ? today : range.start,p))?.name,
      priorities, ranks:Object.fromEntries(ranks),
      revision, checkedAt, week, from, slots, choices, total, restrictions, tests: summary.columns[0]?.tests ?? [],
      meets: meets.filter(e => e.date >= range.start && e.date <= data.structure.end).slice(0, 5),
      structureInherited: plan.modes.structure === "INHERITED",
      inherited: plan.modes.slots === "INHERITED",
      target:target?.volume, notes:target?.notes, objective:target?.objective,
      volumesInherited: plan.modes.volumes === "INHERITED",
      limited: slots.filter(r => limits.has(slotKey(r.slot))).map(r => r.slot.id),
      common: data.commonGoals.filter(g => g.week === week.start),
      goals: plan.goals.filter(g => g.week === week.start),
      focus: data.strength.find(s => s.week === week.start)?.focus
    } };
  });
}

async function sessionChoices(tx: Tx, scope: Scope, athleteId: string | null, start: string, end: string) {
  const { rows } = await tx.query<{ id: string; title: string; local: string; event: boolean }>(`
    SELECT s.id,s.title,to_char(s.date AT TIME ZONE 'UTC' AT TIME ZONE $5,'YYYY-MM-DD"T"HH24:MI') AS local,false AS event
    FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
    WHERE w."clubId"=$1 AND w."groupId"=$2 AND s."coachId"=$3 AND s.status<>'CANCELLED'
      AND s.date >= $6 AND s.date < $7
      AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM "SessionBlock" b JOIN "SessionBlockAssignment" a
        ON a."sessionBlockId"=b.id WHERE b."sessionId"=s.id AND a."athleteId"=$4))
      AND (s."planningEventId" IS NULL OR EXISTS (SELECT 1 FROM "PlanningEvent" e
        WHERE e.id=s."planningEventId" AND e."clubId"=$1 AND (e."groupId"=$2 OR e."groupId" IS NULL)
        AND (e."athleteId" IS NULL OR e."athleteId"=$4) AND e."cancelledAt" IS NULL AND e.type='TRAINING_SCHEDULE'))
    UNION ALL
    SELECT e.id,e.title,to_char(e."startsAt" AT TIME ZONE 'UTC' AT TIME ZONE $5,'YYYY-MM-DD"T"HH24:MI'),true
    FROM "PlanningEvent" e WHERE e."clubId"=$1 AND e."groupId"=$2 AND e."athleteId" IS NULL
      AND e.type='TRAINING_SCHEDULE' AND e."cancelledAt" IS NULL AND e."startsAt">=$6 AND e."startsAt"<$7
      AND NOT EXISTS (SELECT 1 FROM "TrainingSession" s WHERE s."planningEventId"=e.id)
    ORDER BY local,id`, [scope.clubId, scope.groupId, scope.coachId, athleteId, APP_TIME_ZONE,
    parseMontrealDateTimeInput(start + "T00:00"), parseMontrealDateTimeInput(new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10) + "T00:00")]);
  return rows;
}

export async function changeAnnualWeek(input: unknown, confirmation?: string) {
  checkSize(input);
  if (confirmation !== undefined && !/^[a-f0-9]{64}$/.test(confirmation)) throw denied();
  const c = weekCommand.parse(input);
  const { expected, planId, requestId } = c;
  let resolvedChange = c.change;
  return run(c.groupId, true, async (tx, scope) => {
    const head = await load(tx, scope, planId);
    const digest = hash([scope, c, confirmation]);
    if (head.revision > expected) {
      const receipt = await tx.query(`SELECT 1 FROM "AnnualPlanRevision" WHERE "planId"=$1 AND revision=$2
        AND "requestId"=$3 AND "coachId"=$4 AND "requestHash"=$5`, [planId, expected + 1, requestId, scope.coachId, digest]);
      if (receipt.rows.length) return { saved: true, eventId: c.change.kind === "schedule" ? requestId : undefined };
    }
    if (head.revision !== expected) throw conflict();
    const { plan } = await snapshot(tx, scope, head);
    if (c.change.kind === "assign") {
      const change = c.change;
      const from = await load(tx,scope,change.sourcePlan);
      if (!head.athleteId || !head.templateId || head.planId === from.planId ||
          (from.templateId ?? from.planId) !== head.templateId || from.revision !== change.sourceRevision) throw denied();
      const source = (await snapshot(tx,scope,from)).plan;
      const slotId = change.id;
      const index = source.data.slots.findIndex(s => s.id === slotId);
      const sourceSlot = source.data.slots[index];
      if (!sourceSlot || source.matches[index].state === "NOT_APPLICABLE") throw denied();
      const existing = plan.data.slots.find(s => s.id === slotId);
      if (existing && (existing.sessionId || existing.planningEventId || hash(existing) !== hash(head.model?.slots.find(s => s.id === slotId) ?? null)))
        throw new Error("Conflit avec une séance ou une adaptation individuelle.");
      const copy = { ...sourceSlot, id:existing?.id ?? requestId };
      delete copy.sessionId;
      delete copy.planningEventId;
      resolvedChange = {kind:"save",slot:copy};
    }
    const change = resolvedChange;
    const week = plan.weeks.find(w => w.number === c.week);
    if (!week) throw denied();
    const personal = !!head.athleteId;
    const slotIndependent = change.kind === "goal" || change.kind === "removeGoal" || change.kind === "notes";
    const data = resolve(head.sections, head.model).data;
    const previousSlots = slotIndependent ? hash(data.slots) : null;
    if (personal && !slotIndependent && plan.modes.slots === "INHERITED") {
      data.slots = data.slots.filter(s => s.date >= head.effectiveFrom);
    }
    // An inherited session assigned only to peers cannot become a personal reference.
    const unassigned = new Set(plan.matches.filter(m => m.state === "NOT_APPLICABLE").map(m => m.slotId));
    const customizing = !slotIndependent && personal && plan.modes.slots === "INHERITED";
    if (customizing) {
      data.slots = data.slots.filter(s => !unassigned.has(s.id));
      if (change.kind === "save" && unassigned.has(change.slot.id)) throw denied();
    }
    const skipped = customizing ? unassigned.size : 0;
    if (change.kind === "batch" && change.ids.some(id => unassigned.has(id))) throw denied();
    const destination = change.kind === "copy" ? plan.weeks.find(w => w.number === change.destination) : undefined;
    const occupiedTimes = destination ? await sessionChoices(tx, scope, head.athleteId,
      daysOf(destination, head.effectiveFrom)[0], destination.end) : [];
    const source = change.kind === "copy" && change.source ? plan.weeks.find(w => w.number === change.source) : week;
    if (!source) throw denied();
    const copies = destination ? copyPreview(data.slots, source, destination, head.effectiveFrom,
      new Set(occupiedTimes.map(o => o.local)), change.kind === "copy" ? change : undefined, head.model?.slots) : [];
    if (change.kind === "copy") {
      if (!destination || destination.number === source.number || (change.source && change.destination !== week.number)) throw new Error("Destination invalide.");
      if (!copies.length) throw new Error("Aucun créneau à copier.");
      if (copies.every(item => item.reason)) {
        if (confirmation) throw conflict();
        return { preview: { confirmation: "", copies, skipped, inherited: false } };
      }
    }
    if (change.kind === "save" && (change.slot.sessionId || change.slot.planningEventId)) {
      const s = change.slot;
      const previous = data.slots.find(x => x.id === s.id);
      if (previous?.sessionId !== s.sessionId || previous?.planningEventId !== s.planningEventId) {
        const available = await sessionChoices(tx, scope, head.athleteId, s.date, s.date);
        if (!available.some(o => o.event ? o.id === s.planningEventId : o.id === s.sessionId)) throw denied();
      }
    }
    let goals = updateSchedule(data, head.goals, change, week, copies, head.effectiveFrom, requestId, personal);
    if (change.kind === "copy" && change.objectives && destination) {
      const list = personal ? goals : data.commonGoals;
      const next = list.filter(g => g.week === source.start && !list.some(o => o.week === destination.start && o.title === g.title))
        .map((g,i) => ({ id:requestId+".goal."+i, title:g.title, priority:g.priority, week:destination.start,
          category:g.category, baseline:null, target:g.target, unit:g.unit, due:destination.end, status:"PLANNED" as const }));
      if (personal) goals = [...list,...next];
      else data.commonGoals = [...list,...next];
    }
    const drafts = change.kind === "prepare" ? change.items :
      change.kind === "copy" && change.drafts ? copies.flatMap(({next,reason,replaceId},i) => reason ? [] :
        [{id:replaceId ?? requestId+"."+i,title:next.content,volume:next.volume}]) : [];
    const draftRules = drafts.length && head.athleteId ? adjustment(await history(tx,planId)) : new Map<string,number>();
    const distribution = change.kind === "batch" && change.distribute
      ? volumeSuggestions(plan, week, personal ? await history(tx,planId) : []) : new Map<string,number>();
    if (change.kind === "batch" && change.distribute) {
      if (!change.ids.some(id => distribution.has(id))) throw conflict();
      const selected = new Set(change.ids);
      data.slots = data.slots.map(s => {
        const volume = distribution.get(s.id);
        return volume != null && selected.has(s.id) && s.volume == null ? {...s,volume} : s;
      });
    }
    const token = hash([scope, c, copies, [...unassigned].sort(), [...draftRules].sort(), [...distribution]]);
    if (confirmation && token !== confirmation) throw conflict();
    if (drafts.length) {
      const selectedIds = new Set(drafts.map(d => d.id));
      const candidates = data.slots.filter(s => selectedIds.has(s.id) && !unassigned.has(s.id));
      const eligible = new Map(adjusted(candidates,draftRules).map(slot => [slot.id,slot]));
      const period = destination ?? week;
      const choices = await sessionChoices(tx,scope,head.athleteId,daysOf(period,head.effectiveFrom)[0],period.end);
      for (const item of drafts) {
        const s = eligible.get(item.id);
        if (!s || s.sessionId) throw new Error("Conflit avec une séance ou une restriction.");
        const original = candidates.find(v => v.id === s.id)!;
        const exceedsLimit = draftRules.has(slotKey(original)) && s.volume != null && item.volume != null && item.volume > s.volume;
        const unavailable = s.planningEventId && !choices.some(o => o.event && o.id === s.planningEventId);
        if (exceedsLimit || unavailable || choices.some(o => o.local === s.date+"T"+s.time && o.id !== s.planningEventId))
          throw new Error("Conflit avec une séance ou une restriction.");
      }
      if (confirmation) {
        const { prepareDrafts } = await import("./week-drafts");
        await prepareDrafts(tx,scope,head.athleteId,data.slots,drafts);
      }
    }
    const slot = change.kind === "schedule" ? data.slots.find(s => s.id === change.id) : undefined;
    // The unique event link is resolved by Séances after the coach submits the builder.
    if (slot) {
      if (slot.duration < 15 || slot.duration > 600) throw new Error("Créneau incompatible avec Séances. Durée requise de 15 à 600 minutes.");
      const starts = parseMontrealDateTimeInput(slot.date + "T" + slot.time);
      const occupied = await tx.query(`SELECT 1 FROM "PlanningEvent" WHERE "clubId"=$1 AND "groupId"=$2
        AND type='TRAINING_SCHEDULE' AND "startsAt"=$3 AND "cancelledAt" IS NULL
        UNION ALL SELECT 1 FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
        WHERE w."clubId"=$1 AND w."groupId"=$2 AND s.date=$3 AND s.status<>'CANCELLED'`,
        [scope.clubId, scope.groupId, starts]);
      if (occupied.rows.length) throw new Error("Conflit horaire. Choisissez la séance ou l’horaire existant.");
      if (!confirmation) delete slot.planningEventId;
      else await tx.query(`INSERT INTO "PlanningEvent" (id,"clubId","groupId",type,title,"startsAt",duration)
        VALUES ($1,$2,$3,'TRAINING_SCHEDULE',$4,$5,$6)`,
        [requestId, scope.clubId, scope.groupId, slot.content, starts, slot.duration]);
    }
    let rows: Revision[];
    if (head.athleteId) {
      const unchanged = slotIndependent && hash(data.slots) === previousSlots;
      const model = head.model?.slots.filter(s => s.date >= head.effectiveFrom);
      const restored = model && hash(model) === hash(data.slots);
      const changes = change.kind === "notes" ? { volumes: { mode:"CUSTOM" as const, value:data.volumes } } :
        unchanged ? {} : { slots: restored ? { mode:"INHERITED" as const } :
        { mode: "CUSTOM" as const, value: data.slots } };
      rows = [await individual(tx, scope, { action: "edit", expected, changes, goals, planId, requestId, groupId: c.groupId })];
    } else {
      rows = [await groupDraft(tx,scope,head,data)];
    }
    const detaches = change.kind === "save" && plan.data.slots.some(s => s.id === change.slot.id &&
      (s.sessionId || s.planningEventId) && (s.sessionId !== change.slot.sessionId || s.planningEventId !== change.slot.planningEventId));
    const destructive = detaches || change.kind === "remove" || change.kind === "removeGoal";
    if (!confirmation && (personal || destructive || change.kind === "batch" || drafts.length || change.kind === "copy" || change.kind === "schedule")) return { preview: {
      confirmation: token, copies, skipped, inherited: !slotIndependent && plan.modes.slots === "INHERITED"
    } };
    await persist(tx, scope, rows, requestId, digest);
    return { saved: true, eventId: slot?.planningEventId };
  });
}
