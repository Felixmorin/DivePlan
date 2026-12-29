"use server";

import { preparationAssessments, preparationContext, preparationSchedule, configurationSource, configureAnnualPlan, deleteAnnualPlan } from "@/lib/annual-plan/service";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import type { Configuration } from "@/lib/annual-plan/contracts";

async function result<T>(work: () => Promise<T>) {
  try {
    return { value: await work() };
  } catch (error) {
    unstable_rethrow(error);
    const message = error instanceof Error ? error.message : "";
    // Never forward SQL, validation payloads or session metadata to the browser.
    return { error: /^(Conflit|Plan |Une |Un |Choisissez |Saison |Rattachement |Période |Objectif |Référence |Personnalisez |Sélection |Bornes |Semaine |Créneau |Période |Vérifiez les noms et périodes |Objectifs |Doublon )/.test(message)
      ? message : "Vérifiez les champs, vos droits et la version de la saison." };
  }
}

export async function selectSource(groupId: string, planId: string) {
  return result(() => configurationSource({ groupId, planId }));
}

export async function review(input: Configuration) {
  return result(() => configureAnnualPlan(input));
}

export async function createPlan(input: Configuration, confirmation: string) {
  return result(async () => {
    if (typeof confirmation !== "string" || !/^[a-f0-9]{64}$/.test(confirmation)) throw new Error("Confirmation requise.");
    const { planId, athleteId } = await configureAnnualPlan(input, confirmation);
    revalidatePath(route);
    const params = new URLSearchParams(athleteId ? { athlete: athleteId } : { group: input.groupId });
    params.set("season", planId);
    params.set("tab", "season");
    params.set("week", "1");
    return route + "?" + params;
  });
}

type Target = { groupId: string; planId: string };

export async function previewDeletion(target: Target) {
  return result(() => deleteAnnualPlan(target));
}

export async function confirmDeletion(target: Target, confirmation: string) {
  return result(async () => {
    if (typeof confirmation !== "string" || !/^[a-f0-9]{64}$/.test(confirmation)) throw new Error("Conflit de confirmation.");
    const deleted = await deleteAnnualPlan(target, confirmation);
    revalidatePath(route);
    if (deleted.preservedPlanId) return route + "?season=" + deleted.preservedPlanId;
    const params = new URLSearchParams({ group: target.groupId, replace: target.planId,
      start: deleted.start, end: deleted.end, weekStartsOn: String(deleted.weekStartsOn) });
    if (deleted.athleteId) params.set("athlete", deleted.athleteId);
    return route + "/configuration?" + params;
  });
}

export async function loadAssessments(groupId: string, reference?: string) {
  return result(() => preparationAssessments(groupId, reference));
}

export async function loadSchedule(groupId: string, start: string, end: string, reference?: string) {
  return result(() => preparationSchedule(groupId, start, end, reference));
}

export async function loadPreparation(groupId: string, start: string, end: string, reference?: string) {
  return result(() => preparationContext(groupId, start, end, reference));
}
