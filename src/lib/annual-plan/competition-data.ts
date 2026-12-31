import { createHash } from "node:crypto";
import { APP_TIME_ZONE } from "../timezone";
import { replay2026Schema, replayEdition } from "../replay/edition-2026";
import type { CompetitionType } from "../competition-types";
import type { Scope, Tx } from "./sources";
import type { CompetitionCommand, Round, Dive } from "./competition";

type Meet = {
  id: string; title: string; location: string | null; date: string; end: string;
  groupId: string | null; startTime: string; endTime: string | null;
  duration: number | null; type: "COMPETITION" | "CAMP"; competitionType: CompetitionType | null; cancelled: boolean; upcoming: boolean; shared: boolean; visibleAtReference: boolean;
};
type Entry = Pick<CompetitionCommand, "discipline" | "apparatus" | "height"> & { id: string };
type Listing = { id: string; name: string; height: string; dives: Dive[] };
type Replay = { key: string; date: string; height: number; points: number; reference: string };
const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

export async function meetCalendar(tx: Tx, scope: Scope, athleteId: string | null, start: string, end: string, reference?: string) {
  const { rows } = await tx.query<Meet>(`
    SELECT e.id,e.title,e.location,e.type,e."competitionType",e.duration,e."groupId",
      to_char(e."startsAt" AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD"T"HH24:MI') AS "startTime",
      to_char(e."endsAt" AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD"T"HH24:MI') AS "endTime",e."athleteId" IS NULL AS shared,
      ($7::date IS NULL OR e."createdAt" < (($7::date+1)::timestamp AT TIME ZONE $4 AT TIME ZONE 'UTC')) AS "visibleAtReference",
      e."cancelledAt" IS NOT NULL AS cancelled,
      e."startsAt" > (clock_timestamp() AT TIME ZONE 'UTC') AS upcoming,
      to_char(e."startsAt" AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS date,
      to_char(coalesce(e."endsAt", e."startsAt" + coalesce(e.duration,0)*interval '1 minute')
        AT TIME ZONE 'UTC' AT TIME ZONE $4,'YYYY-MM-DD') AS "end"
    FROM "PlanningEvent" e
    WHERE e."clubId"=$1 AND (e."groupId"=$2 OR e."groupId" IS NULL)
      AND (e."athleteId" IS NULL OR e."athleteId"=$3)
      AND e.type IN ('COMPETITION','CAMP')
      AND coalesce(e."endsAt",e."startsAt" + coalesce(e.duration,0)*interval '1 minute')
        >= ($5::date::timestamp AT TIME ZONE $4 AT TIME ZONE 'UTC')
      AND e."startsAt" < (($6::date + 1)::timestamp AT TIME ZONE $4 AT TIME ZONE 'UTC')
    ORDER BY e."startsAt",e.id FOR SHARE OF e`,
    [scope.clubId, scope.groupId, athleteId, APP_TIME_ZONE, start, end, reference ?? null]);
  return rows;
}

// Keep Replay's publication precedence and scope. Expose only eligible scores,
// never the story, consent flags or the other athletes in a campaign.
async function replayScores(tx: Tx, scope: Scope, athleteId: string, meet: Meet) {
  const { rows } = await tx.query<{ id: string; snapshot: unknown; revision: number; publication: string | null }>(`
    SELECT r.id,coalesce(p.snapshot,r.stories) AS snapshot,r.revision,p.id AS publication
    FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId"
    LEFT JOIN "ReplayPublication" p ON p."replayId"=r.id AND p."withdrawnAt" IS NULL
    WHERE r."athleteId"=$1 AND c."clubId"=$2 AND c."coachId"=$3 AND c.edition=$4
      AND c.start <= $6::date AND c."end" >= $5::date
    ORDER BY r.id FOR SHARE OF r`, [athleteId, scope.clubId, scope.coachId, replayEdition, meet.date, meet.end]);
  const choices: Replay[] = [];
  for (const row of rows) {
    const parsed = replay2026Schema.safeParse(row.snapshot);
    if (!parsed.success) continue;
    parsed.data.settings.results.forEach(({ date, height, points }, i) => {
      if (date < meet.date || date > meet.end || points == null) return;
      const reference = `Replay ${row.id} · ${row.publication ?? "v" + row.revision} · ligne ${i+1} · ${date}`;
      choices.push({ key: digest([reference,height,points]), reference, date, height, points });
    });
  }
  return choices;
}

