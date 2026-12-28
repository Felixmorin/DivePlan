"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { AnnualBlock, TestWeek, type Metrics } from "./annual-block";
import { DeleteAnnualPlan } from "./delete-annual-plan";
import { SeasonView, SeasonActions } from "./annual-season";
import type { Season } from "@/lib/annual-plan/season";
import { AnnualCompetitions, type Competitions } from "./annual-competitions";
import { AnnualWeek, type Calendar } from "./annual-week";
import { navigation, planHref, route, tabs, type Navigation, type PlanOption, type ShellStructure, type Tab } from "@/lib/annual-plan/navigation";

// Civil dates are already local. Keep SSR and browser output identical across ICU versions.
function range({ start, end }: { start: string; end: string }) {
  return start === end ? start : `${start} – ${end}`;
}

function Selector({ label, value, onChange, children }: {
  label: string; value: string; onChange: (value: string) => void; children: React.ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-1 text-xs font-bold text-[var(--color-ink-muted)]">
      {label}
      <select value={value} onChange={event => onChange(event.target.value)}
        className="h-11 w-full min-w-0 truncate rounded-xl border border-[var(--color-border-strong)] bg-white px-2 text-sm font-semibold text-[var(--color-ink)]">
        {children}
      </select>
    </label>
  );
}

function ContextFilters({ options, plan, tab, current }: { options: PlanOption[]; plan: PlanOption; tab: Tab; current: number }) {
  const router = useRouter();
  const individual = Boolean(plan.athleteId);
  // Prefer the same season and roster when moving between group and athlete.
  const sameSeason = options.filter(p => p.start === plan.start && p.end === plan.end);
  const preferred = [...sameSeason.filter(p => p.groupId === plan.groupId), ...sameSeason, ...options];
  const owners = new Map<string, PlanOption>();
  for (const option of preferred) {
    if (Boolean(option.athleteId) !== individual) continue;
    const id = option.athleteId ?? option.groupId;
    if (!owners.has(id)) owners.set(id, option);
  }
  const seasons = options.filter(p => p.groupId === plan.groupId && p.athleteId === plan.athleteId);
  function change(target?: PlanOption) {
    if (target) router.push(planHref(target, tab, tab === "week" ? current : undefined), { scroll: false });
  }
  return (
    <div className="annual-filters">
      <Selector label="Contexte" value={individual ? "athlete" : "group"}
        onChange={mode => change(preferred.find(p => Boolean(p.athleteId) === (mode === "athlete")))}>
        <option value="group" disabled={!options.some(p => !p.athleteId)}>Groupe</option>
        <option value="athlete" disabled={!options.some(p => p.athleteId)}>Athlète</option>
      </Selector>
      <Selector label={individual ? "Athlète" : "Groupe"} value={plan.athleteId ?? plan.groupId}
        onChange={id => change(owners.get(id))}>
        {Array.from(owners, ([id, owner]) => <option key={id} value={id}>{owner.label}</option>)}
      </Selector>
      <Selector label="Saison" value={plan.planId} onChange={id => change(seasons.find(p => p.planId === id))}>
        {seasons.map(p => <option key={p.planId} value={p.planId}>{p.name} · {range(p)}</option>)}
      </Selector>
    </div>
  );
}

// Local navigation uses the App Router's native history integration. A change
// of owner or season always goes through the authenticated server page.
function PlanLink({ href, children, ...props }: React.ComponentPropsWithoutRef<"a"> & { href: string }) {
  return (
    <a {...props} href={href} onClick={event => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.href !== event.currentTarget.href) window.history.pushState(null, "", href);
    }}>{children}</a>
  );
}

