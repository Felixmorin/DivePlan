import { Fragment, useEffect, useRef, useState, type PointerEvent, type CSSProperties } from "react";
import { ArrowLeftToLine, ArrowRightToLine, Copy, Layers, Merge, MousePointer2, Pencil, Plus, Scissors, Trash2 } from "lucide-react";
import { iso, type Structure } from "@/app/coach/planification/configuration/periods";
import { adjacent, adjust, freeRanges, items, labels, lengthOf, move, relocate, replace, type Item, type Lane, type Level } from "@/lib/annual-plan/timeline";
import { inside, overlap, type Period } from "@/lib/annual-plan/season";
import { checkStructure } from "@/lib/annual-plan/structure";
import { date, range } from "./season-format";
import type { View } from "./season-timeline";
import type { Editor } from "./season-inspector";
import { TimelinePanel, duration, type Choice, type Action } from "./timeline-panel";
import css from "./timeline-editor.module.css";
import chart from "./season-dashboard.module.css";

type Tool = "select"|"split"|"bulk";
type Edge = "move"|"start"|"end"|"create";
type Drag = {origin:number; first:string; row:HTMLElement};
type Hint = { level:Level; text:string; day:string; draft?:Structure; selection?:Period; error?:string; x:number; y:number };
type Props = { editing:boolean; view:View; editor:Editor; zoom:string; position:(p:Period)=>CSSProperties; undo?:()=>void; redo?:()=>void; details:(b:string,p?:string)=>void };

