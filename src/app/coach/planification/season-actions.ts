"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import type { SeasonUpdate } from "@/lib/annual-plan/contracts";
import { preparationContext, changeAnnualSeason, manageAnnualSeason, readPublishedSeason } from "@/lib/annual-plan/service";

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

export async function saveSeason(change: SeasonUpdate, token?: string) {
  try {
    if (token !== undefined && (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))) {
      return { error: "Confirmation invalide. Reprenez la prévisualisation." };
    }
    const result = await changeAnnualSeason(change, token);
    if (result.saved) revalidatePath(route);
    return result;
  } catch (error) {
    unstable_rethrow(error);
    const message = error instanceof Error ? error.message : "";
    return { error: /^(Conflit |Période |Objectif |Référence |Semaine |Doublon |Date |Preuve |Évaluation |Plan |Bornes |Rattachement )/.test(message)
      ? message : "Enregistrement impossible. Vérifiez les dates, les objectifs, les références et vos droits." };
  }
}
