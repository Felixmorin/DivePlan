"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import type { SeasonUpdate } from "@/lib/annual-plan/contracts";
import { readAnnualBlock, recordObservation, undoGroupDraft, publishGroupSeason, type Decisions, preparationContext, changeAnnualSeason, manageAnnualSeason, readPublishedSeason } from "@/lib/annual-plan/service";

export async function competitionChoices(groupId: string, start: string, end: string) {
  return (await preparationContext(groupId,start,end)).meets;
}

type Identity = Pick<SeasonUpdate,"groupId"|"planId">;

export async function updatePublication(plan: Identity, revision: number, action: "lock" | "unlock" | "publish" | "archive" | "restore") {
  try {
    const state = await manageAnnualSeason(plan,revision,action);
    revalidatePath(route);
    return { state };
  } catch (error) {
    unstable_rethrow(error);
    return { error:"Opération impossible. Vérifiez la version, les données et vos droits." };
  }
}

export async function consultPublication(plan: Identity, revision: number) {
  return readPublishedSeason(plan,revision);
}

export async function undoDraft(plan: Identity, revision: number, requestId: string) {
  try {
    await undoGroupDraft(plan,revision,requestId);
    revalidatePath(route);
    return true;
  } catch (error) {
    unstable_rethrow(error);
    return false;
  }
}

export async function reviewPublication(plan: Identity, revision: number, decisions: Decisions, token?: string) {
  try {
    const preview = await publishGroupSeason(plan,revision,decisions,token);
    if (token !== undefined) revalidatePath(route);
    return { preview };
  } catch (error) {
    unstable_rethrow(error);
    return { error:"Publication impossible. Actualisez l’aperçu et vérifiez les versions et vos droits." };
  }
}

export async function exportBlockWeeks(plan: import("@/lib/annual-plan/navigation").PlanOption, block:string, revision:number) {
  const { metrics } = await readAnnualBlock(plan,{block},true);
  if (!metrics || metrics.id !== block || metrics.revision !== revision) throw new Error("Bloc à actualiser.");
  return metrics.columns;
}

export async function saveSeason(change: SeasonUpdate) {
  try {
    const result = await changeAnnualSeason(change);
    if (result.saved) revalidatePath(route);
    return result;
  } catch (error) {
    unstable_rethrow(error);
    const message = error instanceof Error ? error.message : "";
    return { error: /^(Conflit |Période |Objectif |Référence |Semaine |Doublon |Date |Preuve |Évaluation |Plan |Bornes |Rattachement )/.test(message)
      ? message : "Enregistrement impossible. Vérifiez les dates, les objectifs, les références et vos droits." };
  }
}

export async function evaluateDevelopment(plan: Identity, item: unknown) {
  try {
    await recordObservation(plan,item);
    return { ok:true };
  } catch (error) {
    unstable_rethrow(error);
    return { ok:false };
  }
}