export function useTimelineTools({editing,view,editor,zoom,position,undo,redo,details}:Props) {
  const { season,state } = view;
  const s = season.structure;
  const visible = season.planned;
  const [tool,setTool] = useState<Tool>("select");
  const [choice,setChoice] = useState<Choice | undefined>(() => {
    const item = s.blocks.find(b => b.id === editor.selected);
    if (editing && item) return {level:"block",action:"select",item,dates:item};
  });
  const [hint,setHint] = useState<Hint>();
  const drag = useRef<Drag | null>(null);
  const [menu,setMenu] = useState(false);
  const active = choice?.item;
  const step = zoom === "Mois" ? 1 : 7;
  const previous = useRef<number | undefined>(undefined);
  function cancel() {
    drag.current = null;
    previous.current = undefined;
    setHint(undefined);
    setChoice(undefined);
    setTool("select");
  }
  useEffect(() => {
    if (!editing) return;
    function key(e:KeyboardEvent) {
      if (e.key === "Escape") { cancel(); return; }
      if (editor.locked || (e.target instanceof HTMLElement && e.target.closest("input,select,textarea,[contenteditable=true]"))) return;
      if (e.key === "Delete" && choice?.action === "select" && choice.item && !choice.item.phases?.length) {
        e.preventDefault();
        setChoice({...choice,action:"delete",x:undefined});
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        cancel();
        if (e.shiftKey) redo?.();
        else undo?.();
      }
    }
    function outside(e:Event) {
      if (e.target instanceof Element && !e.target.closest("[data-timeline-editor]")) cancel();
    }
    window.addEventListener("keydown",key);
    window.addEventListener("pointerdown",outside);
    window.addEventListener("blur",cancelDrag);
    function cancelDrag() { drag.current = null; setHint(undefined); }
    return () => {
      window.removeEventListener("keydown",key);
      window.removeEventListener("pointerdown",outside);
      window.removeEventListener("blur",cancelDrag);
    };
  },[editing,editor.locked,choice,undo,redo]);

  function open(c:Choice) {
    setHint(undefined);
    setMenu(false);
    setChoice(c);
    if (c.level === "block" && c.item && c.item.id !== editor.selected) editor.select(c.item.id);
    if (c.parent && c.parent !== editor.selected) editor.select(c.parent);
    setTool(c.action === "bulk" ? "bulk" : "select");
  }
  function quick(level:Level,bulk=false) {
    const parents = level === "phase" ? s.blocks.filter(b => b.end >= visible.start).sort((a,b) => Number(b.id === editor.selected)-Number(a.id === editor.selected)).map(b => b.id) : [undefined];
    if (!parents.length) return editor.warn("Créez un bloc avant d’ajouter une phase.");
    for (const parent of parents) {
      const lane = {level,parent};
      const gap = freeRanges(s,lane,visible)[0];
      if (gap) {
        const rect = document.querySelector('[data-lane="'+level+'"]')?.getBoundingClientRect();
        return open({...lane,dates:gap,action:bulk ? "bulk" : "add",x:rect?.left,y:rect?.bottom});
      }
    }
    const lane = {level,parent:parents[0]};
    if (bulk) return open({...lane,action:"bulk",dates:visible});
    const item = items(s,lane).find(p => p.start >= visible.start && lengthOf(p)>1);
    if (!item) return editor.warn("Aucun espace disponible. Fusionnez deux voisins.");
    editor.warn("Plage occupée. Divisez cet élément pour libérer une place.");
    open({...lane,item,dates:{start:iso(item.start,Math.floor(lengthOf(item)/2)),end:item.end},action:"split"});
  }
  const header = <div className={css.tools} data-timeline-editor="">
    <button aria-pressed={tool === "select"} onClick={cancel}><MousePointer2/>Sélection</button>
    <button aria-pressed={tool === "split"} onClick={() => {cancel();setTool("split");}}><Scissors/>Diviser</button>
    <button aria-pressed={tool === "bulk"} onClick={() => quick(choice?.level ?? "block",true)}><Layers/>Créer en masse</button>
  </div>;

  function dayAt(row:HTMLElement,x:number) {
    const rect = row.getBoundingClientRect();
    const offset = Math.max(0,Math.min(lengthOf(visible)-1,Math.floor((x-rect.left)*lengthOf(visible)/rect.width)));
    return iso(visible.start,offset);
  }
  function snap(day:string) {
    return step === 1 ? {start:day,end:day} : state.weeks.find(w => inside(day,w)) ?? {start:day,end:day};
  }
  function handlers(lane:Lane,edge:Edge,item?:Item,gap?:Period) {
    const rows = items(s,lane);
    function preview(d:Drag,x:number,y:number):Hint {
      const day = dayAt(d.row,x);
      const point = {x,y,day,level:lane.level};
      if (!item && gap) {
        const clipped = day < gap.start ? gap.start : day > gap.end ? gap.end : day;
        const a = snap(d.first < clipped ? d.first : clipped);
        const b = snap(d.first < clipped ? clipped : d.first);
        const selection = {start:a.start < gap.start ? gap.start : a.start,end:b.end > gap.end ? gap.end : b.end};
        return {...point,day:selection.start,selection,text:range(selection)+" · "+duration(selection)};
      }
      if (!item) throw Error("Élément manquant.");
      if (tool === "split") {
        const boundary = snap(day);
        const cut = boundary.start <= item.start && boundary.end >= item.end ? day : boundary.start;
        if (cut <= item.start || cut > item.end) return {...point,text:"Choisissez une séparation intérieure.",error:"Date invalide."};
        return {...point,day:cut,text:date(cut)+" · "+duration({start:item.start,end:iso(cut,-1)})+" / "+duration({start:cut,end:item.end})};
      }
      const offset = Math.round((x-d.origin)*lengthOf(visible)/d.row.getBoundingClientRect().width/step)*step;
      if (!offset) return {...point,text:""};
      const dates = {...item,[edge]:iso(edge === "start" ? item.start : item.end,offset)};
      const draft = edge === "move" ? relocate(s,lane,item,offset) : replace(s,lane,adjust(rows,item,dates,"neighbor"));
      const proposed = items(draft,lane);
      const target = proposed.find(p => p.id === item.id)!;
      const guide = edge === "end" ? iso(target.end,1) : target.start;
      try {
        checkStructure(season,draft,state.weeks);
        const changed = proposed.filter(p => {
          const original = rows.find(r => r.id === p.id);
          return original?.start !== p.start || original?.end !== p.end;
        });
        return {...point,day:guide,draft,text:range(target,false)+" · "+changed.map(p => p.name+" · "+duration(p)).join(" / ")};
      } catch (e) {
        return {...point,day:guide,error:(e as Error).message,text:(e as Error).message};
      }
    }
    function context(x:number,y:number) {
      if (!item) return;
      const cut = iso(item.start,Math.floor(lengthOf(item)/2));
      open({...lane,item,dates:tool === "split" ? {start:cut,end:item.end} : item,action:tool === "split" ? "split" : "select",x,y});
      if (tool !== "split") setMenu(true);
    }
    return {
      onPointerDown(e:PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button || editor.locked) return;
        const row = e.currentTarget.closest<HTMLElement>("[data-lane]")!;
        e.currentTarget.setPointerCapture(e.pointerId);
        setChoice(undefined);
        setMenu(false);
        const d = {row,origin:e.clientX,first:dayAt(row,e.clientX)};
        drag.current = d;
        previous.current = undefined;
        setHint(preview(d,e.clientX,e.clientY));
      },
      onPointerMove(e:PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (d && e.currentTarget.hasPointerCapture(e.pointerId)) {
          const unit = d.row.getBoundingClientRect().width/lengthOf(visible);
          const tick = item && tool !== "split" ? Math.round((e.clientX-d.origin)/unit/step) : Math.floor(e.clientX/unit);
          if (tick === previous.current) return;
          previous.current = tick;
          setHint(preview(d,e.clientX,e.clientY));
        }
        else if (!d && item && tool === "split") {
          const row = e.currentTarget.closest<HTMLElement>("[data-lane]")!;
          setHint(preview({row,origin:e.clientX,first:item.start},e.clientX,e.clientY));
        }
      },
      onPointerLeave() { if (!drag.current && tool === "split") setHint(undefined); },
      onPointerUp(e:PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (!d || editor.locked || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const result = preview(d,e.clientX,e.clientY);
        drag.current = null;
        setHint(undefined);
        const anchor = {x:e.clientX,y:e.clientY};
        if (result.error) {
          if (item && (edge === "start" || edge === "end") && tool !== "split") {
            return open({...lane,item,dates:item,action:"dates"});
          }
          return editor.warn(result.error);
        }
        if (result.selection) {
          const click = Math.abs(e.clientX-d.origin)<3;
          return open({...lane,...anchor,action:tool === "bulk" ? "bulk" : "add",dates:click && gap ? gap : result.selection});
        }
        if (!item) return;
        if (tool === "split") return open({...lane,...anchor,item,dates:{start:result.day,end:item.end},action:"split"});
        if (result.draft) {
          const target = items(result.draft,lane).find(p => p.id === item.id)!;
          if (edge !== "move") return open({...lane,item,dates:target,action:"dates"});
          return editor.commit(result.draft,lane.parent ?? (lane.level === "block" ? item.id : undefined));
        }
        open({...lane,...anchor,item,action:"select",dates:item});
      },
      onLostPointerCapture() { if (drag.current) cancel(); },
      onPointerCancel:cancel,
      onDragStart(e:React.DragEvent) { e.preventDefault(); },
      onContextMenu(e:React.MouseEvent<HTMLButtonElement>) {
        e.preventDefault();
        if (editor.locked) return;
        drag.current = null;
        context(e.clientX,e.clientY);
      },
      onClick(e:React.MouseEvent<HTMLButtonElement>) {
        if (e.detail || editor.locked) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (!item && gap) open({...lane,action:tool === "bulk" ? "bulk" : "add",dates:gap,x:rect.left,y:rect.bottom});
        else context(rect.left+rect.width/2,rect.bottom);
      },
      onKeyDown(e:React.KeyboardEvent<HTMLButtonElement>) {
        if (editor.locked || !item || !["ArrowLeft","ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        const offset = (e.key === "ArrowLeft" ? -1 : 1)*step;
        const dates = move(item,offset);
        open({...lane,item,action:"dates",dates:edge === "move" ? dates : {...item,[edge]:edge === "start" ? dates.start : dates.end}});
      }
    };
  }
  const lanes = (level:Level):Lane[] => level === "phase" ? s.blocks.filter(b => overlap(b,visible)).map(b => ({level,parent:b.id})) : [{level}];
  const rows = editing && (Object.keys(labels) as Level[]).map(level => <Fragment key={level}>
    <strong>{labels[level]}s<button className={css.plus} aria-label={"Ajouter · "+labels[level]} onClick={() => quick(level)}><Plus/></button></strong>
    <div data-lane={level} data-splitting={tool === "split"} className={chart[level === "period" ? "periods" : level === "phase" ? "phases" : "blocks"]}>
      {lanes(level).map(lane => <Fragment key={lane.parent ?? level}>
        {freeRanges(s,lane,visible).map(g => <button key={"gap"+g.start} className={css.gap} title={range(g)} style={position(g)}
          aria-label={"Ajouter · "+labels[level]+" · "+range(g)} {...handlers(lane,"create",undefined,g)}><span>+ {labels[level]}</span><small> · {range(g,false)}</small></button>)}
        {items(s,lane).filter(p => overlap(p,visible)).map(p => {
          const current = hint?.draft ? items(hint.draft,lane).find(r => r.id === p.id) ?? p : p;
          const selected = active?.id === p.id && choice?.level === level;
          const neighbor = items(s,lane).some(r => adjacent(p,r));
          return <div className={css.item} data-selected={selected} key={p.id} style={position(current)} title={p.name+" · "+range(current)}>
            <button className={css.body} data-type={p.type ?? p.name} aria-pressed={selected} aria-label={p.name+" · "+range(p)} {...handlers(lane,"move",p)}>
              <span className={css.caption}>
                {level === "block" && <b>{p.name.match(/^M\d+\b/i)?.[0] ?? "M"+(s.blocks.indexOf(p as typeof s.blocks[number])+1)}</b>}
                <span>{level === "block" ? p.name.replace(/^M\d+\s*[·:–—-]?\s*/i,"") : p.name}</span>
                {level === "period" && <small>({duration(current)})</small>}
              </span>
            </button>
            {tool !== "split" && (["start","end"] as const).map(edge =>
              edge === "start" && p.start < visible.start ? null : <button key={edge} className={css.handle} data-edge={edge} data-shared={edge === "end" && neighbor}
                aria-label={(edge === "end" ? "Fin de " : "Début de ")+p.name} {...handlers(lane,edge,p)}>↔</button>)}
          </div>;
        })}
      </Fragment>)}
      {hint && hint.level === level && <i className={css.guide} style={{left:position({start:hint.day,end:hint.day}).left}}/>}
      {hint?.selection && hint.level === level && <i className={css.selection} style={position(hint.selection)}/>}
    </div>
  </Fragment>);
  let toolbar;
  if (active && choice.action === "select" && choice.x != null) {
    const lane = items(s,choice);
    const available = freeRanges(s,choice,visible);
    const gap = available.find(g => lengthOf(g)>=lengthOf(active));
    const split = lengthOf(active)>1 && active.start >= visible.start;
    const middle = iso(active.start,Math.floor(lengthOf(active)/2));
    const actions = (action:Action,title:string,Icon:typeof Pencil,dates:Period=active) =>
      <button key={action} data-destructive={action === "delete"} title={title} aria-label={title} onClick={() => {
        setMenu(false);
        open({...choice,action,dates});
      }}><Icon/>{action !== "delete" && title}</button>;
    toolbar = <div data-timeline-editor="" className={css.context} role="group" aria-label="Actions de la sélection"
      style={{left:Math.max(6,Math.min(window.innerWidth-(menu ? 680 : 490),choice.x-220)),top:Math.max(6,Math.min(window.innerHeight-(menu ? 100 : 64),(choice.y ?? 0)+16))}}>
      {active.start >= visible.start && actions("edit","Modifier",Pencil)}
      {split && actions("split","Diviser",Scissors,{start:middle,end:active.end})}
      {active.start >= visible.start && lane.some(p => p.start >= visible.start && (adjacent(active,p) || adjacent(p,active))) && actions("merge","Fusionner",Merge)}
      {gap && actions("copy","Dupliquer",Copy,gap)}
      {menu && split && actions("before","Insérer avant",ArrowLeftToLine,{start:active.start,end:iso(middle,-1)})}
      {menu && split && actions("after","Insérer après",ArrowRightToLine,{start:middle,end:active.end})}
      {active.start >= visible.start && !active.phases?.length && !season.goals.some(g => g.blockId === active.id) && actions("delete","Supprimer",Trash2)}
    </div>;
  }
  const panel = choice && <div data-timeline-editor="" inert={editor.locked}><TimelinePanel key={[choice.action,choice.level,choice.item?.id,choice.dates.start,choice.parent].join("-")}
    choice={choice} view={view} open={open} close={cancel} details={details} apply={(next,id) => editor.commit(next,id)}/></div>;
  return { header,rows,toolbar,panel,hint };
}
