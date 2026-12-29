"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Dumbbell, Info, MapPin, Trophy, Waves } from "lucide-react";
import { inside, overlap, type Period, type Season, type Summary, type Week } from "@/lib/annual-plan/season";
import { date, number, values } from "./season-format";
import css from "./planning-element-tooltip.module.css";

type Details = Period & {
  type: string;
  name: string;
  weeks?: number[];
  parent?: string;
  objective?: string;
  load?: Summary;
  sessions?: number | null;
  hours?: number | null;
  competitions?: number;
  partial?: boolean;
  location?: string | null;
  priority?: string;
  extra?: ReactNode;
};

export function weekDetails(season: Season, week: Week): Details {
  const row = season.weekly.find(w => w.number === week.number);
  const key = row?.key ?? week.start;
  const blocks = season.blocks.filter(b => overlap(b,row ?? week));
  return {
    start:row?.start ?? week.start, end:week.end, type:"Semaine", name:"Semaine " + week.number,
    parent:blocks.map(b => b.name).join(" · "),
    objective:season.volumeTargets.find(t => t.week === key)?.objective ||
      season.goals.find(g => g.week === key && g.status !== "CANCELLED")?.title,
    sessions:row?.current.sessions, hours:row?.current.hours,
    partial:row?.current.sessions == null || row.current.hours == null,
    competitions:season.meets.filter(m => m.type !== "CAMP" && inside(m.date,row ?? week)).length
  };
}

function dates({ start, end }: Period) {
  if (start === end) return date(start);
  const sameYear = start.slice(0,4) === end.slice(0,4);
  const first = date(start,!sameYear);
  return (start.slice(0,7) === end.slice(0,7) ? first.split(" ")[0] : first) + " – " + date(end);
}

function Content({ data }: { data: Details }) {
  const { type, name, weeks, parent, objective, load, sessions, hours, competitions, partial, location, priority, extra } = data;
  const count = weeks?.length;
  const metrics = load && values(load);
  function sessionsLabel(count:string | number) {
    return typeof count === "number" ? count + (count > 1 ? " séances" : " séance") : count;
  }
  return <>
    <div className={css.kind}><i/>{type}</div>
    <div className={css.name}>{name}</div>
    <div className={css.line}><CalendarDays/>{dates(data)}
      {!!count && <span className={css.badge}>{count} sem. · S{weeks[0]}{count > 1 && "–"+weeks.at(-1)}</span>}
    </div>
    <div className={css.body}>
      {parent && <div className={css.field}>Bloc <span>{parent}</span></div>}
      {objective && <div className={css.field}>Objectif <span>{objective}</span></div>}
      {(location || priority) && <div className={css.line}>
        {location && <><MapPin/>{location}</>}
        {priority && <span className={css.priority}>Priorité {priority}</span>}
      </div>}
      {metrics && <div className={css.columns}>
        <div><Waves/>Eau <span>{sessionsLabel(metrics[1])}</span></div>
        <div><Dumbbell/>S&C <span>{sessionsLabel(metrics[2])}</span></div>
      </div>}
      {(sessions != null || hours != null) && <div className={css.line}>
        {sessions != null && sessionsLabel(sessions) + (sessions > 1 ? " prévues" : " prévue")}
        {hours != null && <>{sessions != null && " · "}{number.format(hours)} h</>}
      </div>}
      {extra}
    </div>
    {(partial || competitions != null) && <div className={css.footer}>
      {partial && <div><Info/>Données partielles</div>}
      {competitions != null && <div><Trophy/>{competitions === 0 ? "Aucune compétition" : competitions + " compétition" + (competitions > 1 ? "s" : "")}</div>}
    </div>}
  </>;
}

type Active = { anchor: HTMLElement; data: Details };

export function PlanningElementTooltip({ anchor, data, id }: Active & { id:string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const rect = anchor.getBoundingClientRect();
    const viewport = document.documentElement;
    tip.style.removeProperty("--room");
    const roomAbove = rect.top - 18;
    const roomBelow = viewport.clientHeight - rect.bottom - 18;
    tip.toggleAttribute("data-compact", tip.offsetHeight > Math.max(roomAbove,roomBelow));
    const above = roomAbove >= tip.offsetHeight || roomAbove >= roomBelow;
    const center = Math.max(0,Math.min(viewport.clientWidth, rect.left + rect.width / 2));
    const left = Math.max(8,Math.min(center - tip.offsetWidth / 2, viewport.clientWidth - tip.offsetWidth - 8));
    tip.dataset.side = above ? "top" : "bottom";
    tip.style.left = left + "px";
    tip.style.top = (above ? rect.top - 10 : rect.bottom + 10) + "px";
    tip.style.setProperty("--arrow", Math.max(16,Math.min(tip.offsetWidth-16,center-left)) + "px");
    tip.style.setProperty("--room", Math.max(0,above ? roomAbove : roomBelow) + "px");
    const marker = anchor.querySelector("i[data-rank]") ?? anchor;
    const style = getComputedStyle(marker);
    const background = style.backgroundColor;
    tip.style.setProperty("--dot", style.getPropertyValue("--dot") ||
      (background === "rgba(0, 0, 0, 0)" ? style.color : background));
    tip.style.fontFamily = style.fontFamily;
  }, [anchor,data]);
  return createPortal(<div ref={ref} id={id} role="tooltip" className={css.tip}>
    <div className={css.card}><Content data={data}/></div>
  </div>, document.body);
}

export function usePlanningTooltip() {
  const id = useId();
  const [active,setActive] = useState<Active>();
  const timer = useRef<number | undefined>(undefined);
  const pointerFocus = useRef(false);
  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    setActive(undefined);
  },[]);
  useEffect(() => {
    function press() {
      pointerFocus.current = true;
      dismiss();
    }
    function keyboard(e:KeyboardEvent) {
      pointerFocus.current = false;
      if (["Escape","ArrowLeft","ArrowRight"].includes(e.key)) dismiss();
    }
    window.addEventListener("keydown",keyboard,true);
    window.addEventListener("pointerdown",press,true);
    window.addEventListener("scroll",dismiss,true);
    window.addEventListener("resize",dismiss);
    window.addEventListener("blur",dismiss);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("keydown",keyboard,true);
      window.removeEventListener("pointerdown",press,true);
      window.removeEventListener("scroll",dismiss,true);
      window.removeEventListener("resize",dismiss);
      window.removeEventListener("blur",dismiss);
    };
  },[dismiss]);

  function trigger(key:string, details:()=>Details) {
    function open(anchor:HTMLElement) {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (anchor.isConnected) setActive({ anchor,data:details() });
      },200);
    }
    function close() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(dismiss,100);
    }
    return {
      "data-planning-key":key,
      "aria-describedby":active?.anchor.dataset.planningKey === key ? id : undefined,
      onPointerEnter(e:React.PointerEvent<HTMLElement>) {
        if (e.pointerType !== "touch" && !e.buttons) open(e.currentTarget);
      },
      onPointerLeave:close,
      onFocus(e:React.FocusEvent<HTMLElement>) {
        if (!pointerFocus.current && e.currentTarget.matches(":focus-visible")) open(e.currentTarget);
      },
      onBlur:close
    };
  }
  return { trigger, tooltip:active && <PlanningElementTooltip {...active} id={id}/> };
}
