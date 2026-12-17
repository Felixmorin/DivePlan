import Link from "@/components/ui/app-link";
import { redirect } from "next/navigation";
import { ArrowRight, Check, ChevronRight, Clock3, History, ListChecks, Play, TentTree, Trophy, Waves } from "lucide-react";
import { AthleteShell } from "@/components/athlete/athlete-shell";
import { BlockTypeBadge } from "@/components/training/block-type-badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getAssignedReadySession, getAthleteCurrentWeekSummary, getCurrentAthlete } from "@/lib/athlete-session";
import { getAthleteUpcomingHighlights, getAthleteWeekPlanningEvents } from "@/lib/athlete-planning";
import { addMontrealDays, formatMontrealDate, formatMontrealTime, startOfMontrealWeek, toMontrealDateInputValue } from "@/lib/timezone";
import { isSessionStartAvailable } from "@/lib/session-availability";
import { AthletePageHeader } from "@/components/athlete/page-header";
import { query, withDatabaseEgressComponent } from "@/lib/db";
import { demoRoutesEnabled } from "@/lib/demo-routes";

export const dynamic = "force-dynamic";

export default async function AthleteTodayPage() {
  const athlete = await withDatabaseEgressComponent("initial_session_load", () => getCurrentAthlete({ includeCompetitionDives: false }), "/athlete");
  if (!athlete) redirect("/login");


  const [readySession, weekEvents, weekSummary, nextHighlights] = await withDatabaseEgressComponent("initial_session_load", () => Promise.all([
    getAssignedReadySession(athlete.id),
    getAthleteWeekPlanningEvents({ athleteId: athlete.id, clubId: athlete.clubId, groupId: athlete.groupId, includeOverlapping: true }),
    getAthleteCurrentWeekSummary(athlete.id),
    getAthleteUpcomingHighlights({ athleteId: athlete.id, clubId: athlete.clubId, groupId: athlete.groupId })
  ]), "/athlete");

  const hasReplay = (await query(`SELECT 1 FROM "ReplayPublication" p JOIN "AthleteReplay" r ON r.id=p."replayId" WHERE r."athleteId"=$1 AND p."withdrawnAt" IS NULL AND p."availableAt"<=now() LIMIT 1`,[athlete.id])).rowCount;
  const todayKey = toMontrealDateInputValue(new Date());
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = addMontrealDays(startOfMontrealWeek(), index);
    const key = toMontrealDateInputValue(date);
    return { date, key, events: weekEvents.filter((event) => toMontrealDateInputValue(event.startsAt) <= key && toMontrealDateInputValue(event.endsAt ?? event.startsAt) >= key) };
  });

  const sessionDate = readySession ? new Date(readySession.date) : null;
  const sessionHref = readySession ? `/athlete/session/${readySession.id}` : null;
  const completionStatus = readySession?.completions[0]?.status ?? "NOT_STARTED";
  const canStart = readySession?.sessionStatus === "IN_PROGRESS" || (sessionDate ? isSessionStartAvailable(sessionDate) : false);
  const blocks = readySession?.blocks ?? [];
  const blockTypes = Array.from(new Set(blocks.map((block) => block.type)));
  const sessionTime = sessionDate ? formatMontrealTime(sessionDate) : "--:--";

  return (
    <AthleteShell>
      <AthletePageHeader brand title={`Salut ${athlete.user.firstName} 👋`} showAvatar={false} />

      {demoRoutesEnabled() && <Link href="/athlete/simulation-demo" className="mb-5 block rounded-2xl border border-cyan-200/50 bg-[#102b41] p-4 font-black text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">Tester le vote des athlètes <span className="ml-2 text-xs font-bold text-cyan-200/70">MODE DÉMO</span></Link>}

      {!!hasReplay && <Link href="/athlete/replay" prefetch={false} className="mb-5 block rounded-2xl bg-[#D9FF43] p-6 text-[#131B19]"><strong>Ton année mérite d’être célébrée.</strong><span className="block">Découvrir mon Replay →</span></Link>}
      <section className="today-card" aria-labelledby="today-title">
        <div className="today-card-content">
          <span className="today-badge">Aujourd&apos;hui</span>
          <h2 id="today-title">{readySession?.title ?? "Aucune séance planifiée"}</h2>
          {readySession ? (
            <div className="session-facts">
              <span><Clock3 /> {sessionTime}</span>
              <span><Waves /> {readySession.duration} min</span>
              <span><ListChecks /> {blockTypes.map((type) => <BlockTypeBadge key={type} type={type.toLowerCase()} />)}</span>
            </div>
          ) : <p className="today-empty-copy">Ton coach n&apos;a pas encore publié de séance à venir.</p>}
        </div>
        {readySession && sessionHref ? (
          <Button asChild size="lg" variant="action" className="today-cta">
            <Link href={sessionHref}>
              {completionStatus === "IN_PROGRESS" ? <History /> : canStart ? <Play className="fill-current" /> : <ListChecks />}
              {completionStatus === "IN_PROGRESS" ? "Continuer la séance" : canStart ? "Commencer la séance" : "Voir l’aperçu"}
              <ArrowRight className="ml-auto" />
            </Link>
          </Button>
        ) : <EmptyState className="today-empty" title="Aucune séance" description="Reviens quand ton coach aura publié la prochaine séance." />}
      </section>

      <SectionHeading title="Ma semaine" />
      <section className="week-card" aria-label="Résumé de la semaine">
        <div className="week-metrics">
          <WeekMetric value={`${weekSummary.completed}/${weekSummary.total}`} label="séances complétées" tone="blue" progress={weekSummary.total > 0 ? (weekSummary.completed / weekSummary.total) * 100 : 0} />
          <WeekMetric value={`${formatMinutes(weekSummary.completedMinutes)}/${formatMinutes(weekSummary.plannedMinutes)}`} label="temps complété / planifié" tone="purple" progress={weekSummary.plannedMinutes > 0 ? (weekSummary.completedMinutes / weekSummary.plannedMinutes) * 100 : 0} />
          <WeekMetric value={weekSummary.volume} label="volume total cette semaine" tone="mint" progress={weekSummary.volume > 0 ? 100 : 0} />
        </div>
        <div className="week-days" aria-label="Activités du lundi au dimanche">
          {weekDays.map(({ date, key, events }) => <WeekDay key={key} date={date} eventCount={events.length} isToday={key === todayKey} />)}
        </div>
      </section>

      <SectionHeading title="À venir" href="/athlete/calendar" linkLabel="Voir calendrier" />
      <section className="schedule-card">
        {nextHighlights.length ? nextHighlights.map((event) => <ScheduleRow key={event.id} date={formatMontrealDate(event.startsAt, { weekday: "short", day: "numeric", month: "short" })} icon={event.type === "COMPETITION" ? <Trophy /> : <TentTree />} title={event.title} details={`${formatMontrealDate(event.startsAt, { weekday: "long", day: "numeric", month: "short" })} · ${formatMontrealTime(event.startsAt)}${event.location ? ` · ${event.location}` : ""}`} meta={event.type === "COMPETITION" ? "Compétition" : "Camp"} href={`/athlete/calendar?view=list#event-${event.id}`} />) : <EmptyState className="border-0 bg-transparent p-4" title="Aucun camp ou compétition à venir" description="Les prochains événements publiés par ton club apparaîtront ici." />}
      </section>

      <SectionHeading title="Workout Maison" />
      <section className="latest-card">
        <p className="p-5 text-sm font-semibold text-slate-500">À venir</p>
      </section>

    </AthleteShell>
  );
}

