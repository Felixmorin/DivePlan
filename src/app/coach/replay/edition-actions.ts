"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCoach } from "@/lib/current-user";
import { withTransaction } from "@/lib/db";
import { parseMontrealDateTimeInput, toMontrealDateTimeInputValue } from "@/lib/timezone";
import {
  defaultReplaySettings, periodSchema, replay2026Schema, replayEdition, replaySettingsSchema,
} from "@/lib/replay/edition-2026";
import { getReplay2026Preview } from "@/lib/replay/access";
import { calculateReplay2026 } from "@/lib/replay/statistics-2026";

const revisionSchema = z.number().int().nonnegative();
const replayMutation = z.discriminatedUnion("type", [
  z.object({ type: z.literal("refresh") }),
  z.object({ type: z.literal("settings"), settings: replaySettingsSchema }),
  z.object({ type: z.literal("schedule"), localTime: z.string() }),
  z.object({ type: z.literal("reschedule"), localTime: z.string() }),
  z.object({ type: z.literal("cancel") }),
]);

function invalidateReplay() {
  for (const path of ["/coach/replay", "/athlete/replay", "/athlete"]) revalidatePath(path);
}

export async function generateReplay2026(athleteId: string, input: unknown) {
  const { clubId, coach } = await requireCoach();
  const { start, end } = periodSchema.parse(input);
  const id = await withTransaction(async tx => {
    const subject = (await tx.query<{
      id: string; firstName: string; lastName: string; clubName: string; groupId: string; clubId: string;
    }>(`
      SELECT a.id,a."groupId",a."clubId",u."firstName",u."lastName",club.name AS "clubName"
      FROM "Athlete" a JOIN "User" u ON u.id=a."userId"
      JOIN "Club" club ON club.id=a."clubId" JOIN "TrainingGroup" g ON g.id=a."groupId"
      WHERE a.id=$1 AND a."clubId"=$2 AND g."coachId"=$3 AND a.active
      FOR SHARE OF a,g
    `, [athleteId, clubId, coach.id])).rows[0];
    if (!subject) throw new Error("Athlète non autorisé.");

    await tx.query(`
      INSERT INTO "ReplayCampaign"(id,"clubId","coachId",name,season,start,"end",edition)
      VALUES ($1,$2,$3,'Replay 2026','2026',$4,$5,$6)
      ON CONFLICT ("clubId","coachId",edition,start,"end") DO NOTHING
    `, [randomUUID(), clubId, coach.id, start, end, replayEdition]);
    const campaign = (await tx.query<{ id: string }>(`
      SELECT id FROM "ReplayCampaign"
      WHERE "clubId"=$1 AND "coachId"=$2 AND start=$3 AND "end"=$4 AND edition=$5
    `, [clubId, coach.id, start, end, replayEdition])).rows[0];
    const existing = (await tx.query<{ id: string }>(`
      SELECT id FROM "AthleteReplay" WHERE "campaignId"=$1 AND "athleteId"=$2
    `, [campaign.id, subject.id])).rows[0];
    if (existing) return existing.id;
    const draft = await calculateReplay2026(tx, subject, start, end, defaultReplaySettings);
    const inserted = (await tx.query<{ id: string }>(`
      INSERT INTO "AthleteReplay"(id,"campaignId","athleteId",stories) VALUES ($1,$2,$3,$4)
      ON CONFLICT ("campaignId","athleteId") DO NOTHING RETURNING id
    `, [randomUUID(), campaign.id, subject.id, JSON.stringify(draft)])).rows[0];
    if (inserted) return inserted.id;
    return (await tx.query<{ id: string }>(`
      SELECT id FROM "AthleteReplay" WHERE "campaignId"=$1 AND "athleteId"=$2
    `, [campaign.id, subject.id])).rows[0].id;
  });
  invalidateReplay();
  return id;
}

type AuthorizedReplay = {
  stories: unknown;
  revision: number;
  start: string;
  end: string;
  athleteId: string;
  firstName: string;
  lastName: string;
  clubName: string;
  clubId: string;
  groupId: string;
  minor: boolean;
};

