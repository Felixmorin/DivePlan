"use server";

import { createPlanningEvent, updatePlanningEvent } from "@/app/coach/planning/actions";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import { decideConstraint, decideAdaptations, readLogistics, logisticsTarget } from "@/lib/annual-plan/service";
import type { Decision } from "@/lib/annual-plan/constraints";

export async function reviewConstraint(input: Decision, confirmation?: string) {
  try {
    if (confirmation !== undefined && !/^[a-f0-9]{64}$/.test(confirmation)) throw new Error();
    const value = await decideConstraint(input, confirmation);
    if (confirmation !== undefined) revalidatePath(route);
    return { value };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error && /^(Conflit|Période hors saison)/.test(error.message)
      ? error.message : "Vérifiez les dates, les champs et vos droits sur ce plan." };
  }
}

export async function loadLogistics(plan: {groupId:string; planId:string}) {
  return readLogistics(plan);
}

export async function reviewAdaptations(commands: Decision[], tokens?: string[]) {
  try {
    const results = await decideAdaptations(commands,tokens);
    if (tokens) revalidatePath(route);
    return { results };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error && /^(Conflit|Période hors saison|Aucune séance)/.test(error.message)
      ? error.message : "Vérifiez les champs, les plans sélectionnés et vos droits." };
  }
}

export async function saveLogisticsEvent(plan:{groupId:string;planId:string},revision:number,form:FormData) {
  const id=String(form.get("eventId") ?? "");
  const target=await logisticsTarget(plan,revision,id);
  form.set("notes",target.notes);
  form.set("target",target.target);
  if (id) await updatePlanningEvent(form);
  else await createPlanningEvent(form);
}
