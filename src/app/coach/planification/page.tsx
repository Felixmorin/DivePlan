import { redirect } from "next/navigation";
import { CoachShell } from "@/components/coach/coach-shell";
import { AnnualPlan } from "@/components/coach/annual-plan";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { listAnnualPlans, readAnnualSeason, readAnnualStructure } from "@/lib/annual-plan/service";
import { navigation, planHref, route, selectPlan, type Params } from "@/lib/annual-plan/navigation";
import { toMontrealDateInputValue } from "@/lib/timezone";

export default async function PlanificationPage({ searchParams }: { searchParams: Promise<Params> }) {
  const options = await listAnnualPlans();
  const params = await searchParams;
  const plan = selectPlan(options, params, toMontrealDateInputValue());
  if (!plan) {
    return (
      <CoachShell active="Planification">
        {options.length ? (
          <EmptyState title="Plan introuvable ou inaccessible" description="Vérifiez le contexte et la saison du lien."
            action={<Button asChild><Link href={route}>Revenir aux plans disponibles</Link></Button>} />
        ) : (
          <EmptyState title="Aucun plan annuel disponible" description="Aucune saison accessible pour vos groupes et athlètes."
            action={<Button asChild><Link href={route + "/configuration"}>Créer un plan</Link></Button>} />
        )}
      </CoachShell>
    );
  }

  const view = params.tab === "season" ? await readAnnualSeason(plan) : { ...await readAnnualStructure(plan), season: undefined };
  const { structure, from } = view;
  const { tab, week, block } = navigation(structure, from, params);
  const href = planHref(plan, tab, week.number, block?.id);
  const canonical = new URLSearchParams(href.split("?")[1]);
  if (Object.keys(params).length !== canonical.size ||
      Array.from(canonical).some(([key, value]) => params[key] !== value)) {
    redirect(href);
  }
  return (
    <CoachShell active="Planification">
      <AnnualPlan options={options} plan={plan} structure={structure} from={from} season={view.season} />
    </CoachShell>
  );
}
