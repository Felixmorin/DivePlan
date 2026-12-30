import { periodsOf } from "@/lib/annual-plan/timeline";
import { useTimelineTools } from "./timeline-editor";
import { Undo2, Redo2 } from "lucide-react";
import { todayAt } from "./season-summary";
import { CompetitionRow } from "./season-competitions";
import { WeeklyVolume } from "./season-volume";
import css from "./season-dashboard.module.css";
import type { Panel } from "./season-editor";
import { gaps } from "@/app/coach/planification/configuration/periods";
import { usePlanningTooltip, weekDetails } from "./planning-element-tooltip";
import { Fragment, useEffect, useRef } from "react";
import { inside, overlap } from "@/lib/annual-plan/season";
import { date, range, full, weekOf } from "./season-format";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import type { Season, SeasonBlock, Summary, Meet } from "@/lib/annual-plan/season";
import { months, iso, type Structure } from "@/app/coach/planification/configuration/periods";
import { tone, type Editor } from "./season-inspector";
import styles from "./annual-season.module.css";

const month = new Intl.DateTimeFormat("fr-CA",{month:"short",timeZone:"UTC"});

export type View = { plan: PlanOption; season: Season; state: Navigation; locked?: boolean };
export type Phase = SeasonBlock["phases"][number];

export function meetHref({ plan, season, state }: View, event: Meet) {
  const week = state.weeks[weekOf(state.weeks, event.date)];
  const block = season.blocks.find(b => inside(event.date, b));
  return planHref(plan, "competitions", week.number, block?.id) + (event.id ? "&meet=" + encodeURIComponent(event.id) : "");
}

export function weekLink({ plan, state }: View, n: number, blockId?: string) {
  return planHref(plan, "week", n, blockId ?? state.blockFor(n)?.id);
}

type Selection = { pick:(p:Panel)=>void; show:(p:Panel)=>void; selection?:Panel };

