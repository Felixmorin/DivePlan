"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import { saveAnnualCompetition } from "@/lib/annual-plan/service";
import type { CompetitionCommand } from "@/lib/annual-plan/competition";

export async function confirmCompetition(input: CompetitionCommand) {
  try {
    const receipt = await saveAnnualCompetition(input);
    revalidatePath(route);
    return { receipt };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error && /^(Conflit|Vérifiez les dates|Score Replay)/.test(error.message)
      ? error.message : "Vérifiez la feuille, les champs obligatoires et vos droits sur ce plan." };
  }
}
