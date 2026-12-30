import { randomUUID } from "node:crypto";
import { createSessionFromPayload, type SessionTemplatePayload } from "../session-template";
import { parseMontrealDateTimeInput } from "../timezone";
import type { Scope, Tx } from "./sources";
import type { Change, Slot } from "./week";

type Item = Extract<Change,{kind:"prepare"}>["items"][number];

export async function prepareDrafts(tx: Tx, scope: Scope, athleteId: string | null, slots: Slot[], items: Item[]) {
  const athletes = await tx.query<{id:string}>(`SELECT id FROM "Athlete" WHERE "clubId"=$1 AND "groupId"=$2
    AND active AND ($3::text IS NULL OR id=$3) ORDER BY id`, [scope.clubId,scope.groupId,athleteId]);
  const athleteIds = athletes.rows.map(a => a.id);
  if (!athleteIds.length) throw new Error("Aucun athlète actif.");
  for (const item of items) {
    const slot = slots.find(s => s.id === item.id);
    if (!slot || slot.sessionId || slot.duration < 15 || slot.duration > 600) throw new Error("Créneau incompatible avec Séances.");
    const date = parseMontrealDateTimeInput(slot.date+"T"+slot.time);
    let event = slot.planningEventId;
    if (event) {
      const locked = await tx.query(`SELECT id FROM "PlanningEvent" WHERE id=$1 AND "clubId"=$2 AND "groupId"=$3
        AND "athleteId" IS NULL AND type='TRAINING_SCHEDULE' AND "cancelledAt" IS NULL AND "startsAt"=$4 FOR UPDATE`,
        [event,scope.clubId,scope.groupId,date]);
      if (!locked.rows.length) throw new Error("Conflit avec le calendrier.");
    }
    const conflict = await tx.query(`SELECT 1 FROM "TrainingSession" s JOIN "TrainingWeek" w ON w.id=s."weekId"
      WHERE w."clubId"=$1 AND w."groupId"=$2 AND s.status<>'CANCELLED' AND s.date=$3
      UNION ALL SELECT 1 FROM "PlanningEvent" WHERE "clubId"=$1 AND "groupId"=$2 AND "startsAt"=$3
      AND type='TRAINING_SCHEDULE' AND "cancelledAt" IS NULL AND id IS DISTINCT FROM $4`,
      [scope.clubId,scope.groupId,date,event ?? null]);
    if (conflict.rows.length) throw new Error("Conflit horaire. Liez la séance existante.");
    if (!event && !athleteId) {
      event = randomUUID();
      await tx.query(`INSERT INTO "PlanningEvent" (id,"clubId","groupId",type,title,"startsAt",duration)
        VALUES ($1,$2,$3,'TRAINING_SCHEDULE',$4,$5,$6)`,[event,scope.clubId,scope.groupId,item.title,date,slot.duration]);
      slot.planningEventId = event;
    }
    const notes = [slot.content,slot.sessionType,slot.intensity,slot.equipment?.join(", "),
      ...(slot.objectives?.map(o => o.title) ?? [])].filter(Boolean).join(" · ");
    const dry = slot.dryland ?? 0;
    const blocks: SessionTemplatePayload["blocks"] = [];
    for (const type of ["DRYLAND","POOL"] as const) {
      const duration = type === "POOL" ? slot.duration - dry : dry;
      if (!duration) continue;
      blocks.push({ type, duration, athleteIds, title:type === "POOL" ? "Piscine" : "À sec", description:notes,
        position:blocks.length, estimatedVolume:type === "POOL" ? item.volume ?? 0 : 0,
        competitionEvaluation:false, drylandExercises:[], poolTraining:type === "POOL" ? {sections:[]} : null });
    }
    const session = await createSessionFromPayload(tx,{...scope,date,title:item.title,duration:slot.duration,notes,status:"DRAFT",newWeekStatus:"DRAFT",
      payload:{ version:1, title:item.title, duration:slot.duration, notes, competitionEvaluationAtStart:false, blocks }});
    if (event) await tx.query('UPDATE "TrainingSession" SET "planningEventId"=$1 WHERE id=$2',[event,session.id]);
    else slot.sessionId = session.id;
  }
}
