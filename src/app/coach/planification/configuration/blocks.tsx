import { flushSync } from "react-dom";
import { useState } from "react";
import { ChevronRight, Copy, Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { PlanDatePicker, dateLabel } from "./dates";
import { copyBlocks, days, gaps, type Block, type Phase, type Structure } from "./periods";

export function BlockTimeline({ structure, open }: { structure: Structure; open: (id: string) => void }) {
  const total = days(structure.start, structure.end);
  const missing = gaps(structure, structure.blocks);
  if (total < 1) return null;
  return <>
    <div className="track" aria-label="Répartition des blocs">
      {structure.blocks.map((block, index) => {
        const label = String(index + 1).padStart(2, "0") + "  " + (block.name || "Nouveau bloc");
        return <button key={block.id} type="button" title={label + " · " + block.start + " – " + block.end}
          style={{ left: (days(structure.start, block.start) - 1) / total * 100 + "%",
            width: Math.max(0, days(block.start, block.end)) / total * 100 + "%" }}
          onClick={() => open(block.id)}>{label}</button>;
      })}
    </div>
    {!!missing.length && <p className="hint">Périodes non couvertes · {missing.map(p =>
      dateLabel(p.start) + " – " + dateLabel(p.end)).join(" · ")}</p>}
  </>;
}

function PeriodFields({ value, change, phase = false, focus = false, parent }: {
  value: Phase; change: (next: Phase) => void; phase?: boolean; focus?: boolean; parent: Phase | Structure;
}) {
  const invalid = value.start < parent.start || value.end > parent.end || value.end < value.start;
  return <div className="periodFields">
    <label className="field">{phase ? "Nom de la phase" : "Nom du bloc"}
      <input autoFocus={focus} required maxLength={200} list={"types-" + value.id} value={value.name} aria-invalid={!value.name.trim()}
        onChange={e => change({ ...value, name: e.target.value })}/>
    </label>
    <PlanDatePicker label="Début" value={value.start} fallback={parent.start} invalid={invalid}
      change={start => change({ ...value, start })}/>
    <PlanDatePicker label="Fin" value={value.end} fallback={parent.end} invalid={invalid}
      change={end => change({ ...value, end })}/>
  </div>;
}

type Edit = { blockId: string; phase: Phase };
export type Removal = { block: Block; index: number; phase?: Phase };

export function Blocks({ timeline, structure, change, expanded, expand, locked, review = false, remove, edit, setEdit, embedded = false }: {
  structure: Structure; timeline?: React.ReactNode; change: (blocks: Block[]) => void; expanded: string; expand: (id: string) => void;
  locked: boolean; review?: boolean; embedded?: boolean; remove: (item: Removal) => void; edit?: Edit; setEdit: (edit?: Edit) => void;
}) {
  const { blocks } = structure;
  const [focus, setFocus] = useState("");
  function discard(row: Element | null, item: Removal) {
    if (!(row instanceof HTMLElement) || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      remove(item);
      return;
    }
    row.style.viewTransitionName = "annual-removed";
    document.startViewTransition(() => flushSync(() => remove(item)));
  }
  function show(id: string, editing = false) {
    expand(id);
    setFocus(editing ? id : "");
    requestAnimationFrame(() => {
      const panel = document.getElementById("block-" + id);
      panel?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      panel?.querySelector<HTMLElement>(editing ? "input" : "button")?.focus({ preventScroll: true });
    });
  }
  function add(source?: Block) {
    const free = gaps(structure, blocks);
    const length = source ? days(source.start, source.end) : 1;
    const room = free.find(p => days(p.start, p.end) >= length);
    const start = room?.start ?? structure.end;
    const next = source ? copyBlocks({ ...structure, start: source.start, blocks: [source] }, start)[0] :
      { id: crypto.randomUUID(), name: "", start, end: room?.end ?? structure.end, phases: [] };
    if (source) next.name = (source.name + " (copie)").slice(0, 200);
    change([...blocks, next]);
    show(next.id, true);
  }
  return <>
    <div className="heading">
      <h2>Blocs de la saison</h2>
      {review ? <button type="button" className="link" onClick={() => expand("")}><Pencil/>Modifier</button> :
        !locked && <button className="outline" type="button" onClick={() => add()}><Plus/>Ajouter un bloc</button>}
    </div>
    {!embedded && (timeline ?? <BlockTimeline structure={structure} open={id => show(id)}/>)}
    {!blocks.length && <p className="hint">Aucun bloc défini.</p>}
    {blocks.map((block, index) => {
      const open = expanded === block.id;
      const editing = edit?.blockId === block.id ? edit.phase : undefined;
      const menuId = "menu-" + block.id;
      function update(next: Phase | Block) {
        change(blocks.map(b => b.id === block.id ? { ...b, ...next } : b));
      }
      function begin(phase: Phase) {
        if (edit && !window.confirm("Abandonner les modifications de la phase en cours ?")) return;
        setEdit({ blockId: block.id, phase });
      }
      const siblings = block.phases.filter(p => p.id !== editing?.id);
      const invalid = editing && (!editing.name.trim() || editing.start < block.start || editing.end > block.end ||
        editing.end < editing.start || siblings.some(p => p.start <= editing.end && p.end >= editing.start));
      return <div className={review ? "compact" : "blockRow"} key={block.id} id={"block-" + block.id}>
        <div className="bar">
          <button type="button" className="toggle" aria-expanded={open} onClick={() => show(open ? "" : block.id)}>
            <ChevronRight className="turn"/><i/><strong>{block.name || "Nouveau bloc"}</strong>
            {(!open || locked) && <span>{dateLabel(block.start)} – {dateLabel(block.end)}</span>}
          </button>
          {block.objective && <small className="objective">{block.objective}</small>}
          {!locked && <>
            <button type="button" aria-label={"Actions du bloc " + block.name} popoverTarget={menuId}
              onClick={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                const menu = document.getElementById(menuId)!;
                menu.style.right = window.innerWidth - rect.right + "px";
                menu.style.top = Math.max(8, Math.min(rect.bottom, window.innerHeight - 116)) + "px";
              }}><Ellipsis/></button>
            <div id={menuId} popover="auto" className="blockMenu" onClick={e => e.currentTarget.hidePopover()}
              onKeyDown={e => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
                  buttons[document.activeElement === buttons[0] ? 1 : 0].focus();
                }
              }}>
              <button type="button" onClick={() => add(block)}><Copy/>Dupliquer</button>
              <button type="button" onClick={e => { if (window.confirm("Supprimer ce bloc et ses phases ?")) discard(e.currentTarget.closest(".blockRow"), { block, index }); }}><Trash2/>Supprimer</button>
            </div>
          </>}
        </div>
        <div className="fold" inert={!open}><div><div className="inside">
          {!locked && <PeriodFields value={block} change={update} focus={focus === block.id} parent={structure}/>}
          {!locked && <label className="field">Objectif principal<input value={block.objective ?? ""} maxLength={200}
            onChange={e => update({ ...block, objective: e.target.value })}/></label>}
          <datalist id={"types-" + block.id}>{["Préparation générale", "Préparation spécifique", "Précompétition", "Compétition", "Transition", "Récupération", "Développement technique"].map(t => <option key={t}>{t}</option>)}</datalist>
          {block.phases.map((phase, i) => <div className="phase" key={phase.id}>
            {!locked && <button type="button" aria-label={"Modifier " + phase.name} onClick={() => begin(phase)}><Pencil/></button>}
            <strong>{phase.name}</strong><span>{dateLabel(phase.start)} – {dateLabel(phase.end)}</span>
            {!locked && <button type="button" aria-label={"Supprimer " + phase.name}
              onClick={e => discard(e.currentTarget.closest(".phase"), { block, phase, index: i })}><Trash2/></button>}
          </div>)}
          {locked && !block.phases.length && <p className="hint">Aucune phase.</p>}
          {!locked && (editing ? <div className="phaseForm" key={editing.id}>
            <PeriodFields phase focus value={editing} parent={block}
              change={phase => setEdit({ blockId: block.id, phase })}/>
            {invalid && <p role="alert">Nommez la phase et choisissez des dates libres dans ce bloc.</p>}
            <div className="actions">
              <button type="button" onClick={() => setEdit()}>Annuler</button>
              <button type="button" className="outline" disabled={!!invalid} onClick={() => {
                update({ ...block, phases: [...siblings, editing].sort((a, b) => a.start.localeCompare(b.start)) });
                setEdit();
              }}>Enregistrer</button>
            </div>
          </div> : <button className="link" type="button" onClick={() => {
            const free = gaps(block, block.phases)[0];
            begin({ id: crypto.randomUUID(), name: "", start: free?.start ?? block.end, end: free?.end ?? block.end });
          }}><Plus/>Ajouter une phase</button>)}
        </div></div></div>
      </div>;
    })}
  </>;
}
