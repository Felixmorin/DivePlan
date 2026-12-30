import { redirect } from "next/navigation";
import { CoachShell } from "@/components/coach/coach-shell";
import { AnnualPlan } from "@/components/coach/annual-plan";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { AnnualConstraints } from "@/components/coach/annual-constraints";
import { readAnnualCompetitions, readAnnualWeek, readAnnualConstraints, listAnnualPlans, readAnnualSeason, readAnnualStructure } from "@/lib/annual-plan/service";
import { navigation, seasonSections, planHref, route, selectPlan, type Params } from "@/lib/annual-plan/navigation";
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

  if (params.constraints === "1" && plan.athleteId) {
    const owner = { planId: plan.planId, groupId: plan.groupId, athleteId: plan.athleteId };
    const data = await readAnnualConstraints(owner);
    const block = data.blocks.find(b => b.id === params.block);
    return <CoachShell active="Planification">
      <AnnualConstraints key={plan.planId + data.sequence + "-" + data.revision} owner={owner}
        data={data} name={plan.label + " · " + plan.name} block={block?.id}
        today={toMontrealDateInputValue()} back={planHref(plan, params.tab === "week" ? "week" : "season", Number(params.week) || 1, block?.id)} />
    </CoachShell>;
  }
  const testing = params.tab === "week" && params.tests === "1";
  const view = params.tab === "competitions" ? { ...await readAnnualCompetitions(plan, params), season: undefined, metrics: undefined }
    : params.tab === "week" ? { ...await readAnnualWeek(plan, params), season: undefined, metrics: undefined }
    : params.tab === "block" ? await readAnnualSeason(plan, false, params)
    : params.tab === "season" ? { ...await readAnnualSeason(plan, params.section === "development"), metrics: undefined }
    : { ...await readAnnualStructure(plan), season: undefined, metrics: undefined };
  const { structure, from } = view;
  const { tab, week, block } = navigation(structure, from, "calendar" in view && view.calendar
    ? { ...params, week:String(view.calendar.week.number) } : params);
  const meet = "competition" in view && view.competition.selected;
  let href = planHref(plan, tab, week.number, block?.id) + (meet ? "&meet=" + encodeURIComponent(meet.id) : "") + (testing && block ? "&tests=1" : "");
  if (tab === "season" && typeof params.section === "string" &&
      seasonSections.slice(1).includes(params.section))
    href += "&section=" + params.section;
  const canonical = new URLSearchParams(href.split("?")[1]);
  if (Object.keys(params).length !== canonical.size ||
      Array.from(canonical).some(([key, value]) => params[key] !== value)) {
    redirect(href);
  }
  return (
    <CoachShell active="Planification">
      <AnnualPlan options={options} plan={plan} structure={structure} from={from} season={view.season} metrics={view.metrics} competition={"competition" in view ? view.competition : undefined} calendar={"calendar" in view ? view.calendar : undefined} />
    </CoachShell>
  );
}