export async function competitionDetail(tx: Tx, scope: Scope, athleteId: string, meet: Meet) {
  const entries = (await tx.query<Entry>(`
    SELECT id,discipline,apparatus,height::float8 FROM "AnnualEntry" e
    WHERE "eventId"=$1 AND "athleteId"=$2 AND e."groupId"=$4 AND EXISTS (
      SELECT 1 FROM "AnnualRound" r JOIN "AnnualPlan" a ON a.id=r."planId"
      WHERE r."entryId"=e.id AND a."clubId"=$3 AND a."groupId"=$4 AND a."athleteId"=$2
    ) ORDER BY discipline,apparatus,height`, [meet.id, athleteId,scope.clubId,scope.groupId])).rows;
  const rounds = (await tx.query<Round>(`
    SELECT r."entryId",r.stage,r.kind,r.version,r.source,r.reference,r."coachId",
      to_char(r."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
      r.status,r.total::float8,r.potential::float8,r.factor::float8,r.mental,r.tactics,r."goalVersion",r."resultVersion",
      coalesce(json_agg(json_build_object('position',p.position,'code',p.code,'dd',p.dd,
        'mark',p.mark,'points',p.points,'retained',p.retained,'focus',p.focus,'achieved',p.achieved)
        ORDER BY p.position) FILTER (WHERE p.position IS NOT NULL),'[]') AS dives
    FROM "AnnualRound" r LEFT JOIN "AnnualPassage" p USING ("entryId",stage,kind,version)
    WHERE r."entryId"=ANY($1::uuid[]) AND EXISTS (
      SELECT 1 FROM "AnnualPlan" a WHERE a.id=r."planId" AND a."clubId"=$2 AND a."groupId"=$3 AND a."athleteId"=$4
    )
    GROUP BY r."entryId",r.stage,r.kind,r.version ORDER BY r.version DESC`, [entries.map(e => e.id),scope.clubId,scope.groupId,athleteId])).rows;
  const lists = (await tx.query<Listing>(`
    SELECT l.id,l.name,
      CASE d.height::text WHEN 'ONE_METER' THEN 'Tremplin 1 m' WHEN 'THREE_METER' THEN 'Tremplin 3 m'
        WHEN 'PLATFORM' THEN concat('Plateforme ',d."platformHeight",' m') ELSE 'Personnalisé' END AS height,
      json_agg(json_build_object(
      'position',d.position,'code',d."diveCode",'dd',d.difficulty,'mark',null,'points',null,'retained',null)
      ORDER BY d.position,d."createdAt",d.id) AS dives
    FROM "CompetitionDiveList" l JOIN "CompetitionDive" d ON d."listId"=l.id AND d."athleteId"=l."athleteId"
    WHERE l."athleteId"=$1 GROUP BY l.id,d.height,d."platformHeight" ORDER BY l.position,l.id,d.height,d."platformHeight"`, [athleteId])).rows;
  for (const list of lists) list.dives.forEach((d,i) => { d.position = i+1; });
  return { entries, rounds, lists, scores: await replayScores(tx, scope, athleteId, meet) };
}

