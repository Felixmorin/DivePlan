import { Calendar, Undo2, Redo2 } from "lucide-react";
import { todayAt } from "./season-summary";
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

function Mark({ events, pick, show, selection }: { events: Meet[] } & Selection) {
  const target: Panel = { kind:"competition",meetId:events[0].id };
  const count = events.length;
  const hint = events.map(meetDescription).join("\n");
  const marker = <><i data-priority={events[0].priority}><span>{events[0].priority}</span></i>{count === 1 && <small>{events[0].title}<br/>{date(events[0].date,false)}</small>}{count > 1 && <b>{count}</b>}</>;
  if (count === 1) return <WithHint content={hint}>
    <button className={styles.marker} aria-label={hint} aria-pressed={selection?.meetId === target.meetId}
      onClick={() => pick(target)} onDoubleClick={() => show(target)} onKeyDown={e => { if (e.key === "Enter") show(target); }}>{marker}</button>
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
      {events.map(event => <button key={event.id} onClick={e => { e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover(); show({kind:"competition",meetId:event.id}); }}>{meetDescription(event)}</button>)}
    </div>
  </>;
}

export function Timeline({ view, pick, show, selection, edit, editor, preview, undo, redo, track }: Selection & { view: View; undo?:()=>void; redo?:()=>void; track:()=>void; editor: Editor; preview?: Structure; edit: (block: SeasonBlock, phase?: Phase) => void }) {
  const { state, season } = view;
  const { weeks, week } = state;
  const [zoom, setZoom] = useState("Année");
  const viewport = useRef<HTMLDivElement>(null);
  const events = new Map<string, Meet[]>();
  for (const e of season.meets) {
    const i = e.date;
    if (!events.has(i)) events.set(i, []);
    events.get(i)!.push(e);
  }
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (zoom === "Année" && week.number === weeks[0].number) {
      el.scrollLeft = 0;
      return;
    }
    const index = week.number - weeks[0].number;
    const grid = el.querySelector<HTMLElement>('[data-scale]')!;
    const stub = grid.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = (index + .5) * grid.offsetWidth / weeks.length - (el.clientWidth - stub) / 2;
  }, [week.number, weeks, zoom]);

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
        drag.current = { x:e.clientX,width:lane.offsetWidth / weeks.length,steps:0 };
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
    const start = Date.parse(season.planned.start);
    const days = (Date.parse(season.planned.end) - start) / 86400000 + 1;
    const offset = (Date.parse(day) - start) / 86400000 + Number(after);
    return Math.min(1,Math.max(0,offset/days)) * weeks.length;
  }
  function position(p: Pick<Summary,"start"|"end">) {
    const left = coordinate(p.start);
    return { left: left * 100 / weeks.length + "%", width: (coordinate(p.end,true) - left) * 100 / weeks.length + "%" };
  }
  function choose(week:string,kind:"week"|"volume") {
    const target = { kind,week };
    return {
      "aria-pressed":selection?.week === week && selection.kind === kind,
      onClick:() => pick(target), onDoubleClick:() => show(target),
      onKeyDown:(e:React.KeyboardEvent) => { if (e.key === "Enter") show(target); }
    };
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
    const label = <><span>{p.name}</span> <small>({weekSpan(p)})</small><b>{p.name.slice(0,3)}.</b></>;
    const selected = editor.selected === block.id && (!selection || selection.kind === "edit");
    const startsHere = (season.structure.blocks.find(b => b.id === block.id)?.start ?? block.start) >= season.planned.start;
    const changed = preview?.blocks.find(b => b.id === block.id);
    const period = (phase ? changed?.phases.find(item => item.id === phase.id) : changed) ?? p;
    if (preview && (!period.start || !period.end || period.end < period.start)) return null;
    const numbers = preview ? weeks.filter(w => overlap(w,period)).map(w => w.number) : p.weeks;
    if (!numbers.length) return null;
    const duration = "S" + numbers[0] + (numbers.length > 1 ? " – S" + numbers.at(-1) : "");
    return <div className={styles.span} key={p.id} style={position({ ...period,start:period.start < season.planned.start ? season.planned.start : period.start })}
      data-block={!phase} data-color={tone(block)} data-active={phase ? selection?.phaseId === phase.id : selected && !selection?.phaseId}>
      <WithHint content={hint}>
        {phase ? <button type="button" onClick={() => pick({kind:"edit",blockId:block.id,phaseId:phase.id})}
          onDoubleClick={() => edit(block,phase)} onKeyDown={e => { if (e.key === "Enter") edit(block,phase); }} aria-label={hint}>{label}</button>
          : <button type="button" aria-label={hint} aria-pressed={selected} onClick={() => pick({kind:"edit",blockId:block.id})}
              onDoubleClick={() => edit(block)} onKeyDownCapture={e => { if (e.key === "Enter") edit(block); }}
              data-movable={!editor.locked && startsHere} {...gesture(block,"move")}>
              <span>{p.name}</span><small>({duration})</small><b>{duration}</b>
            </button>}
      </WithHint>
      {!phase && selected && !editor.locked && (["start","end"] as const).map(edge =>
        edge === "start" && !startsHere ? null :
        <button key={edge} type="button" className={styles.handle} data-edge={edge} {...gesture(block,edge)}
          aria-label={(edge === "start" ? "Début" : "Fin") + " de " + block.name + ", flèches gauche et droite"}
          title="Glisser pour ajuster la durée ou utiliser les flèches gauche et droite">Ⅱ</button>)}
    </div>;
  }

  const size = zoom === "Mois" ? 230 : zoom === "Trimestre" ? 78 : 16;
  const width = zoom === "Mois" ? 31 : zoom === "Trimestre" ? 92 : 366;
  const days = (Date.parse(season.planned.end)-Date.parse(season.planned.start))/86400000+1;
  const today = todayAt(season.checkedAt);
  const volumes = new Map(season.volumes.map(v => [v.week,v.volume]));
  const maximum = Math.max(1,...season.volumes.map(v => v.volume ?? 0));
  const eventDays = Array.from(events.keys()).sort();
  const labels = months(season.planned.start,season.planned.end);
  return <section className={styles.timeline} aria-label="Chronologie de la saison">
    <div className={styles.chartHeader}>
      <Calendar/><h2>Vue annuelle</h2>
      <button onClick={track}>{season.planned.days} jours d’entraînement · {season.blocks.length} blocs · {season.meets.length} compétitions</button>
      <div>
        <button disabled={editor.locked || !undo} aria-label="Annuler" title="Annuler" onClick={undo}><Undo2/></button>
        <button disabled={editor.locked || !redo} aria-label="Rétablir" title="Rétablir" onClick={redo}><Redo2/></button>
      </div>
      <div>{["Année","Trimestre","Mois"].map(z => <button key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)}>{z}</button>)}</div>
    </div>
    <div role="status" className={styles.feedback}>{feedback}</div>
    <div data-zoom={zoom} className={styles.scroller} ref={viewport} tabIndex={0} role="region" aria-label="Frise de la saison">
      <div className={styles.axis} style={{ "--weeks": weeks.length, "--minimum": weeks.length * size + "px", "--period": days/width } as React.CSSProperties}>
        <div/><div className={styles.months}>
          {season.planned.start <= today && today <= season.planned.end &&
            <time style={{left:coordinate(today)*100/weeks.length+"%"}}>{date(today,false)}</time>}
          {labels.map((day,i) => {
            const start = i ? day : season.planned.start;
            const end = labels[i+1] ? iso(labels[i+1],-1) : season.planned.end;
            return <span key={day} style={position({ start,end })}>{new Intl.DateTimeFormat("fr-CA",{ month:"short",timeZone:"UTC" }).format(new Date(day))}</span>;
          })}
        </div>
        <strong/><nav data-scale aria-label="Semaines de la saison" onKeyDown={e => {
          const el = e.target as HTMLElement;
          const next = e.key === "ArrowLeft" ? el.previousElementSibling : e.key === "ArrowRight" ? el.nextElementSibling : null;
          if (next instanceof HTMLElement) { e.preventDefault(); next.focus(); }
        }}>
          {weeks.map(w => <button key={w.start} {...choose(w.start,"week")} title={date(w.start) + " – " + date(w.end)}
            style={position(w)} data-tick={true}
            data-week={w.number} aria-label={"Semaine " + w.number + " · " + date(w.start) + " – " + date(w.end)}>
            <span>S{w.number}</span></button>)}
        </nav>
        <strong>Compétitions</strong><div className={styles.markers}>
          {eventDays.map((day,i) => <span key={day} className={styles.cell}
            data-cluster={zoom === "Année" && [eventDays[i-1],eventDays[i+1]].some(other =>
              other && Math.abs(Date.parse(day)-Date.parse(other)) < 25*86400000)}
            data-end={coordinate(day)/weeks.length > .89} style={{ left:coordinate(day)*100/weeks.length + "%" }}>
            <Mark pick={pick} show={show} selection={selection} events={events.get(day)!}/>
          </span>)}
          {!season.meets.length && <small>Aucune compétition associée</small>}
        </div>
        <strong>Blocs</strong><div className={styles.lane} data-blocks>
          {visible.length ? visible.map(b => bar(b)) : <em>Aucun bloc défini</em>}
        </div>
        <strong>Sous-phases</strong><div className={styles.lane}>
          {visible.length ? visible.map(b => <Fragment key={b.id}>
            {b.phases.map(p => bar(b,p))}
            {gaps(b,b.phases).map(g => <button key={g.start} type="button" className={styles.unset}
              style={position(g)} title={range(g)} onClick={() => show({kind:"edit",blockId:b.id,phaseId:crypto.randomUUID(),start:g.start,end:g.end,add:true})}
              aria-label={"Définir les sous-phases de " + b.name + " · " + range(g)}>À définir</button>)}
          </Fragment>) : <em>À définir</em>}
        </div>
        <strong>Volume prévu</strong><div className={styles.volume}>
          {weeks.map(w => {
            const value = volumes.get(w.start);
            const hint = "S" + w.number + " · " + (value == null ? "Volume non défini" : value + " plongeons prévus");
            return <button key={w.start} style={position(w)} {...choose(w.start,"volume")} title={hint} aria-label={hint}>
              {value != null && <span style={{ height:Math.max(2,Math.round(36*value/maximum)) }}/>}
            </button>;
          })}
          {season.volumes.every(v => v.volume == null) && <small style={{ pointerEvents:"none" }}>Volume hebdomadaire à définir</small>}
        </div>
      </div>
    </div>
    <div className={styles.legend}>
      {["Préparation","Secondaire","Principale"].map((s,i) => <span key={s}><i data-priority={"CBA"[i]}><span>{"CBA"[i]}</span></i>{s}</span>)}
      <span>Dates de compétition fixes</span>
    </div>
  </section>;
}
