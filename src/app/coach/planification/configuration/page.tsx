import { CoachShell } from "@/components/coach/coach-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { configurationRoster, listAnnualPlans } from "@/lib/annual-plan/service";
import { toMontrealDateInputValue } from "@/lib/timezone";
import { ConfigurationWizard } from "./wizard";

export default async function ConfigurationPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const [{ roster, coachId }, options, params] = await Promise.all([configurationRoster(), listAnnualPlans(), searchParams]);
  return (
    <CoachShell active="Planification">
      {roster.length ? <ConfigurationWizard roster={roster} options={options} coachId={coachId}
        season={params.season} today={toMontrealDateInputValue()} /> :
        <EmptyState title="Aucun groupe accessible" description="Un groupe d’entraînement est requis pour créer un plan." />}
    </CoachShell>
  );
}
