"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { route } from "@/lib/annual-plan/navigation";
import { decideConstraint } from "@/lib/annual-plan/service";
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