function WeekPanel({ plan, state }: { plan: PlanOption; state: Navigation }) {
  const { weeks, week, tab, block } = state;
  const weekHref = (number: number) => planHref(plan, tab, number, state.blockFor(number)?.id);
  const router = useRouter();
  const adjacent = (offset: number, label: string, icon: React.ReactNode) => {
    const target = weeks.find(w => w.number === week.number + offset);
    return target ? (
      <Button asChild variant="outline" size="icon">
        <Link aria-label={label} href={weekHref(target.number)}>{icon}</Link>
      </Button>
    ) : <Button variant="outline" size="icon" disabled aria-label={label}>{icon}</Button>;
  };
  return (
    <Card className="annual-side space-y-4 p-4">
      <div className="flex items-center justify-between gap-1">
        {adjacent(-1, "Semaine précédente", <ChevronLeft />)}
        <div aria-live="polite" aria-atomic="true" className="min-w-0 text-center">
          <h2 className="font-black">Semaine {week.number}</h2>
          <p className="text-xs text-[var(--color-ink-muted)]">{range(week)}</p>
        </div>
        {adjacent(1, "Semaine suivante", <ChevronRight />)}
      </div>
      <Selector label="Aller à la semaine" value={String(week.number)}
        onChange={value => router.push(weekHref(Number(value)), { scroll: false })}>
        {weeks.map(w => <option key={w.start} value={w.number}>{w.number} · {range(w)}</option>)}
      </Selector>
      {tab !== "week" && (
        <Button asChild className="w-full bg-[var(--color-navy)] text-white hover:bg-[var(--color-navy-3)]">
          <Link href={planHref(plan, "week", week.number, block?.id)}>
            Ouvrir la semaine <ArrowRight aria-hidden className="size-4 text-[var(--color-brand)]" />
          </Link>
        </Button>
      )}
    </Card>
  );
}

export function AnnualPlan({ plan, options, structure, from, season, metrics, calendar, competition }: {
  plan: PlanOption; options: PlanOption[]; structure: ShellStructure; from: string; season?: Season; metrics?: Metrics; calendar?: Calendar; competition?: Competitions;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const state = navigation(structure, from, Object.fromEntries(params));
  const { tab, week, block, weeks, blocks } = state;
  return (
    <div className="annual-shell">
      <header className="annual-header">
        <h1>Plan annuel</h1>
        {tab === "season" && season ? <SeasonActions plan={plan} season={season} /> :
          <Button asChild><Link href={route + "/configuration?season=" + plan.planId}>Configurer</Link></Button>}
        <ContextFilters options={options} plan={plan} tab={tab} current={week.number} />
        <DeleteAnnualPlan key={plan.planId} plan={plan} options={options} />
      </header>
      <nav aria-label="Vues du plan annuel" className="annual-switch">
        {Object.entries(tabs).map(([id, title]) => id === "season" && !season || id === "block" || id === "week" ? (
          <Link key={id} href={planHref(plan, id, week.number, block?.id)} aria-current={id === tab ? "page" : undefined}>{title}</Link>
        ) : (
          <PlanLink key={id} href={planHref(plan, id as Tab, week.number, block?.id)}
            aria-current={id === tab ? "page" : undefined}>{title}</PlanLink>
        ))}
      </nav>
      {tab === "competitions" && competition ? (
        <AnnualCompetitions plan={plan} state={state} data={competition} />
      ) : tab === "season" && season ? (
        <SeasonView plan={plan} state={state} season={season} options={options} />
      ) : tab === "week" && calendar ? (
        <>
          {params.get("tests") === "1" && block && <Card className="p-4">
            <TestWeek plan={plan} week={week.number} data={{ id: block.id, columns: [{ number: week.number, tests: calendar.tests }] }} />
          </Card>}
          <AnnualWeek key={plan.planId + "-" + calendar.week.number + "-" + calendar.revision} plan={plan} state={state} options={options} data={calendar} />
        </>
      ) : (
      <div className={tab === "block" && block ? "min-w-0" : "annual-main"}>
        <Card className="annual-chart-card space-y-5 p-4 sm:p-6">
          <div aria-live="polite" className="flex items-start gap-3">
            <CalendarDays aria-hidden className="mt-1 size-6 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-xl font-black">{tabs[tab]}</h2>
              <p className="text-sm text-[var(--color-ink-muted)]">
                {structure.name} · {range(structure)}
              </p>
            </div>
          </div>
          {tab === "block" && (
            blocks.length ? (
              <Selector label="Bloc" value={block?.id ?? ""} onChange={id => {
                const target = blocks.find(b => b.id === id);
                const first = weeks.find(w => target && w.end >= target.start);
                if (first) router.push(planHref(plan, tab, first.number, id), { scroll: false });
              }}>
                {!block && <option value="" disabled>Hors bloc</option>}
                {blocks.map(b => <option key={b.id} value={b.id}>{b.name} · {range(b)}</option>)}
              </Selector>
            ) : <EmptyState title="Aucun bloc défini" />
          )}
          {tab === "block" && block && metrics?.id === block.id && <AnnualBlock plan={plan} data={metrics} week={week.number} />}
          {tab === "week" && <p className="font-bold">Semaine {week.number} · {range(week)}</p>}
        </Card>
        {(tab !== "block" || !block) && <WeekPanel plan={plan} state={state} />}
      </div>
      )}
    </div>
  );
}
