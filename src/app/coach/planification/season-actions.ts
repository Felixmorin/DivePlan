"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import type { SeasonUpdate } from "@/lib/annual-plan/contracts";
import { changeAnnualSeason } from "@/lib/annual-plan/service";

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
