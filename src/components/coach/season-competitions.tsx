import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { Meet, Season } from "@/lib/annual-plan/season";
import { date, meetDescription, range } from "./season-format";
import css from "./season-competitions.module.css";

// The calendar also contains competitions without a recorded level.
const types = {
  SIMULATION: { label:"Simulation", short:"SIM.", color:"#64748B" },
  REGIONAL: { label:"Régionale", short:"RÉG.", color:"#0D9488" },
  ESPOIR: { label:"Espoir", short:"ESP.", color:"#2563EB" },
  PROVINCIAL: { label:"Provinciale", short:"PROV.", color:"#7C3AED" },
  NATIONAL: { label:"Nationale", short:"NAT.", color:"#B45309" },
  INTERNATIONAL: { label:"Internationale", short:"INT.", color:"#BE185D" }
};
const generic = { label:"Compétition", short:"COMP.", color:"var(--muted,#51647b)" };

function presentation(meet: Meet) {
  const key = meet.type?.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/ALE$/, "AL");
  return key && Object.hasOwn(types,key) ? types[key as keyof typeof types] : generic;
}

function dates(meet: Meet) {
  if (!meet.end || meet.end === meet.date) return date(meet.date,false);
  const sameMonth = meet.end.slice(0,7) === meet.date.slice(0,7);
  return (sameMonth ? Number(meet.date.slice(-2)) : date(meet.date,false)) + " – " + date(meet.end,false);
}

function Heading({ meet, compact = false }: { meet:Meet; compact?:boolean }) {
  const type = presentation(meet);
  return <span className={css.heading}>
    <span>{type.label}</span>
    {compact && <span className={css.short}>{type.short}</span>}
    <b data-priority={meet.priority}>{meet.priority ?? "?"}</b>
  </span>;
}

type Props = {
  meets: Meet[];
  coordinate: (day:string) => number;
  viewport: RefObject<HTMLDivElement | null>;
  goals: Season["goals"];
  select: (meet:Meet) => void;
};

function positions({ meets, coordinate }: Props, width:number) {
  const groups: { start:number; items:Meet[] }[] = [];
  for (const meet of [...meets].sort((a,b) => a.date.localeCompare(b.date))) {
    const start = coordinate(meet.date);
    const previous = groups.at(-1);
    // Reserve one 16 px marker and the 6 px gap before the next date.
    if (previous && (start - previous.start) * width < 22) previous.items.push(meet);
    else groups.push({ start, items:[meet] });
  }
  return groups.map(({ start, items }, index) => {
    const next = groups[index+1]?.start ?? 1;
    const room = (next-start)*width - 6;
    const marker = items.length > 1 || room < 48;
    return { items, marker, style:{ left:start*100+"%", width:marker ? 16 : Math.min(260,room) } };
  });
}

type Open = {
  visible:boolean;
  anchor:HTMLButtonElement;
  key:string;
  left:number;
  reverse:boolean;
  width:number;
};

