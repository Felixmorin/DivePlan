import Link from "@/components/ui/app-link";
import { ChevronRight, Pencil } from "lucide-react";
import { useState } from "react";
import { inside, overlap } from "@/lib/annual-plan/season";
import { date, range, values, weekSpan } from "./season-format";
import { meetHref, weekLink, type Phase, type View } from "./season-timeline";
import { planHref } from "@/lib/annual-plan/navigation";
import type { SeasonBlock, Summary, Meet } from "@/lib/annual-plan/season";
import styles from "./annual-season.module.css";

function Events({ view, items, location = false }: { view: View; items: Meet[]; location?: boolean }) {
  if (!items.length) return <>—</>;
  return items.map((e,i) => <div key={e.id ?? i}>{location ? e.location || "À préciser" :
    <Link href={meetHref(view,e)} title={date(e.date) + " · " + e.title}>{e.title}</Link>}</div>);
}

function blockStats(period: Summary) {
  const [days, pool, dryland, meets] = values(period);
  return [period.weeks.length + " sem.", days + " j", pool + " s. eau", dryland + " s. S&C",
    meets + (meets === 1 ? " compétition" : " compétitions")].join("  ·  ");
}

function Details({ view, block, edit }: { view: View; block: SeasonBlock; edit: (b: SeasonBlock, p?: Phase) => void }) {
  const { plan, season, state } = view;
  const goals = season.goals.filter(g => g.blockId ? g.blockId === block.id :
    g.week ? state.weeks.some(w => w.start === g.week && overlap(w,block)) : inside(g.due,block));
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
            if (!(e.target as Element).closest("button,a")) edit(block,phase);
          }}>
            <th scope="row"><button type="button" onClick={() => edit(block,phase)}>{phase.name}</button></th>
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
      <button type="button" onClick={() => edit(block)}><Pencil size={14}/> Modifier</button>
      <details open={!!selected} key={selected?.start ?? block.id}>
        <summary>{selected ? weekSpan(selected) : "Semaines du bloc"}</summary>
        <div>{period.weeks.map(n => <Link key={n} href={weekLink(view,n,block.id)}>S{n}</Link>)}</div>
      </details>
    </div>
  </div>;
}

function Accordion({ view, block, initiallyOpen, edit }: { view: View; block: SeasonBlock; initiallyOpen: boolean;
  edit: (b: SeasonBlock, p?: Phase) => void }) {
  const [opened, setOpened] = useState(initiallyOpen);
  const [mounted, setMounted] = useState(initiallyOpen);
  const id = "season-block-" + block.id;
  function toggle(open: boolean) {
    if (open) setMounted(true);
    setOpened(open);
  }
  return <article className={styles.accordion}>
    <h3><button type="button" aria-expanded={opened} id={id} aria-controls={id + "-body"}
      onClick={() => toggle(!opened)}>
      <ChevronRight size={20}/><span>{block.name} · {range(block,false)} ({block.weeks.length} sem.)</span>
      <small>{blockStats(block)}</small>
    </button></h3>
    <div id={id + "-body"} className={styles.fold} inert={!opened}>
      <div>{mounted && <Details block={block} view={view} edit={edit}/>}</div>
    </div>
  </article>;
}

export function Overview({ view, edit, today }: { view: View; edit: (b: SeasonBlock, p?: Phase) => void; today: string }) {
  const { planned, blocks } = view.season;
  const current = blocks.find(b => inside(today,b)) ?? blocks[0];
  function reveal(block: SeasonBlock) {
    const el = document.getElementById("season-block-" + block.id);
    if (!el) return;
    if (el.getAttribute("aria-expanded") !== "true") el.click();
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    });
  }
  function row(p: Summary, b?: SeasonBlock) {
    const [days,pool,strength,meets] = values(p);
    return <tr key={b?.id ?? "season"} onClick={b ? () => reveal(b) : undefined}>
      <th scope="row">{b ? <button type="button" aria-controls={"season-block-" + b.id}>
        {b.name} ({p.weeks.length} sem.)</button> : "Saison " + view.plan.name}</th>
      <td>{range(p,!b)}</td><td>{p.weeks.length} sem.</td><td>{days} j</td><td>{pool} s.</td><td>{strength} s.</td><td>{meets}</td>
    </tr>;
  }
  return <section aria-labelledby="annual-overview">
    <h2 id="annual-overview">Aperçu de la saison</h2>
    <div className={styles.overview}>
      <div className={styles.scroller}><table aria-labelledby="annual-overview">
        <thead><tr>{["Période","Dates","Semaines","Jours","Eau","S&C","Compétitions"].map(h => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{row(planned)}{blocks.map(b => row(b,b))}</tbody>
      </table></div>
    </div>
    <div className={styles.accordions}>
      {blocks.map(b => <Accordion key={b.id} view={view} block={b} initiallyOpen={b.id === current.id} edit={edit}/>)}
      {!blocks.length && <p>Aucun bloc pour cette période. Utilisez « Modifier le plan » pour en ajouter.</p>}
    </div>
  </section>;
}