export async function appendRound(tx: Tx, scope: Scope, meet: Meet, c: CompetitionCommand) {
  const { athleteId, discipline, apparatus, height, stage, change, planId, revision } = c;
  const key = [meet.id, athleteId, discipline, apparatus, height, scope.groupId];
  await tx.query(`INSERT INTO "AnnualEntry" ("eventId","athleteId",discipline,apparatus,height,"groupId","calendarId")
    VALUES ($1,$2,$3,$4,$5,$6,$1) ON CONFLICT DO NOTHING`, key);
  const entry = (await tx.query<{ id: string }>(`SELECT id FROM "AnnualEntry"
    WHERE "eventId"=$1 AND "athleteId"=$2 AND discipline=$3 AND apparatus=$4 AND height=$5 AND "groupId"=$6 FOR UPDATE`, key)).rows[0];
  const { rows } = await tx.query<Pick<Round,"kind"|"version"> & {digest: string}>(`
    SELECT r.kind,r.version,r.digest FROM "AnnualRound" r
    JOIN "AnnualPlan" a ON a.id=r."planId"
    WHERE r."entryId"=$1 AND r.stage=$2 AND a."clubId"=$3 AND a."groupId"=$4 AND a."athleteId"=$5
    ORDER BY r.version DESC`,
    [entry.id, stage,scope.clubId,scope.groupId,athleteId]);
  const latest = (kind: Round["kind"]) => rows.find(r => r.kind === kind)?.version ?? 0;
  const fingerprint = digest(change.kind === "result" && change.replay ? { replay: change.replay } : change);
  // A late retry after a correction returns the original receipt. It cannot
  // move the head back to the older sheet.
  const previous = rows.find(r => r.kind === change.kind && r.digest === fingerprint);
  if (previous) return { version: previous.version, duplicate: true };
  if (latest(change.kind) !== c.expected) throw new Error("Conflit de version.");
  const goal = change.kind === "goal" ? change : null;
  const result = change.kind === "result" ? change : null;
  const review = change.kind === "review" ? change : null;
  if (meet.cancelled || (goal && (!meet.upcoming || latest("result") > 0)) || (!goal && meet.upcoming))
    throw new Error("Vérifiez les dates ou l’annulation de la compétition.");
  if (review && (review.goalVersion !== latest("goal") || review.resultVersion !== latest("result")))
    throw new Error("Conflit de version du bilan.");
  let source = goal ? "Objectif coach" : review ? "Bilan coach" : "Feuille de résultats";
  let reference = change.kind === "review" ? "Validation technique" : change.reference;
  let total = goal?.total ?? result?.total ?? null;
  if (result?.replay) {
    const scores = await replayScores(tx, scope, athleteId, meet);
    const match = scores.find(s => s.key === result.replay && s.height === height);
    if (!match) throw new Error("Score Replay indisponible.");
    const linked = await tx.query(`SELECT 1 FROM "AnnualRound" r JOIN "AnnualEntry" e ON e.id=r."entryId"
      WHERE e."athleteId"=$1 AND r.source='Replay' AND r.digest=$2 LIMIT 1`, [athleteId,fingerprint]);
    if (linked.rows.length) throw new Error("Score Replay déjà rapproché.");
    source = "Replay";
    reference = match.reference;
    total = match.points;
  }
  let dives: Dive[] = [];
  if (change.kind === "review") {
    const actual = (await tx.query<{ position: number; code: string }>(`
      SELECT position,code FROM "AnnualPassage" WHERE "entryId"=$1 AND stage=$2 AND kind='result' AND version=$3`,
      [entry.id,stage,change.resultVersion])).rows;
    const codes = new Map(actual.map(d => [d.position,d.code]));
    if (new Set(change.dives.map(d => d.position)).size !== change.dives.length ||
        change.dives.some(d => !codes.has(d.position))) throw new Error("Passage invalide.");
    dives = change.dives.map(d => ({ ...d, code: codes.get(d.position)!, dd: null, mark: null, points: null, retained: null }));
  } else dives = change.dives;
  const version = c.expected + 1;
  await tx.query(`INSERT INTO "AnnualRound" ("entryId",stage,kind,version,"planId",revision,"coachId",
    digest,source,reference,status,total,potential,factor,mental,tactics,"goalVersion","resultVersion")
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [entry.id,stage,change.kind,version,planId,revision,scope.coachId,fingerprint,source,reference,
      result?.status ?? null,total,goal?.potential ?? null,goal?.factor ?? null,review?.mental ?? null,
      review?.tactics ?? null,review?.goalVersion ?? null,review?.resultVersion ?? null]);
  if (dives.length) await tx.query(`INSERT INTO "AnnualPassage"
    SELECT $1,$2,$3,$4,d.position,d.code,d.dd,d.mark,d.points,d.retained,d.focus,d.achieved
    FROM jsonb_to_recordset($5::jsonb) AS d(position int,code text,dd numeric,mark numeric,points numeric,retained numeric,focus text,achieved boolean)`,
    [entry.id,stage,change.kind,version,JSON.stringify(dives)]);
  return { version, duplicate: false };
}
