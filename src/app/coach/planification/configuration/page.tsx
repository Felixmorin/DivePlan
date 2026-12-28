import { z } from "zod";
import type { Params } from "@/lib/annual-plan/navigation";
import { CoachShell } from "@/components/coach/coach-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { configurationRoster, listAnnualPlans } from "@/lib/annual-plan/service";
import { toMontrealDateInputValue } from "@/lib/timezone";
import { ConfigurationWizard } from "./wizard";

const replacementQuery = z.object({
  replace: z.uuid(), group: z.string(), athlete: z.string().min(1).optional(),
  start: z.iso.date().refine(d => d >= "0100-01-01"), end: z.iso.date(),
  weekStartsOn: z.enum(["0", "1"]).transform(v => v === "0" ? 0 as const : 1 as const)
}).refine(data => data.start <= data.end && Date.parse(data.end) - Date.parse(data.start) <= 6998 * 86400000);

export default async function ConfigurationPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [{ roster, coachId }, options, params] = await Promise.all([configurationRoster(), listAnnualPlans(), searchParams]);
  const season = typeof params.season === "string" ? params.season : undefined;
  const { data } = replacementQuery.safeParse(params);
  const replacement = data && roster.some(r => r.groupId === data.group && (!data.athlete || r.athleteId === data.athlete))
    ? { id: data.replace, groupId: data.group, athleteId: data.athlete, start: data.start, end: data.end,
      weekStartsOn: data.weekStartsOn }
    : undefined;
  return (
    <CoachShell active="Planification">
      {roster.length ? <ConfigurationWizard key={replacement?.id ?? season} replacement={replacement} roster={roster} options={options} coachId={coachId}
        season={season} today={toMontrealDateInputValue()} /> :
        <EmptyState title="Aucun groupe accessible" description="Un groupe d’entraînement est requis pour créer un plan." />}
    </CoachShell>
  );
}
