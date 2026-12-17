"use server";

import { z } from "zod";
import { requireAthlete } from "@/lib/current-user";
import { saveReplayPosition } from "@/lib/replay/access";

export async function recordReplayView(publicationId: string, position: number) {
  const { athlete } = await requireAthlete();
  await saveReplayPosition(athlete.id, publicationId, z.number().int().min(0).max(59).parse(position));
}