export async function updateReplay2026(id: string, revision: number, input: unknown) {
  const { clubId, coach } = await requireCoach();
  revisionSchema.parse(revision);
  const action = replayMutation.parse(input);
  await withTransaction(async tx => {
    const row = (await tx.query<AuthorizedReplay>(`
      SELECT r.stories,r.revision,c.start::text,c."end"::text,r."athleteId",
             a."clubId",a."groupId",u."firstName",u."lastName",club.name AS "clubName",
             a."birthDate" > (clock_timestamp() AT TIME ZONE 'America/Toronto')::date - interval '18 years' AS minor
      FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId"
      JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId"
      JOIN "User" u ON u.id=a."userId" JOIN "Club" club ON club.id=a."clubId"
      WHERE r.id=$1 AND c."clubId"=$2 AND a."clubId"=$2 AND c."coachId"=$3 AND g."coachId"=$3
        AND c.edition=$4
      FOR UPDATE OF r FOR SHARE OF a,g
    `, [id, clubId, coach.id, replayEdition])).rows[0];
    if (!row) throw new Error("Replay non autorisé.");
    if (row.revision !== revision) throw new Error("Le Replay a été modifié ailleurs. Recharge la page.");

    const publication = (await tx.query<{ id: string }>(`
      SELECT id FROM "ReplayPublication" WHERE "replayId"=$1 AND "withdrawnAt" IS NULL
    `, [id])).rows[0];

    if (action.type === "cancel" || action.type === "reschedule") {
      if (!publication) throw new Error("Ce Replay n’est plus programmé.");
      const requested = action.type === "reschedule" ? publicationInstant(action.localTime) : null;
      const changed = await tx.query(`
        UPDATE "ReplayPublication"
        SET "withdrawnAt"=CASE WHEN $2::timestamptz IS NULL THEN clock_timestamp() ELSE NULL END,
            "availableAt"=coalesce($2::timestamptz,"availableAt")
        WHERE id=$1 AND "availableAt">clock_timestamp()
          AND ($2::timestamptz IS NULL OR $2::timestamptz>clock_timestamp())
      `, [publication.id, requested]);
      if (!changed.rowCount) throw new Error("La date est passée ou le Replay est déjà publié.");
    } else {
      if (publication) throw new Error("Annule la programmation avant de modifier le brouillon.");
      let draft = replay2026Schema.parse(row.stories);
      if (action.type === "schedule") {
        if (draft.attendanceBasis !== "group-and-individual") {
          throw new Error("Actualise les données du brouillon et prévisualise-le avant de programmer la publication.");
        }
        const savedExport = draft.settings.exportEnabled;
        if (savedExport && row.minor && !draft.settings.guardianConsent) {
          throw new Error("Vérifie le consentement pour l’export, puis prévisualise de nouveau le brouillon.");
        }
        const scheduled = await tx.query(`
          INSERT INTO "ReplayPublication"(id,"replayId",snapshot,"availableAt")
          SELECT $1,$2,$3,$4::timestamptz WHERE $4::timestamptz>clock_timestamp()
        `, [randomUUID(), id, JSON.stringify(draft), publicationInstant(action.localTime)]);
        if (!scheduled.rowCount) throw new Error("Choisis une date de publication future.");
      } else {
        if (action.type === "refresh") {
          draft = await calculateReplay2026(tx, { ...row, id: row.athleteId }, row.start, row.end, draft.settings);
        } else {
          const settings = action.settings;
          if (settings.results.some(result => result.date < row.start || result.date > row.end)) {
            throw new Error("Les résultats doivent dater de la période du Replay.");
          }
          if (row.minor && settings.exportEnabled && !settings.guardianConsent) {
            throw new Error("L’export pour cet athlète nécessite l’accord du représentant légal.");
          }
          draft.settings = settings;
        }
        await tx.query('UPDATE "AthleteReplay" SET stories=$2 WHERE id=$1', [id, JSON.stringify(draft)]);
      }
    }

    await tx.query('UPDATE "AthleteReplay" SET revision=revision+1,"updatedAt"=now() WHERE id=$1', [id]);
  });
  invalidateReplay();
}

function publicationInstant(value: string) {
  const instant = parseMontrealDateTimeInput(value);
  if (toMontrealDateTimeInputValue(instant) !== value) {
    throw new Error("Cette date ou heure n’existe pas dans le fuseau de DivePlan.");
  }
  const oneHour = 3_600_000;
  if ([-oneHour, oneHour].some(delta => toMontrealDateTimeInputValue(new Date(+instant + delta)) === value)) {
    throw new Error("Cette heure se répète au changement d’heure. Choisis une heure sans ambiguïté.");
  }
  return instant.toISOString();
}

export async function previewReplay2026(id: string) {
  const { clubId, coach } = await requireCoach();
  const preview = await getReplay2026Preview(id, clubId, coach.id);
  if (!preview) throw new Error("Replay non autorisé.");
  return { id, ...preview };
}
