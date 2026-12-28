import { available, totals, type Preparation } from "@/lib/annual-plan/preparation";
import type { Configuration } from "@/lib/annual-plan/contracts";
import { days, gaps, iso, months, type Structure } from "./periods";
import { hours } from "./training";

export function propose({ structure, objectives, participants }: Configuration, prep: Preparation) {
  const blocks: Structure["blocks"] = [];
  const dates: string[] = [];
  const hasSchedule = totals(prep.week).days > 0;
  for (let i = 0; i < days(structure.start, structure.end); i++) {
    const date = iso(structure.start, i);
    const d = available(prep, date);
    if (hasSchedule ? d.dry || d.water : !prep.breaks.some(b => b.start <= date && b.end >= date && !b.reduced)) dates.push(date);
  }
  const need = participants.find(p => p.portrait?.needs)?.portrait?.needs;
  const goal = objectives?.find(g => g.priority === "A") ?? objectives?.[0];
  const focus = goal?.title || (need ? "Besoins techniques du groupe" : "Consolider les bases");
  let cursor = structure.start;
  function add(name: string, end: string, objective: string) {
    if (cursor > end || cursor > structure.end) return;
    blocks.push({ id: crypto.randomUUID(), name, start: cursor, end: end > structure.end ? structure.end : end,
      objective: objective.slice(0,200), phases: [] });
    cursor = iso(end, 1);
  }
  const targetsFor = (priority: "A" | "B") =>
    prep.meets.filter(m => m.priority === priority || m.entries.some(e => e.priority === priority));
  const primary = targetsFor("A");
  const targets = primary.length ? primary : targetsFor("B");
  for (const m of targets.sort((a,b) => a.start.localeCompare(b.start))) {
    const before = dates.filter(d => d >= cursor && d < m.start);
    if (before.length >= 3) {
      add("Préparation générale", before[Math.floor(before.length / 3) - 1], focus);
      add("Préparation spécifique", before[Math.floor(2 * before.length / 3) - 1], goal?.title || m.name);
    }
    if (before.length) add("Précompétition", iso(m.start,-1), m.name);
    add("Compétition", m.end, m.name);
  }
  if (dates.some(d => d >= cursor)) add(targets.length ? "Transition" : need || goal ? "Développement technique" : "Préparation générale",
    structure.end, targets.length ? "Récupération" : focus);
  return blocks;
}

export function warnings(draft: Configuration, prep: Preparation) {
  const { blocks } = draft.structure;
  const issues = [];
  if (!draft.participants.length) issues.push("Aucun athlète sélectionné");
  if (!totals(prep.week).days && !draft.importSchedule) issues.push("Horaire à compléter");
  if (!prep.meets.length) issues.push("Aucune compétition définie");
  if (!draft.objectives?.length && !draft.participants.some(p => p.objectives?.length)) issues.push("Objectifs à préciser");
  for (const gap of gaps(draft.structure, blocks)) issues.push("À planifier · " + gap.start + " – " + gap.end);
  for (const m of prep.meets) {
    if (!blocks.some(b => b.start < m.start && /prépa|précomp|technique/i.test(b.name))) issues.push(m.name + " · préparation à vérifier");
    if (!m.entries.length) issues.push(m.name + " · participants à confirmer");
  }
  for (const b of prep.breaks) if (blocks.some(a => a.start <= b.end && a.end >= b.start))
    issues.push(b.name + " · disponibilité réduite pendant un bloc");
  for (const b of blocks) {
    if (!b.name.trim() || b.start > b.end || b.start < draft.structure.start || b.end > draft.structure.end)
      issues.push("Bloc à corriger · " + (b.name || b.start));
  }
  return issues;
}

export function Timeline({ structure, prep }: { structure: Structure; prep: Preparation }) {
  const { start, end } = structure;
  const length = days(start, end);
  function position(a: string, b: string) {
    return { left: (days(start,a)-1) / length * 100 + "%", width: days(a,b) / length * 100 + "%" };
  }
  const calendar = months(start,end);
  return <div className="annualTrack" aria-label="Frise annuelle">
    <div style={{ minWidth: calendar.length * 80 }}>
      <div>{calendar.map((m,i) => <span key={m} style={position(i ? m : start, calendar[i+1] ? iso(calendar[i+1], -1) : end)}>
        {new Date(m).toLocaleDateString("fr-CA", { month:"short", timeZone:"UTC" })}</span>)}</div>
      <div>{prep.meets.map((m,i) => <b key={i} title={m.name + " · " + m.start} data-priority={m.priority} style={position(m.start,m.end)}>◆ {m.priority}</b>)}</div>
      <div>{structure.blocks.map(b => <strong key={b.id} title={b.name} style={position(b.start,b.end)}>{b.name}</strong>)}</div>
      <div>{prep.breaks.map((b,i) => <i key={i} style={position(b.start,b.end)} title={b.name}>{b.name}</i>)}</div>
    </div>
  </div>;
}

export function Checks({ draft, prep }: { draft: Configuration; prep: Preparation }) {
  const issues = warnings(draft,prep);
  return <><h2>Vérifications</h2>
    {["Groupe et dates définis", draft.participants.length && "Athlètes sélectionnés", totals(prep.week).days && "Horaire configuré",
      prep.meets.length && "Compétitions définies", (draft.objectives?.length || draft.participants.some(p => p.objectives?.length)) && "Objectifs définis",
      "Périodes sans chevauchement"].filter(Boolean).map(t => <p className="valid" key={String(t)}>✓ {t}</p>)}
    {issues.map((t,i) => <p key={i} className="warning">⚠ {t}</p>)}
    <p>Création sans diffusion aux athlètes.</p></>;
}

export function Summary({ draft, prep, subtitle, go }: { draft: Configuration; prep: Preparation; subtitle: string; go: (step:number) => void }) {
  const total = totals(prep.week);
  return <><h2>Résumé</h2>
    {[
      ["Groupe et saison",subtitle + " · " + draft.structure.start + " – " + draft.structure.end],
      ["Athlètes",draft.participants.length + (draft.participants.length === 1 ? " sélectionné" : " sélectionnés")],
      ["Entraînement",total.days + (total.days === 1 ? " jour · " : " jours · ") + hours(total.minutes) + " par semaine"],
      ["Objectifs et compétitions",((draft.objectives?.length ?? 0) + draft.participants.reduce((n,p) => n + (p.objectives?.length ?? 0),0)) + " objectifs · " + prep.meets.length + " compétitions"],
      ["Périodisation",draft.structure.blocks.length + (draft.structure.blocks.length === 1 ? " bloc" : " blocs")]
    ].map(([name,value],i) => <div className="lineItem" key={name}><div><strong>{name}</strong><p>{value}</p></div>
      <button className="link" onClick={() => go(i)}>Modifier</button></div>)}
  </>;
}
