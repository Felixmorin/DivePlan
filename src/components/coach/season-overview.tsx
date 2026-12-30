import Link from "@/components/ui/app-link";
import { ChevronRight, Pencil } from "lucide-react";
import { Fragment, useState } from "react";
import { inside, overlap } from "@/lib/annual-plan/season";
import { date, range, values, weekSpan } from "./season-format";
import { meetHref, weekLink, type Phase, type View } from "./season-timeline";
import { planHref } from "@/lib/annual-plan/navigation";
import type { Summary, SeasonBlock, Meet } from "@/lib/annual-plan/season";
import { tone, type Editor } from "./season-inspector";
import styles from "./annual-season.module.css";

function Events({ view, items, location = false }: { view: View; items: Meet[]; location?: boolean }) {
  if (!items.length) return <>—</>;
  return items.map((e,i) => <div key={e.id ?? i}>{location ? e.location || "À préciser" :
    <Link href={meetHref(view,e)} title={date(e.date) + " · " + e.title}>{e.title}</Link>}</div>);
}

function Details({ view, block, edit }: { view: View; block: SeasonBlock; edit: (b: SeasonBlock, p?: Phase) => void }) {
  const { plan, season, state } = view;
  const goals = season.goals.filter(g => block.goalIds?.includes(g.id) || (g.blockId ? g.blockId === block.id :
    g.week ? state.weeks.some(w => w.start === g.week && overlap(w,block)) : inside(g.due,block)));
  const absences = season.absences.filter(d => inside(d, block));
  const [selected, setSelected] = useState<Summary>();
  const uncovered = block.meets.filter(e => !block.phases.some(p => inside(e.date,p)));
  const period = selected ?? block;
  return <div className={styles.details}>
    <div className={styles.scroller}>
      {block.phases.length ? <table className={styles.phases}>
        <thead><tr>{["Sous-phase","Dates","Événement","Lieu","Jours","Eau","S&C","Plongeons prévus"]
          .map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{block.phases.map(phase => {
          const [days,pool,strength] = values(phase);
          return <tr key={phase.id} onClick={e => {
            if (!view.locked && !(e.target as Element).closest("button,a")) edit(block,phase);
          }}>
            <th scope="row"><button type="button" disabled={view.locked} onClick={() => edit(block,phase)}>{phase.name}</button></th>
            <td>{range(phase,false)}</td>
            <td><Events items={phase.meets} view={view}/></td>
            <td><Events items={phase.meets} view={view} location/></td>
            {[days + " j",pool + " s.",strength + " s.",phase.dives ?? "—"].map((v,i) => <td key={i}>
              <button type="button" aria-label={"Semaines de " + phase.name + " · " + ["jours","eau","S&C","plongeons prévus"][i]}
                aria-expanded={selected === phase} onClick={() => setSelected(selected === phase ? undefined : phase)}>{v}</button>
            </td>)}
          </tr>;
        })}</tbody>
      </table> : <p>Les sous-phases de ce bloc restent à définir.</p>}
    </div>
    {!!uncovered.length && <div className={styles.extraEvents}><Events items={uncovered} view={view}/></div>}
    {!!goals.length && <p>Objectifs · {goals.map(g => g.title + " (" + g.target + " " + g.unit + ")").join(" · ")}</p>}
    {!!absences.length && <p>Absences · {absences.map(d => date(d)).join(", ")}</p>}
    <div className={styles.detailLinks}>
      <Link href={planHref(plan,"block",block.weeks[0],block.id)}>Métriques du bloc</Link>
      {!view.locked && <button type="button" onClick={() => edit(block)}><Pencil size={14}/> Modifier</button>}
      <details open={!!selected} key={selected?.start ?? block.id}>
        <summary>{selected ? weekSpan(selected) : "Semaines du bloc"}</summary>
        <div>{period.weeks.map(n => <Link key={n} href={weekLink(view,n,block.id)}>S{n}</Link>)}</div>
      </details>
    </div>
  </div>;
}

export function Overview({ view, edit, editor }: { view: View; edit: (b: SeasonBlock, p?: Phase) => void; editor: Editor }) {
  const { blocks } = view.season;
  const [expanded, expand] = useState<string>();
  return <section className={styles.blockTable} aria-labelledby="annual-overview">
    <h2 id="annual-overview">Blocs de la saison</h2>
    <div className={styles.overview}>
      <div className={styles.scroller}><table aria-labelledby="annual-overview">
        <thead><tr>{["Bloc","Type","Dates","Durée","Jours","Eau","S&C","Compétitions","Détails"].map(h =>
          <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{blocks.map(b => {
          const [days,pool,strength,meets] = values(b);
          const visible = expanded === b.id;
          return <Fragment key={b.id}><tr data-active={editor.selected === b.id} data-color={tone(b)} onClick={() => editor.select(b.id)}>
            <th scope="row"><button aria-pressed={editor.selected === b.id} type="button">
              <i/>{b.name} ({weekSpan(b)})</button></th>
            <td><span>{b.type || "—"}</span></td><td>{range(b)}</td><td>{b.weeks.length} sem.</td>
            <td>{days}</td><td>{pool}</td><td>{strength}</td><td>{meets}</td>
            <td><button type="button" aria-expanded={visible} aria-label={"Détails de " + b.name}
              onClick={() => expand(visible ? undefined : b.id)}>
              <ChevronRight size={18} style={{ transform:visible ? "rotate(90deg)" : undefined }}/>
            </button></td>
          </tr>
          {visible && <tr><td colSpan={9}><Details key={view.season.revision} block={b} view={view} edit={edit}/></td></tr>}
          </Fragment>;
        })}</tbody>
      </table></div>
    </div>
    {!blocks.length && <p>Aucun bloc pour cette période.</p>}
  </section>;
}