export function Timeline({ editing, zoom, setZoom, athletes, volumeOnly, view, pick, show, selection, editor, preview, undo, redo, track }: Selection & { editing:boolean; zoom:string; setZoom:(zoom:string)=>void; athletes:number; volumeOnly:boolean; view: View; undo?:()=>void; redo?:()=>void; track:()=>void; editor: Editor; preview?: Structure }) {
  const { state, season } = view;
  const { weeks, week } = state;
  const { trigger, tooltip } = usePlanningTooltip();
  const weekHint = (w:typeof week) => weekDetails(season,w);
  const numbers = (period:Pick<Summary,"start"|"end">) => weeks.filter(w => overlap(w,period)).map(w => w.number);
  const today = todayAt(season.checkedAt);
  const days = (Date.parse(season.planned.end)-Date.parse(season.planned.start))/86400000+1;
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const first = week.start <= season.planned.start;
    const focus = first && inside(today,{start:season.planned.start,end:season.planned.end}) ? today : undefined;
    const middle = focus ? Date.parse(focus) : (Date.parse(week.start)+Date.parse(week.end)) / 2;
    const center = (middle - Date.parse(season.planned.start) + 43200000) / 86400000;
    const grid = el.querySelector<HTMLElement>('[data-scale]')!;
    const stub = grid.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = center * grid.offsetWidth / days - (el.clientWidth - stub) / 2;
  }, [week.number, zoom, days, season.planned.start, season.planned.end, week.start, week.end, today]);

  function coordinate(day: string, after = false) {
    const offset = (Date.parse(day) - Date.parse(season.planned.start)) / 86400000 + Number(after);
    return Math.min(1,Math.max(0,offset/days));
  }
  function position(p: Pick<Summary,"start"|"end">) {
    const left = coordinate(p.start);
    return { left: left * 100 + "%", width: (coordinate(p.end,true) - left) * 100 + "%" };
  }
  const visible = preview && editor.locked ? preview.blocks.filter(b => b.end >= season.planned.start).map(b => {
    function summary(p:Pick<Summary,"start"|"end">) {
      return { ...season.planned,weeks:weeks.filter(w => overlap(w,p)).map(w => w.number) };
    }
    return { ...summary(b),...b,phases:b.phases.map(p => ({ ...summary(p),...p })) };
  }) : season.blocks;
  function bar(block: SeasonBlock, phase?: Phase) {
    const p = phase ?? block;
    const goal = season.goals.find(g => g.blockId === block.id && g.status !== "CANCELLED");
    const selected = editor.selected === block.id;
    const changed = preview?.blocks.find(b => b.id === block.id);
    const period = (phase ? changed?.phases.find(item => item.id === phase.id) : changed) ?? p;
    if (preview && (!period.start || !period.end || period.end < period.start)) return null;
    const details = trigger((phase ? "phase-" : "block-") + p.id, () => ({
      type:phase ? "Phase" : "Bloc d’entraînement", name:p.name, start:period.start, end:period.end,
      weeks:numbers(period), parent:phase && block.name,
      objective:phase ? phase.objective : block.objective || goal?.title,
      ...(preview ? { extra:"Aperçu des dates" } : {
        load:p.days ? p : undefined, partial:!!p.unknown || !p.days,
        competitions:p.meets.filter(m => m.type !== "CAMP").length
      })
    }));
    const code = block.name.match(/^M\d+\b/i)?.[0] ?? "M" + (visible.indexOf(block)+1);
    return <div className={styles.span} key={p.id} style={position({ ...period,start:period.start < season.planned.start ? season.planned.start : period.start })}
      data-block={!phase} data-color={tone(block)} data-active={phase ? selection?.phaseId === phase.id : selected && !selection?.phaseId}>
      <div className={styles.hover}>
        {phase ? <button type="button" onClick={() => pick({kind:"edit",blockId:block.id,phaseId:phase.id})}
          aria-label={full(p)} {...details}>{p.name}</button>
          : <button type="button" aria-label={full(p)} {...details} aria-pressed={selected} onClick={() => pick({kind:"edit",blockId:block.id})}>
              <b>{code}</b><span>{p.name.replace(/^M\d+\s*[·:–—-]?\s*/i,"")}</span>
            </button>}
      </div>

    </div>;
  }
  const size = zoom === "Mois" ? 218 : zoom === "Trimestre" ? 74 : 20;
  const labels = months(season.planned.start,season.planned.end);

  const competitions = season.meets.filter(m => m.type !== "CAMP");
  const periods = periodsOf(season.structure).filter(p => overlap(p,season.planned)).map(p => ({
    ...p,blockId:visible.find(b => overlap(b,p))?.id
  }));
  const tools = useTimelineTools({editing,view,editor,zoom,position,undo,redo,details:(blockId,phaseId) => show({kind:"edit",blockId,phaseId})});
  const cursor = inside(today,season.planned) ? coordinate(today)*100 : null;
  return <><section data-timeline-editor={editing ? "" : undefined} className={css.timeline} aria-label="Chronologie de la saison">
    <div className={css.chartHeader}>
      <h2>{/^saison\b/i.test(season.structure.name) ? season.structure.name : "Saison "+season.structure.name}</h2>
      <button onClick={track}>{athletes} athlète{athletes !== 1 && "s"} · {visible.length} bloc{visible.length !== 1 && "s"} · {competitions.length} compétition{competitions.length !== 1 && "s"}</button>
      {editing && tools.header}
      {editing && <div>
        <button disabled={editor.locked || !undo} aria-label="Annuler" title="Annuler" onClick={undo}><Undo2/></button>
        <button disabled={editor.locked || !redo} aria-label="Rétablir" title="Rétablir" onClick={redo}><Redo2/></button>
      </div>}
      <div>{["Année","Trimestre","Mois"].map(z => <button key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)}>{z}</button>)}</div>
    </div>
    <div role="status" className={css.feedback}>{editing && tools.hint?.text}</div>
    <div className={css.scroll} ref={viewport} tabIndex={0} role="region" aria-label="Frise de la saison">
      <div className={css.axis} style={{minWidth:164 + Math.max(365,days/7*size)}}>
        <div className={css.grid} aria-hidden>
          {labels.map(day => <i key={day} style={{left:coordinate(day)*100+"%"}}/>)}
          {season.weekly.slice(1).map(w =>
            <i key={"week-"+w.key} className={css.weekLine} data-volume-only={volumeOnly} style={{left:coordinate(w.start)*100+"%"}}/>
          )}
          {cursor != null && <time style={{left:cursor+"%"}}><b style={{transform:"translateX(-"+cursor+"%)"}}>{date(today,false)}</b></time>}
        </div>
        <strong/><div className={css.months} data-scale>
          {labels.map((day,i) => {
            const start = i ? day : season.planned.start;
            const end = labels[i+1] ? iso(labels[i+1],-1) : season.planned.end;
            return <span key={day} style={position({ start,end })}>{month.format(new Date(day))}</span>;
          })}
        </div>
        {!volumeOnly && <>
          <strong>Semaines</strong>
          <div className={css.weekNumbers} role="group" aria-label="Semaines de la saison">
            {season.weekly.map(w => (
              <button key={w.key} type="button" style={position(w)}
                {...trigger("week-"+w.number, () => weekHint(w))} aria-label={"Semaine "+w.number+" · "+range(w)}
                aria-current={inside(today,w) ? "date" : undefined}
                aria-pressed={selection?.kind === "week" && selection.week === w.key}
                onClick={() => show({kind:"week",week:w.key})}>
                <span>{w.number}</span>
              </button>
            ))}
          </div>
          {editing ? tools.rows : <>
          <strong>Périodes</strong><div className={css.periods}>
          {periods.map(p => <button key={p.id} style={position(p)} data-type={p.name}
            onClick={() => pick({kind:"edit",blockId:p.blockId})} {...trigger("period-"+p.id, () => ({
              ...p, type:"Période", weeks:numbers(p),
              competitions:competitions.filter(m => inside(m.date,p)).length
            }))}>
            {p.name} <small>({weeks.filter(w => overlap(w,p)).length} sem.)</small>
          </button>)}
          {!periods.length && <em>À définir</em>}
        </div>
        <strong>Phases</strong><div className={css.phases}>
          {visible.length ? visible.map(b => <Fragment key={b.id}>
            {b.phases.map(p => bar(b,p))}
            {gaps(b,b.phases).map(g => <span key={g.start} className={css.gap} style={position(g)}>À définir</span>)}
          </Fragment>) : <em>Aucune phase</em>}
        </div>
        <strong>Blocs</strong><div className={css.blocks} data-blocks>
          {visible.length ? visible.map(b => bar(b)) : <em>Aucun bloc défini</em>}
        </div>
        </>}
        <CompetitionRow meets={competitions} coordinate={coordinate} viewport={viewport} goals={season.goals}
          select={meet => show({kind:"competition",meetId:meet.id})}/>
        </>}
        <WeeklyVolume trigger={trigger} rows={season.weekly} position={position} today={today} group={!view.plan.athleteId}
          open={week => show({kind:"week",week})} track={track}/>
        <strong/><nav className={css.weeks} aria-label="Semaines de la saison">
          {weeks.map(w => <button key={w.start} style={position(w)} onClick={() => show({kind:"week",week:w.start})} aria-pressed={selection?.kind === "week" && selection.week === w.start} {...trigger("nav-"+w.number, () => weekHint(w))}
            aria-label={"Semaine "+w.number+" · "+range(w)}>{zoom !== "Année" && "S"+w.number}</button>)}
          {zoom === "Année" && labels.map((day,i) =>
            <span key={day} style={position({start:i ? day : season.planned.start,end:labels[i+1] ? iso(labels[i+1],-1) : season.planned.end})}>
              {month.format(new Date(day))}
            </span>)}
        </nav>
      </div>
    </div>
    {!editing && tooltip}
    {editing && tools.toolbar}
  </section>
  {editing && tools.panel}</>;
}
