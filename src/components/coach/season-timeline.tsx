import Link from "@/components/ui/app-link";
import { gaps } from "@/app/coach/planification/configuration/periods";
import { createPortal } from "react-dom";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { inside } from "@/lib/annual-plan/season";
import { date, range, values, full, meetDescription, peak, phaseTone, weekOf, weekSpan } from "./season-format";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import type { Season, SeasonBlock, Summary, Meet } from "@/lib/annual-plan/season";
import styles from "./annual-season.module.css";

export type View = { plan: PlanOption; season: Season; state: Navigation };
export type Phase = SeasonBlock["phases"][number];

export function meetHref({ plan, season, state }: View, event: Meet) {
  const week = state.weeks[weekOf(state.weeks, event.date)];
  const block = season.blocks.find(b => inside(event.date, b));
  return planHref(plan, "competitions", week.number, block?.id) + (event.id ? "&meet=" + encodeURIComponent(event.id) : "");
}

export function weekLink({ plan, state }: View, n: number, blockId?: string) {
  return planHref(plan, "week", n, blockId ?? state.blockFor(n)?.id);
}

function WithHint({ children, content }: { children: ReactNode; content: string }) {
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean }>();
  useEffect(() => {
    if (!pos) return;
    const hide = () => setPos(undefined);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [pos]);

  function locate(el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    setPos({ above: rect.top > 192, left: Math.max(8,Math.min(rect.left,innerWidth - 314)), top: rect.top > 192 ? rect.top - 8 : rect.bottom + 8 });
  }
  return <div className={styles.hover} onMouseEnter={e => locate(e.currentTarget)} onMouseLeave={() => setPos(undefined)}
    onFocus={e => locate(e.currentTarget)} onBlur={() => setPos(undefined)}
    onKeyDown={e => { if (e.key === "Escape") setPos(undefined); }}>
    {children}
    {pos && createPortal(<span aria-hidden className={styles.hint} data-above={pos.above}
      style={{ left: pos.left, top: pos.top }}>{content}</span>, document.body)}
  </div>;
}

function Mark({ events, view }: { events: Meet[]; view: View }) {
  const count = events.length;
  const hint = events.map(meetDescription).join("\n");
  const marker = <><i/>{count > 1 && <b>{count}</b>}</>;
  if (count === 1) return <WithHint content={hint}>
    <Link className={styles.marker} aria-label={hint} href={meetHref(view,events[0])}>{marker}</Link>
  </WithHint>;
  const id = "meets-" + events[0].date;
  return <>
    <WithHint content={hint}>
      <button type="button" className={styles.marker} aria-label={count + " compétitions, " + hint}
        popoverTarget={id} onClick={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          const pop = document.getElementById(id)!;
          pop.style.left = Math.max(8,Math.min(innerWidth - 336,rect.left - 148)) + "px";
          pop.style.top = Math.max(8,Math.min(rect.bottom + 6,innerHeight - 300)) + "px";
        }}>{marker}</button>
    </WithHint>
    <div className={styles.popover} popover="auto" id={id}>
      {events.map(event => <Link key={event.id} href={meetHref(view,event)}>{meetDescription(event)}</Link>)}
    </div>
  </>;
}