function SectionHeading({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return <div className="section-heading"><h2>{title}</h2>{href && <Link href={href}>{linkLabel} <ArrowRight /></Link>}</div>;
}

function WeekMetric({ value, suffix, label, tone, progress }: { value: string | number; suffix?: string; label: string; tone: "blue" | "purple" | "mint"; progress: number }) {
  const isRatio = typeof value === "string" && value.includes("/");
  return <div className={`week-metric ${isRatio ? "week-metric-ratio" : ""}`}><strong>{value}<small>{suffix}</small></strong><span>{label}</span><i className={`metric-progress ${tone}`} style={{ width: `${progress}%` }} /></div>;
}

function WeekDay({ date, eventCount, isToday }: { date: Date; eventCount: number; isToday: boolean }) {
  return <div className={`week-day ${isToday ? "is-today" : ""}`}>
    <span>{formatMontrealDate(date, { weekday: "short" }).replace(/\.$/, "")}</span>
    <strong>{formatMontrealDate(date, { day: "numeric" })}</strong>
    <i className={eventCount > 0 ? "has-events" : ""} aria-hidden="true" />
    <small>{eventCount > 0 ? `${eventCount} act.` : "Repos"}</small>
  </div>;
}

function formatMinutes(minutes: number) {
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

function ScheduleRow({ date, icon, title, details, meta, href, status }: { date: string; icon?: React.ReactNode; title: string; details: string; meta: string; href: string; status?: boolean }) {
  return <Link href={href} className={`schedule-row ${icon ? "" : "schedule-row-no-icon"}`}><span className="schedule-date">{date}</span>{icon && <span className="schedule-icon">{icon}</span>}<span className="schedule-copy"><strong>{title}</strong><span>{details}</span>{meta && <em>{meta}</em>}</span>{status ? <span className="completed-pill"><Check /> Complétée</span> : <ChevronRight className="row-arrow" />}</Link>;
}
