"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import { changeAnnualWeek } from "@/lib/annual-plan/service";
import type { WeekCommand } from "@/lib/annual-plan/week";

export async function editWeek(command: WeekCommand, confirmation?: string) {
  try {
    if (confirmation !== undefined && !/^[a-f0-9]{64}$/.test(confirmation)) throw new Error();
    const result = await changeAnnualWeek(command, confirmation);
    if (result.saved) {
      revalidatePath(route);
      if (result.eventId) revalidatePath("/coach/planning");
    }
    return { result };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error && /^(Conflit|Doublon|Aucun créneau|Destination|Créneau|Échéance)/.test(error.message)
      ? error.message : "Vérifiez les champs, l’heure locale et les liaisons de cette semaine." };
  }
}