export function CompetitionRow(props: Props) {
  const { viewport, goals, select } = props;
  const lane = useRef<HTMLDivElement>(null);
  const [width,setWidth] = useState(0);
  const [active,setActive] = useState<Open | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const cancel = useCallback(() => window.clearTimeout(timer.current),[]);
  const close = useCallback(() => {
    cancel();
    setActive(current => current && current.visible ? {...current,visible:false} : current);
  },[cancel]);

  function open(anchor:HTMLButtonElement) {
    cancel();
    const key = anchor.dataset.key!;
    if (key === "legend") {
      setActive({visible:true,key,anchor,reverse:false,width:0,left:0});
      return;
    }
    const track = viewport.current!;
    const rect = anchor.getBoundingClientRect();
    const bounds = track.getBoundingClientRect();
    const left = Math.max(0,bounds.left);
    const right = Math.min(document.documentElement.clientWidth,bounds.right);
    const markerRight = anchor.querySelector("i")!.getBoundingClientRect().right;
    const reverse = right - rect.left < 260 && markerRight - left > right - rect.left;
    const available = reverse ? markerRight - left : right - rect.left;
    const size = Math.min(260,right-left,Math.max(180,available));
    const x = Math.max(left,Math.min(right-size,reverse ? markerRight-size : rect.left));
    setActive({ visible:true, key, anchor, reverse, width:size, left:x - lane.current!.getBoundingClientRect().left });
  }

  const scroll = useEffectEvent(() => {
    const focus = document.activeElement;
    // Keyboard focus may cause the viewport to scroll after the first measurement.
    if (active?.visible && focus === active.anchor && focus.matches(":focus-visible") && active.key !== "legend") {
      const rect = active.anchor.getBoundingClientRect();
      const track = viewport.current!.getBoundingClientRect();
      if (rect.left >= track.left && rect.left < track.right) {
        open(active.anchor);
        return;
      }
    }
    close();
  });

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry.contentRect.width);
      close();
    });
    observer.observe(lane.current!);
    const track = viewport.current!;
    track.addEventListener("scroll",scroll);
    window.addEventListener("resize",close);
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll",scroll);
      window.removeEventListener("resize",close);
      cancel();
    };
  },[viewport,close,cancel]);

  useEffect(() => {
    if (!active?.visible) return;
    const anchor = active.anchor;
    const wrapper = anchor.parentElement;
    function outside(event:Event) {
      if (!wrapper?.contains(event.target as Node)) close();
    }
    function escape(event:KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (wrapper?.contains(document.activeElement)) anchor.focus({preventScroll:true});
      close();
    }
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    document.addEventListener("keydown",escape);
    return () => {
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("focusin",outside);
      document.removeEventListener("keydown",escape);
    };
  },[active,close]);

  const trigger = {
    onPointerEnter(e:React.PointerEvent<HTMLButtonElement>) {
      if (e.pointerType === "touch") return;
      cancel();
      const anchor = e.currentTarget;
      timer.current = window.setTimeout(() => open(anchor),100);
    },
    onFocus(e:React.FocusEvent<HTMLButtonElement>) {
      if (!e.currentTarget.matches(":focus-visible")) return;
      const anchor = e.currentTarget;
      if (anchor.dataset.key !== "legend") anchor.scrollIntoView({block:"nearest",inline:"nearest"});
      open(anchor);
    }
  };
  const expanded = (key:string) => !!active?.visible && active.key === key;
  function leave() {
    cancel();
    timer.current = window.setTimeout(close,40);
  }
  function choose(meet:Meet) {
    close();
    select(meet);
  }

  return <>
    <strong className={css.label} onPointerLeave={leave}>
      <button type="button" {...trigger} data-key="legend" aria-expanded={expanded("legend")}
        onClick={e => open(e.currentTarget)}>Compétitions</button>
      <span className={css.legend} onPointerEnter={cancel}>
        {Object.values(types).map(type => <span key={type.label} style={{color:type.color}}>{type.label}</span>)}
        {props.meets.some(m => presentation(m) === generic) && <small>Compétition · niveau non précisé</small>}
      </span>
    </strong>
    <div ref={lane} className={css.lane}>
      {!props.meets.length && <em>Aucune compétition assignée</em>}
      {width > 0 && positions(props,width).map(({items,marker,style}) => {
        const first = items[0];
        const key = "meet-" + (first.id ?? first.date);
        const group = items.length > 1;
        const objective = (meet:Meet) => meet.id && goals.find(g =>
          g.competitionId === meet.id && g.status !== "CANCELLED")?.title;
        return <div key={key} onPointerLeave={leave}>
          <button type="button" {...trigger} data-key={key} aria-expanded={expanded(key)} className={css.event} data-marker={marker}
            style={{...style,color:group ? generic.color : presentation(first).color}}
            aria-label={group ? items.length+" compétitions · "+items.map(meetDescription).join(", ") :
              [presentation(first).label,meetDescription(first),objective(first)].filter(Boolean).join(" · ")}
            onClick={e => {
              const touch = "pointerType" in e.nativeEvent && e.nativeEvent.pointerType === "touch";
              if (group || touch) open(e.currentTarget);
              else choose(first);
            }}>
            <i><span>{marker && (group ? items.length : first.priority ?? "?")}</span></i>
            {!marker && <span className={css.copy}>
              <Heading meet={first} compact/>
              <span className={css.title}>{first.title}</span>
              <small data-range={!!first.end && first.end !== first.date}>{dates(first)}</small>
            </span>}
          </button>
          {active?.key === key && <div className={css.panel} style={{left:active.left,width:active.width}} onPointerEnter={cancel}
            data-reverse={active.reverse} data-open={active.visible} inert={!active.visible}
            onTransitionEnd={e => {
              if (e.propertyName === "opacity" && !active.visible) setActive(null);
            }}>
            {items.map(meet => {
              const goal = objective(meet);
              return <button type="button" key={meet.id ?? meet.date+meet.title}
                style={{color:presentation(meet).color}} onClick={() => choose(meet)} tabIndex={group ? 0 : -1}
                aria-label={[presentation(meet).label,meetDescription(meet),goal].filter(Boolean).join(" · ")}>
                <Heading meet={meet}/>
                <span className={css.title}>{meet.title}</span>
                <small>{range({start:meet.date,end:meet.end || meet.date})}</small>
                {meet.location && <small>{meet.location}</small>}
                {goal && <small>Objectif · {goal}</small>}
              </button>;
            })}
          </div>}
        </div>;
      })}
    </div>
  </>;
}
