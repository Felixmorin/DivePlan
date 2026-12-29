import { Undo2, Redo2 } from "lucide-react";
import { todayAt } from "./season-summary";
import { WeeklyVolume } from "./season-volume";
import css from "./season-dashboard.module.css";
import type { Panel } from "./season-editor";
import { gaps } from "@/app/coach/planification/configuration/periods";
import { createPortal } from "react-dom";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { inside, overlap } from "@/lib/annual-plan/season";
import { date, range, values, full, meetDescription, weekOf, weekSpan } from "./season-format";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import type { Season, SeasonBlock, Summary, Meet } from "@/lib/annual-plan/season";
import { months, iso, type Structure } from "@/app/coach/planification/configuration/periods";
import { shift, checkStructure, type Edge } from "@/lib/annual-plan/structure";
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

type Selection = { pick:(p:Panel)=>void; show:(p:Panel)=>void; selection?:Panel };

export function Timeline({ athletes, volumeOnly, view, pick, show, selection, edit, editor, preview, undo, redo, track }: Selection & { athletes:number; volumeOnly:boolean; view: View; undo?:()=>void; redo?:()=>void; track:()=>void; editor: Editor; preview?: Structure; edit: (block: SeasonBlock, phase?: Phase) => void }) {
  const { state, season } = view;
  const { weeks, week } = state;
  const [zoom, setZoom] = useState("Année");
  const today = todayAt(season.checkedAt);
  const days = (Date.parse(season.planned.end)-Date.parse(season.planned.start))/86400000+1;
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const first = week.number === weeks[0].number;
    const focus = first && inside(today,season.planned) ? today : undefined;
    const middle = focus ? Date.parse(focus) : (Date.parse(week.start)+Date.parse(week.end)) / 2;
    const center = (middle - Date.parse(season.planned.start) + 43200000) / 86400000;
    const grid = el.querySelector<HTMLElement>('[data-scale]')!;
    const stub = grid.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = center * grid.offsetWidth / days - (el.clientWidth - stub) / 2;
  }, [week.number, weeks, zoom, days, season.planned, week.start, week.end, today]);

  const drag = useRef<{ x:number; width:number; next?:Structure; steps:number; error?:string } | null>(null);
  const [feedback, message] = useState("");
  const { preview: resetPreview } = editor;
  const cancel = useCallback(() => {
    drag.current = null;
    resetPreview(undefined);
    message("");
  },[resetPreview]);
  useEffect(() => {
    function escape(e: KeyboardEvent) { if (e.key === "Escape") cancel(); }
    window.addEventListener("keydown",escape);
    window.addEventListener("blur",cancel);
    return () => {
      window.removeEventListener("keydown",escape);
      window.removeEventListener("blur",cancel);
    };
  },[cancel]);
  function gesture(block: SeasonBlock, edge: Edge) {
    const source = season.structure.blocks.find(b => b.id === block.id)!;
    if (editor.locked || !source || (source.start < season.planned.start && edge !== "end")) return {};
    function propose(steps: number) {
      const next = shift(season.structure,source,edge,steps,weeks);
      checkStructure(season,next,weeks);
      return next;
    }
    return {
      onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button !== 0) return;
        pick({kind:"edit",blockId:block.id});
        e.currentTarget.setPointerCapture(e.pointerId);
        const lane = e.currentTarget.closest<HTMLElement>("[data-blocks]")!;
        drag.current = { x:e.clientX,width:lane.offsetWidth * 7 / days,steps:0 };
      },
      onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const steps = Math.round((e.clientX - d.x) / d.width);
        if (steps === d.steps) return;
        d.steps = steps;
        try {
          d.next = propose(steps);
          d.error = undefined;
          editor.preview(d.next);
          const target = d.next.blocks.find(b => b.id === block.id)!;
          message(steps ? range(target) + " · " + weeks.filter(w => overlap(w,target)).length + " sem." : "");
        } catch (err) {
          d.next = undefined;
          d.error = (err as Error).message;
          editor.preview(undefined);
          message(d.error);
        }
      },
      onPointerUp() {
        const d = drag.current;
        cancel();
        if (d?.error) editor.warn(d.error);
        else if (d?.next && d.steps) editor.commit(d.next,block.id);
      },
      onLostPointerCapture() { if (drag.current) cancel(); },
      onPointerCancel:cancel,
      onKeyDown(e: React.KeyboardEvent) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        if (e.repeat) return;
        try { editor.commit(propose(e.key === "ArrowLeft" ? -1 : 1),block.id); }
        catch (err) { editor.warn((err as Error).message); }
      }
    };
  }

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
    const hint = preview && editor.locked ? full(p) + " · Aperçu des dates" : [full(p), weekSpan(p) + " · " + p.weeks.length + " sem.",
      "Objectif · " + (block.objective || goal?.title || "À définir"),
      p.days ? values(p)[1] + " eau · " + values(p)[2] + " S&C" + (p.unknown ? " · données partielles" : "") : "Aucun créneau",
      p.meets.length + " compétition(s)"].join("\n");
    const selected = editor.selected === block.id;
    const startsHere = (season.structure.blocks.find(b => b.id === block.id)?.start ?? block.start) >= season.planned.start;
    const changed = preview?.blocks.find(b => b.id === block.id);
    const period = (phase ? changed?.phases.find(item => item.id === phase.id) : changed) ?? p;
    if (preview && (!period.start || !period.end || period.end < period.start)) return null;
    const code = block.name.match(/^M\d+\b/i)?.[0] ?? "M" + (visible.indexOf(block)+1);
    return <div className={styles.span} key={p.id} style={position({ ...period,start:period.start < season.planned.start ? season.planned.start : period.start })}
      data-block={!phase} data-color={tone(block)} data-active={phase ? selection?.phaseId === phase.id : selected && !selection?.phaseId}>
      <WithHint content={hint}>
        {phase ? <button type="button" onClick={() => pick({kind:"edit",blockId:block.id,phaseId:phase.id})}
          onDoubleClick={() => edit(block,phase)} onKeyDown={e => { if (e.key === "Enter") edit(block,phase); }} aria-label={hint}>{p.name}</button>
          : <button type="button" aria-label={hint} aria-pressed={selected} onClick={() => pick({kind:"edit",blockId:block.id})}
              onDoubleClick={() => edit(block)} onKeyDownCapture={e => { if (e.key === "Enter") edit(block); }}
              data-movable={!editor.locked && startsHere} {...gesture(block,"move")}>
              <b>{code}</b><span>{p.name.replace(/^M\d+\s*[·:–—-]?\s*/i,"")}</span>
            </button>}
      </WithHint>
      {!phase && !editor.locked && (["start","end"] as const).map(edge =>
        edge === "start" && !startsHere ? null :
        <button key={edge} type="button" className={styles.handle} data-edge={edge} {...gesture(block,edge)}
          tabIndex={selected ? 0 : -1} aria-label={(edge === "start" ? "Début" : "Fin") + " de " + block.name + ", flèches gauche et droite"}
          title="Glisser pour ajuster la durée ou utiliser les flèches gauche et droite">Ⅱ</button>)}
    </div>;
  }
  const size = zoom === "Mois" ? 218 : zoom === "Trimestre" ? 74 : 20;
  const labels = months(season.planned.start,season.planned.end);

  const competitions = season.meets.filter(m => m.type !== "CAMP");
  const periods: Array<{start:string;end:string;name:string;blockId:string}> = [];
  for (const b of visible) {
    const type = b.type || b.name;
    const name = /^(transition|récupération|tp\b)/i.test(type) ? "Transition" :
      /^(compétition|réalisation|[rm]?cp\b)/i.test(type) ? "Compétition" :
      /^(prépa|précomp|[gs]pp\b|pcp\b)/i.test(type) ? "Préparation" : b.type;
    if (!name || !b.start || !b.end || b.end < b.start) continue;
    const previous = periods.at(-1);
    if (previous?.name === name && Date.parse(b.start)-Date.parse(previous.end) === 86400000) previous.end = b.end;
    else periods.push({ start:b.start,end:b.end,name,blockId:b.id });
  }
  const [laneWidth,setLaneWidth] = useState(900);
  const meets = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = meets.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setLaneWidth(Math.max(1,entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  },[volumeOnly]);
  const ends:number[] = [];
  const markers = competitions.map(event => {
    const x = coordinate(event.date) * laneWidth;
    const finish = coordinate(event.end ?? event.date,true) * laneWidth;
    const right = x > laneWidth - 110;
    const start = right ? x - 104 : x - 12;
    let row = ends.findIndex(end => end <= start);
    if (row === -1) row = ends.length;
    ends[row] = Math.max(finish,x + (right ? 12 : 100));
    const description = meetDescription(event);
    const target:Panel = {kind:"competition",meetId:event.id};
    return <button key={event.id ?? event.date + event.title} style={{left:x/laneWidth*100+"%",top:row*41+3}}
      className={css.meet} data-reverse={right} aria-label={description} title={description} onClick={() => show(target)}>
      <i data-rank={event.priority}><b>{event.priority ?? "?"}</b></i>
      <span><span>{event.title}</span><small>{event.end && event.end !== event.date && event.end.slice(0,7) === event.date.slice(0,7)
        ? Number(event.date.slice(-2))+" – "+date(event.end,false) : range({start:event.date,end:event.end || event.date},false)}</small></span>
      <em style={{width:Math.max(1,finish-x)+"px"}}/>
    </button>;
  });
  const cursor = inside(today,season.planned) ? coordinate(today)*100 : null;
  return <section className={css.timeline} aria-label="Chronologie de la saison">
    <div className={css.chartHeader}>
      <h2>{/^saison\b/i.test(season.structure.name) ? season.structure.name : "Saison "+season.structure.name}</h2>
      <button onClick={track}>{athletes} athlète{athletes !== 1 && "s"} · {visible.length} bloc{visible.length !== 1 && "s"} · {competitions.length} compétition{competitions.length !== 1 && "s"}</button>
      <div>
        <button disabled={editor.locked || !undo} aria-label="Annuler" title="Annuler" onClick={undo}><Undo2/></button>
        <button disabled={editor.locked || !redo} aria-label="Rétablir" title="Rétablir" onClick={redo}><Redo2/></button>
      </div>
      <div>{["Année","Trimestre","Mois"].map(z => <button key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)}>{z}</button>)}</div>
    </div>
    <div role="status" className={css.feedback}>{feedback}</div>
    <div className={css.scroll} ref={viewport} tabIndex={0} role="region" aria-label="Frise de la saison">
      <div className={css.axis} style={{minWidth:164 + Math.max(365,days/7*size)}}>
        <div className={css.grid} data-weekly={!volumeOnly} aria-hidden>
          {labels.map(day => <i key={day} style={{left:coordinate(day)*100+"%"}}/>)}
          {!volumeOnly && season.weekly.slice(1).filter(w => !w.start.endsWith("-01")).map(w =>
            <i key={"week-"+w.key} className={css.weekLine} style={{left:coordinate(w.start)*100+"%"}}/>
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
                title={"S"+w.number+" · "+range(w)} aria-label={"Semaine "+w.number+" · "+range(w)}
                aria-current={inside(today,w) ? "date" : undefined}
                aria-pressed={selection?.kind === "week" && selection.week === w.key}
                onClick={() => show({kind:"week",week:w.key})}>
                <span>{w.number}</span>
              </button>
            ))}
          </div>
          <strong>Périodes</strong><div className={css.periods}>
          {periods.map(p => <button key={p.blockId} style={position(p)} data-type={p.name}
            onClick={() => show({kind:"edit",blockId:p.blockId})} title={p.name+" · "+range(p)}>
            {p.name} <small>({weeks.filter(w => overlap(w,p)).length} sem.)</small>
          </button>)}
          {!periods.length && <button onClick={() => show({kind:"edit"})}>Types de blocs à définir</button>}
        </div>
        <strong>Phases</strong><div className={css.phases}>
          {visible.length ? visible.map(b => <Fragment key={b.id}>
            {b.phases.map(p => bar(b,p))}
            {gaps(b,b.phases).map(g => <button key={g.start} className={css.gap} disabled={editor.locked}
              style={position(g)} title={range(g)} onClick={() => show({kind:"edit",blockId:b.id,phaseId:crypto.randomUUID(),start:g.start,end:g.end,add:true})}
              aria-label={"Définir une phase de " + b.name + " · " + range(g)}>À définir</button>)}
          </Fragment>) : <em>Aucune phase</em>}
        </div>
        <strong>Blocs</strong><div className={css.blocks} data-blocks>
          {visible.length ? visible.map(b => bar(b)) : <em>Aucun bloc défini</em>}
        </div>
        <strong>Compétitions</strong><div ref={meets} className={css.events} style={{height:Math.max(1,ends.length)*41+6}}>
          {markers.length ? markers : <em>Aucune compétition assignée</em>}
        </div>
        </>}
        <WeeklyVolume rows={season.weekly} position={position} today={today} group={!view.plan.athleteId}
          open={week => show({kind:"week",week})} track={track}/>
        <strong/><nav className={css.weeks} aria-label="Semaines de la saison">
          {weeks.map(w => <button key={w.start} style={position(w)} onClick={() => show({kind:"week",week:w.start})} aria-pressed={selection?.kind === "week" && selection.week === w.start} title={range(w)}
            aria-label={"Semaine "+w.number+" · "+range(w)}>{zoom !== "Année" && "S"+w.number}</button>)}
          {zoom === "Année" && labels.map((day,i) =>
            <span key={day} style={position({start:i ? day : season.planned.start,end:labels[i+1] ? iso(labels[i+1],-1) : season.planned.end})}>
              {month.format(new Date(day))}
            </span>)}
        </nav>
      </div>
    </div>
  </section>;
}