export function Timeline({ view, edit }: { view: View; edit: (block: SeasonBlock, phase?: Phase) => void }) {
  const { state, season, plan } = view;
  const { weeks, week } = state;
  const viewport = useRef<HTMLDivElement>(null);
  const events = new Map<number, Meet[]>();
  for (const e of season.meets) {
    const i = weekOf(weeks,e.date);
    if (!events.has(i)) events.set(i, []);
    events.get(i)!.push(e);
  }
  useEffect(() => {
    const el = viewport.current;
    if (!el || week.number === weeks[0].number) return;
    const index = week.number - weeks[0].number;
    const grid = el.querySelector<HTMLElement>('[data-scale]')!;
    const stub = grid.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = (index + .5) * grid.offsetWidth / weeks.length - (el.clientWidth - stub) / 2;
  }, [week.number, weeks]);

  function coordinate(day: string, after = false) {
    const i = weekOf(weeks,day);
    const w = weeks[i];
    const start = w.start < season.planned.start ? season.planned.start : w.start;
    return i + (Date.parse(day) - Date.parse(start) + Number(after) * 86400000)
      / (Date.parse(w.end) - Date.parse(start) + 86400000);
  }
  function position(p: Pick<Summary,"start"|"end">) {
    const left = coordinate(p.start);
    return { left: left * 100 / weeks.length + "%", width: (coordinate(p.end,true) - left) * 100 / weeks.length + "%" };
  }
  function bar(block: SeasonBlock, phase?: Phase) {
    const p = phase ?? block;
    const goal = season.goals.find(g => g.blockId === block.id && g.status !== "CANCELLED");
    const hint = [full(p), weekSpan(p) + " · " + p.weeks.length + " sem.",
      "Objectif · " + (goal?.title ?? "À définir"),
      p.days ? values(p)[1] + " eau · " + values(p)[2] + " S&C" + (p.unknown ? " · données partielles" : "") : "Aucun créneau",
      p.meets.length + " compétition(s)"].join("\n");
    const label = <><span>{p.name}</span> <small>({weekSpan(p)})</small><b>{p.name.slice(0,3)}.</b></>;
    return <div className={styles.span} key={p.id} style={position(p)}>
      <WithHint content={hint}>
        {phase ? <button type="button" aria-label={hint} data-tone={phaseTone(p.name)} onClick={() => edit(block,phase)}>{label}</button>
          : <Link aria-label={hint} href={planHref(plan,"block",p.weeks[0],block.id)}>{label}</Link>}
      </WithHint>
    </div>;
  }

  const peaks = season.blocks.flatMap(b => peak(b.name) ? [b] : b.phases.filter(p => peak(p.name)));
  const boundaries = new Set(season.blocks.flatMap(b => [b.weeks[0], b.weeks.at(-1)!]));
  const size = weeks.at(-1)!.number >= 100 ? 36 : 18;
  // Favour boundaries; consecutive labels otherwise run into one another.
  const ticks = new Set<number>([weeks[0].number]);
  const last = weeks.at(-1)!.number;
  if (weeks.length > 1) ticks.add(last);
  for (const n of [...boundaries, ...weeks.filter(w => w.number % 5 === 0).map(w => w.number)]) {
    if (!ticks.has(n-1) && !ticks.has(n+1)) ticks.add(n);
  }
  return <section aria-labelledby="season-axis">
    <h2 id="season-axis">Ligne du temps</h2>
    <div className={styles.scroller} ref={viewport} tabIndex={0} role="region" aria-label="Frise de la saison">
      <div className={styles.axis} style={{ "--weeks": weeks.length, "--minimum": weeks.length * size + "px" } as React.CSSProperties}>
        <div/><nav data-scale aria-label="Semaines de la saison" onKeyDown={e => {
          const el = e.target as HTMLElement;
          const next = e.key === "ArrowLeft" ? el.previousElementSibling : e.key === "ArrowRight" ? el.nextElementSibling : null;
          if (next instanceof HTMLElement) { e.preventDefault(); next.focus(); }
        }}>
          {weeks.map(w => <Link key={w.start} href={weekLink(view,w.number)} title={date(w.start) + " – " + date(w.end)}
            data-tick={ticks.has(w.number)}
            data-week={w.number} aria-label={"Semaine " + w.number + " · " + date(w.start) + " – " + date(w.end)}>
            <span>S{w.number}</span></Link>)}
        </nav>
        <strong>Blocs</strong><div className={styles.lane}>
          {season.blocks.length ? season.blocks.map(b => bar(b)) : <em>Aucun bloc défini</em>}
        </div>
        <strong>Sous-phases</strong><div className={styles.lane}>
          {season.blocks.length ? season.blocks.map(b => <Fragment key={b.id}>
            {b.phases.map(p => bar(b,p))}
            {gaps(b,b.phases).map(g => <button key={g.start} type="button" className={styles.unset}
              style={position(g)} title={range(g)} onClick={() => edit(b)}
              aria-label={"Définir les sous-phases de " + b.name + " · " + range(g)}>À définir</button>)}
          </Fragment>) : <em>À définir</em>}
        </div>
        <strong>Compétitions</strong><div className={styles.markers}>
          {weeks.map((w,i) => <span key={w.start} className={styles.cell}>{events.has(i) &&
            <Mark view={view} events={events.get(i)!}/>}</span>)}
          {!season.meets.length && <small>Aucune compétition associée</small>}
        </div>
        {!!peaks.length && <><strong>Pic de forme</strong><div className={styles.lane}>
          {peaks.map(p => <span key={p.id} title={full(p)} className={styles.peak} style={position(p)}>{p.name}</span>)}
        </div></>}
      </div>
    </div>
  </section>;
}
