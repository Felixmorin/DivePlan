"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode, type MouseEvent } from "react";
import { CheckCircle2, Plus, X } from "lucide-react";
import { evaluateDevelopment, saveSeason } from "@/app/coach/planification/season-actions";
import { diveKey, type SeasonUpdate, type Goals } from "@/lib/annual-plan/contracts";
import { heightLabel, stages, compact, orientations, progress, compareStages, type Target, type Axis, type Dive } from "@/lib/annual-plan/development";
import { planHref, type PlanOption } from "@/lib/annual-plan/navigation";
import { libraryCodes, worldAquaticsDifficulty } from "@/lib/world-aquatics-dd";
import { useToast } from "@/components/ui/toast-provider";
import { measurements, todayAt } from "./season-summary";
import { date, labels, number } from "./season-format";
import type { View } from "./season-timeline";
import type { Panel } from "./season-editor";
import css from "./development.module.css";

type Props = { view: View; options:PlanOption[]; locked:boolean; show:(p:Panel)=>void };
type Goal = Goals[number];
type Popup =
  | { kind:"evaluate"; goal?:Goal }
  | { kind:"add" }
  | { kind:"detail"|"rate"|"meet"; target:Target }
  | { kind:"step"; target:Target; block:string }
  | { kind:"axis"; axis?:Axis; block?:string };

const apparatus = ["Tous","1 m","3 m","Plateforme"];
const heights = ["ONE_METER","THREE_METER","PLATFORM"] as const;
const keyOf = (t:Target) => diveKey(t.dive);
const diveLabel = (d:Dive) => d.code+" · "+heightLabel(d);
const stageChoices = stages.map((s,i) => i ? <option key={i} value={i}>{s}</option> : null);
const valueOf = (f:FormData,k:string) => String(f.get(k) ?? "").trim();
const idsOf = (f:FormData,k:string) => f.getAll(k).map(String);

function Sheet({ title, children, close, anchor }: { title:string; children:ReactNode; close:()=>void; anchor?:DOMRect }) {
  const ref = useRef<HTMLDialogElement>(null);
  function display(el:HTMLDialogElement|null) {
    if (!el || el.open) return;
    el.showModal();
    if (anchor) {
      el.style.setProperty("--x",Math.max(8,Math.min(innerWidth-el.offsetWidth-8,anchor.left))+"px");
      el.style.setProperty("--y",Math.max(8,Math.min(innerHeight-el.offsetHeight-8,anchor.bottom+3))+"px");
    }
  }
  return <dialog ref={el => { ref.current=el; display(el); }} className={css.sheet} data-pop={!!anchor}
    aria-label={title} onCancel={close} onClick={e => { if (e.target === ref.current) close(); }}>
    <div><header><h2>{title}</h2><button aria-label="Fermer" onClick={close}><X size={18}/></button></header>
      {children}</div>
  </dialog>;
}

function Stage({ value, short=false }:{ value?:number; short?:boolean }) {
  return <span className={css.chip} data-tone={value ?? 0} title={short && !value ? "Aucune priorité" : stages[value ?? 0]}>
    {short ? compact[value ?? 0] : value === 4 ? compact[4] : stages[value ?? 0]}</span>;
}

function GoalsTable({ view,show }:Pick<Props,"view"|"show">) {
  const { season } = view;
  const today = todayAt(season.checkedAt);
  return <section><h2>Objectifs de saison</h2><div className={css.scroll}>
    <table><thead><tr>{["Objectif","Référence","Actuel","Cible","Progression","Échéance","Bloc","Statut"].map(s => <th key={s}>{s}</th>)}</tr></thead>
      <tbody>{season.goals.filter(g => g.status !== "CANCELLED").map(g => {
        const current = measurements(g,season.results.filter(r => r.date <= today),season.development?.measures).series.at(-1);
        const pct = progress(g,current?.value);
        const status = g.status;
        const block = season.blocks.findIndex(b => b.id === g.blockId);
        const qualitative = g.measureMode === "quality";
        const value = (v:number|null|undefined) => v == null || qualitative ? "—" : number.format(v)+" "+g.unit;
        return <tr key={g.id} onClick={() => show({kind:"goals",goalId:g.id})}>
          <th><button>{g.title}</button></th><td>{value(g.baseline)}</td>
          <td>{value(current?.value)}{!qualitative && current && <small> · {date(current.day,false)}</small>}</td>
          <td>{qualitative ? g.indicator || "Qualitatif" : value(g.target)}</td>
          <td>{qualitative ? "Qualitatif" : pct == null ? g.measureMode === "maintain" || g.baseline === g.target ? "Maintien" : "—" :
            <div className={css.progress}><progress value={Math.max(0,Math.min(100,pct))} max="100"/><b>{pct} %</b></div>}</td>
          <td>{date(g.due,false)}</td><td>{block < 0 ? "—" : "B"+(block+1)}</td>
          <td><span className={css.chip} data-tone={status === "ACHIEVED" ? 5 : 3}>{status === "ACHIEVED" && <CheckCircle2/>}{labels[status]}</span></td>
        </tr>;
      })}</tbody></table>
    {!season.goals.some(g => g.status !== "CANCELLED") && <p>Aucun objectif actif pour cette saison.</p>}
  </div></section>;
}

export function Development({ view, options, locked, show }:Props) {
  const { season, plan } = view;
  const { blocks,structure,development } = season;
  const { targets,library,evidence,team } = development!;
  const axes = structure.axes ?? [];
  const today = todayAt(season.checkedAt);
  const [filter,setFilter] = useState(0);
  const [mobileBlock,selectBlock] = useState("");
  const active = blocks.find(b => b.start <= today && b.end >= today);
  const selected = blocks.find(b => b.id === mobileBlock) ?? active ?? blocks[0];
  const [popup,setPopup] = useState<Popup>();
  const [anchor,setAnchor] = useState<DOMRect>();
  const [pending,start] = useTransition();
  const [objective,pickGoal] = useState("");
  const [error,report] = useState("");
  const { notify } = useToast();
  const router = useRouter();
  const sameSeason = options.filter(p => p.groupId === plan.groupId && p.start === plan.start && p.end === plan.end);
  const group = !plan.athleteId ? plan : options.find(p => p.planId === plan.templateId) ?? sameSeason.find(p => !p.athleteId);
  const people = options.filter(p => p.athleteId && (p.planId === plan.planId ||
    (group ? p.templateId === group.planId : sameSeason.includes(p))));
  function visit(p?:PlanOption) {
    if (p && p.planId !== plan.planId) router.push(planHref(p,"season")+"&section=development",{scroll:false});
  }
  function open(item:Popup, e?:MouseEvent<HTMLElement>) {
    setAnchor(e?.currentTarget.getBoundingClientRect());
    setPopup(item);
    report("");
  }
  function close() {
    if (!pending) {
      setPopup(undefined);
      notify("Modification annulée.");
    }
  }
  function commit(change:Pick<SeasonUpdate,"structure"|"dives">, message="Progression planifiée modifiée.") {
    if (locked || pending) return;
    if (change.structure && season.inherited.includes("structure") &&
        !confirm("Personnaliser la structure du plan pour cet athlète ?")) return;
    start(async () => {
      try {
        const res = await saveSeason({ planId:plan.planId, groupId:plan.groupId, expected:season.revision,
          expectedPublication:season.publications[0]?.revision ?? null,requestId:crypto.randomUUID(), ...change });
        if ("error" in res) return report(res.error || "Échec de l’enregistrement.");
        notify(message);
        setPopup(undefined);
        router.refresh();
      } catch { report("Connexion interrompue. Actualisez le plan."); }
    });
  }
  function evaluate(item:unknown) {
    if (pending) return;
    start(async () => {
      try {
        const res = await evaluateDevelopment({ groupId:plan.groupId,planId:plan.planId },item);
        if (!res.ok) return report("Évaluation impossible. Vérifiez le dossier et vos droits.");
        setPopup(undefined);
        notify("Évaluation enregistrée.");
        router.refresh();
      } catch { report("Évaluation indisponible."); }
    });
  }
  function saveAxis(axis:Axis, remove=false) {
    const rest = axes.filter(a => a.id !== axis.id);
    const index = axes.findIndex(a => a.id === axis.id);
    if (!remove) rest.splice(index < 0 ? rest.length : index,0,axis);
    commit({ structure:{ ...structure,axes:rest } },"Priorité enregistrée.");
  }
  function update(t:Target) {
    commit({ dives:targets.map(d => keyOf(d) === keyOf(t) ? t : d) });
  }
  const headings = blocks.map((b,i) => <th key={b.id} data-now={active === b} data-visible={selected === b} aria-current={active === b ? "date" : undefined}
    title={[b.name,b.start+" – "+b.end,active === b && "Bloc actuel"].filter(Boolean).join(" · ")}>
    B{i+1}<small>{date(b.start,false)} – {date(b.end,false)}</small></th>);
  const meets = season.meets.filter(m => m.id && m.type === "COMPETITION");
  const actual = (d:Dive) => evidence[diveKey(d)]?.history[0]?.stage;

  const visible = targets.filter(t => !filter || t.dive.height === heights[filter-1]);
  const goals = season.goals.filter(g => g.status !== "CANCELLED" && g.measureMode !== "quality");
  const evaluated = goals.find(g => g.id === objective) ?? goals[0];
  const dossier = "/coach/athletes/"+encodeURIComponent(plan.athleteId ?? "")+"?tab=competition#development";
  function diveRow(t:Target) {
    const stage = actual(t.dive);
    const { gap,due,next } = compareStages(t,blocks,stage,today);
    const events = meets.filter(m => t.meets.some(e => e.eventId === m.id)).sort((a,b) => a.date.localeCompare(b.date));
    const event = events.find(m => m.date >= today) ?? events.at(-1);
    return <tr key={keyOf(t)}>
      <th><button onClick={() => open({ kind:"detail",target:t })}>{diveLabel(t.dive)}</button></th>
      <td><button aria-label={diveLabel(t.dive)+" · Évaluer · "+stages[stage ?? 0]} onClick={() => open({kind:"rate",target:t})}><Stage value={stage}/></button></td>
      {blocks.map(b => {
        const step = t.milestones.find(m => m.blockId === b.id);
        return <td key={b.id} data-visible={selected === b} data-now={active === b}>
          <button aria-label={diveLabel(t.dive)+" · "+b.name+" · "+(step ? stages[step.stage] : "Aucune priorité")}
            onClick={e => open({kind:"step",target:t,block:b.id},e)}><Stage short value={step?.stage}/></button></td>;
      })}
      <td><button onClick={e => open({ kind:"meet",target:t },e)}>{event?.title ?? (t.meets.length ? "À revoir" : t.deadline ? date(t.deadline,false) : "—")}</button></td>
      <td><button title={"Attendu · "+(due ? stages[due.stage] : "—")+" · Prochain jalon · "+(next?.date ?? "—")}
        onClick={() => open({kind:"detail",target:t})}>
        <span className={css.chip} data-tone={gap === "En retard" ? 6 : gap === "À surveiller" ? 1 : ["Conforme","En avance"].includes(gap) ? 5 : 0}>
          {gap === "Conforme" && <CheckCircle2 size={12}/>} {gap}</span></button></td>
    </tr>;
  }
  const axisGroups = (["physical","technical"] as const).map(kind => {
    const rows = axes.filter(a => a.kind === kind);
    return <tbody key={kind}><tr><th className={css.band} colSpan={blocks.length+1}>
      {kind === "physical" ? "Préparation physique" : "Habiletés techniques"}</th></tr>
      {rows.map(a => <tr key={a.id}><th><button onClick={() => open({kind:"axis",axis:a})}>{a.name}</button></th>
        {blocks.map(b => {
          const cell = a.cells.find(c => c.id === b.id);
          return <td key={b.id} data-now={active === b} data-visible={selected === b}>
            <button aria-label={a.name+" · "+b.name+" · "+(cell?.focus ?? "Aucune priorité")}
              onClick={e => open({kind:"axis",axis:a,block:b.id},e)}>
              <span className={css.chip} data-tone={cell ? orientations[kind].findIndex(f => f === cell.focus)+(kind === "physical" ? 7 : 1) : 0}>
                {cell?.focus ?? "—"}</span></button></td>;
        })}</tr>)}
    </tbody>;
  });
  const target = popup && "target" in popup ? popup.target : undefined;
  const fact = target && evidence[keyOf(target)];
  return <div className={css.root} aria-busy={pending}>
    <div className={css.controls}>
      <label><input type="radio" name="mode" checked={!plan.athleteId} disabled={!group} onChange={() => visit(group)}/> Groupe</label>
      <label><input type="radio" name="mode" checked={!!plan.athleteId} disabled={!people.length} onChange={() => visit(people[0])}/> Athlète</label>
      {!!plan.athleteId && <label><select aria-label="Athlète du plan" value={plan.planId} onChange={e => visit(options.find(p => p.planId === e.target.value))}>
        {people.map(p => <option key={p.planId} value={p.planId}>{p.label}</option>)}</select></label>}
      <label className={css.mobile}>Bloc<select value={selected?.id ?? ""} onChange={e => selectBlock(e.target.value)}>
        {blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <button disabled={!plan.athleteId || !goals.length} onClick={() => open({kind:"evaluate"})}>Évaluer</button>
      <button disabled={locked} onClick={() => show({kind:"goals",add:true})}><Plus/>Ajouter un objectif</button>
    </div>
    <GoalsTable view={view} show={show}/>
    <section>
      <header><h2>Plan de progression des plongeons</h2>
        {plan.athleteId && <><div className={css.filters}>{apparatus.map((label,i) => <button key={label} aria-pressed={filter === i}
          onClick={() => setFilter(i)}>{label}</button>)}</div>
          <button disabled={locked} onClick={() => open({kind:"add"})}><Plus/>Ajouter un plongeon</button>
          <a href={dossier}>Voir la progression réelle</a></>}
      </header>
      <div className={css.scroll}>
        {plan.athleteId ? <table className={css.matrix}><thead><tr><th>Plongeon</th><th>Stade actuel</th>{headings}
          <th>Compétition cible</th><th>Écart</th></tr></thead>
          <tbody>{visible.map(diveRow)}</tbody></table> :
          <table><thead><tr>{["Athlète","Ciblés",...compact.slice(1),"En avance","Conformes","À surveiller ou en retard","Prochaine compétition"].map(n => <th key={n}>{n}</th>)}</tr></thead>
          <tbody>{team.map(r => <tr key={r.planId}><th><button onClick={() => visit(options.find(p => p.planId === r.planId))}>{r.label}</button></th>
            <td>{r.stages.length}</td>{[1,2,3,4].map(i => <td key={i}>{r.stages.filter(n => n === i).length}</td>)}
            {["En avance","Conforme","À surveiller"].map(gap => <td key={gap}>{r.gaps.filter(g => g === gap || (gap === "À surveiller" && g === "En retard")).length}</td>)}
            <td>{r.next ?? "—"}</td></tr>)}</tbody></table>}
        {(plan.athleteId ? !visible.length : !team.length) && <p>{plan.athleteId ? "Aucun plongeon ciblé pour cette sélection." : "Aucun plan individuel rattaché."}</p>}
      </div>
      <footer>{stages.slice(1).map((s,i) => <span key={s}><i data-tone={i+1}/>{compact[i+1]} = {s}</span>)}<span>— Aucune priorité</span></footer>
    </section>
    <section><header><h2>Priorités physiques et techniques</h2>
      <button disabled={locked} onClick={() => open({kind:"axis"})}><Plus/>Ajouter un axe</button></header>
      <div className={css.scroll}><table className={css.axes}><thead><tr><th>Axe</th>{headings}</tr></thead>{axisGroups}</table></div>
      <footer>{(["physical","technical"] as const).map(k => <div key={k}><b>{k === "physical" ? "Préparation physique" : "Habiletés techniques"}</b>
        {orientations[k].map((f,i) => <span key={f}><i data-tone={i+(k === "physical" ? 7 : 1)}/>{f}</span>)}</div>)}<span>— Aucune priorité</span></footer>
    </section>

    {popup && <Sheet key={popup.kind} title={popup.kind === "add" ? "Ajouter des plongeons" : popup.kind === "evaluate" ? "Évaluer un objectif" :
      popup.kind === "axis" ? popup.axis?.name ?? "Nouvel axe" : diveLabel(popup.target.dive)}
      close={close} anchor={anchor}>
      {popup.kind === "evaluate" && <form onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = goals.find(g => g.id === f.get("goal"));
        if (g) evaluate({kind:"goal",goalId:g.id,unit:g.unit,value:Number(f.get("value"))});
      }}>
        <label>Objectif<select name="goal" value={evaluated?.id} onChange={e => pickGoal(e.target.value)}>{goals.map(g => <option key={g.id} value={g.id}>{g.title} · {g.unit}</option>)}</select></label>
        {evaluated && <p>{[evaluated.description,evaluated.indicator,evaluated.measurementSource].filter(Boolean).join(" · ")}</p>}
        {evaluated && season.development?.measures.filter(m => m.goalId === evaluated.id && m.unit === evaluated.unit)
          .map((m,i) => <p key={i}>{date(m.day)} · {number.format(m.value)} {m.unit}</p>)}
        <label>Mesure du {date(today)} · {evaluated?.unit}<input key={evaluated?.id} name="value" type="number" step="any" required/></label>
        <button disabled={pending}>Enregistrer la mesure</button>
      </form>}
      {popup.kind === "axis" && <AxisEditor axis={popup.axis} view={view} locked={locked}
        block={popup.block} save={saveAxis}/>}
      {popup.kind === "add" && <AddDives view={view} filter={filter} add={rows =>
        commit({ dives:[...targets,...rows] },"Plongeons ajoutés au plan.")}/>}
      {popup.kind === "step" && <StepEditor view={view} locked={locked} target={popup.target}
        block={popup.block} update={update}/>}
      {target && (popup.kind === "detail" || popup.kind === "rate") && <>
        <p>{library.find(c => diveKey(c.dive) === keyOf(target))?.name} · DD {library.find(c => diveKey(c.dive) === keyOf(target))?.difficulty ??
          (target.dive.platform && target.dive.platform !== 10 ? null : worldAquaticsDifficulty(target.dive.code,target.dive.height)) ?? "—"}</p>
        <p>Réel <Stage value={actual(target.dive)}/> · Cible <Stage value={target.target}/></p>
        {popup.kind === "rate" ? <form onSubmit={e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          evaluate({kind:"dive",dive:target.dive,stage:Number(f.get("stage")),note:valueOf(f,"note")});
        }}>
          <label>Stade validé<select name="stage" required defaultValue={actual(target.dive) ?? ""}>
            <option value="">Choisir</option>{stageChoices}</select></label>
          <label>Observation technique<textarea name="note" maxLength={2000}/></label>
          <button disabled={pending}>Enregistrer l’évaluation</button>
        </form> : <>
          <p>Début de saison · {stages[fact?.history.find(h => h.date <= season.planned.start)?.stage ?? 0]}</p>
          {[compareStages(target,blocks,actual(target.dive),today)].map(({ due,next,gap }) => <div key={gap}>
            <b>{gap}</b><p>Attendu · {due ? stages[due.stage]+" · "+date(due.date) : "—"}</p>
            <p>Prochain jalon · {next ? stages[next.stage]+" · "+date(next.date) : "—"}</p></div>)}
          <button onClick={() => open({kind:"rate",target})}>Enregistrer une évaluation</button>
          <a href={dossier}>Ouvrir le dossier de progression</a>
          <h3>Suivi réel</h3>
          {fact?.history.map((h,i) => <p key={i}>{date(h.date)} · {stages[h.stage]} · {h.note}</p>)}
          {fact?.repetitions != null && <p>{fact.repetitions} répétitions · {fact.golden} golden reps</p>}
          {fact?.evaluations.map((line,i) => <p key={i}>{line}</p>)}
          {fact?.results.map((line,i) => <p key={i}>{line}</p>)}
          <h3>Plan d’apprentissage</h3>
          {target.milestones.map(m => {
            const b = blocks.find(b => b.id === m.blockId);
            return <p key={m.blockId}>{b?.name ?? "Bloc indisponible"} · {stages[m.stage]} · {m.criterion || target.criterion}</p>;
          })}
          <form onSubmit={e => {
            e.preventDefault();
            update({ ...target,...targetFields(new FormData(e.currentTarget)) });
          }}>
            <fieldset disabled={locked}><TargetFields value={target}/>
              <button>Enregistrer la planification</button></fieldset>
          </form>
          {target.meets.map(m => <p key={m.eventId}>{meets.find(e => e.id === m.eventId)?.title ?? "À revoir"} · {date(m.deadline)} · {stages[m.stage]}</p>)}
          <button onClick={() => open({kind:"meet",target})}>Compétitions cibles</button>
          <button disabled={locked} onClick={() => {
            if (confirm("Retirer ce plongeon du plan et conserver son suivi ?"))
              commit({ dives:targets.filter(t => keyOf(t) !== keyOf(target)) },"Plongeon retiré.");
          }}>Retirer du plan</button>
        </>}
      </>}
      {popup.kind === "meet" && <MeetEditor view={view} locked={locked} target={popup.target} update={update}/>}
      {error && <p role="alert">{error}</p>}
    </Sheet>}
  </div>;
}

function targetFields(f:FormData) {
  return { target:Number(f.get("target")), priority:valueOf(f,"priority") as Target["priority"],
    criterion:valueOf(f,"criterion"),notes:valueOf(f,"notes"),deadline:valueOf(f,"deadline") || undefined };
}

function TargetFields({ value }:{ value?:Target }) {
  return <>
    <label>Stade cible<select name="target" defaultValue={value?.target ?? ""} required><option value="">Choisir</option>{stageChoices}</select></label>
    <label>Priorité<select name="priority" defaultValue={value?.priority ?? "B"}>{["A","B","C"].map(p => <option key={p}>{p}</option>)}</select></label>
    <label>Validation finale<input type="date" name="deadline" defaultValue={value?.deadline}/></label>
    <label>Critère de réussite<input name="criterion" maxLength={500} defaultValue={value?.criterion}/></label>
    <label>Prérequis, éducatifs et notes techniques<textarea name="notes" maxLength={3000} defaultValue={value?.notes}
      placeholder="Sol, trampoline, ceinture, hauteurs intermédiaires…"/></label>
  </>;
}

type Editor = Pick<Props,"view"|"locked"> & { target:Target; update:(t:Target)=>void };
function AddDives({ view,filter,add }:{ view:View; filter:number; add:(targets:Target[])=>void }) {
  const { development,blocks,meets } = view.season;
  const { targets,library,evidence } = development!;
  const [height,setHeight] = useState<Dive["height"]>(heights[filter-1] ?? heights[0]);
  const [platform,setPlatform] = useState<5|7.5|10>(10);
  const [list,setList] = useState("");
  const [query,search] = useState("");
  const [picked,pick] = useState<Dive[]>([]);
  const [event,setEvent] = useState("");
  const [last,lastBlock] = useState("");
  const choices = new Map<string,Dive>();
  for (const c of library) if (!list || c.lists.some(l => l.id === list)) choices.set(diveKey(c.dive),c.dive);
  if (!list) for (const code of libraryCodes(height)) {
    const d = { code,height,platform:height === "PLATFORM" ? platform : null };
    choices.set(diveKey(d),d);
  }
  const available = [...choices.values()].filter(d => d.height === height && (height !== "PLATFORM" || d.platform === platform)
    && !targets.some(t => keyOf(t) === diveKey(d)) && d.code.includes(query.trim().toUpperCase()));
  const meet = meets.find(m => m.id === event);
  return <form onSubmit={e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fields = targetFields(f);
    if (picked.length && !last && !fields.deadline && !meet)
      return alert("Indiquez un bloc, une date ou une compétition cible.");
    const start = valueOf(f,"start");
    if (start && start !== last && !f.get("first")) return alert("Sélectionnez le stade prévu au départ.");
    if (start && last && blocks.findIndex(b => b.id === start) > blocks.findIndex(b => b.id === last))
      return alert("Le bloc de départ doit précéder la cible.");
    if (meet && fields.deadline && fields.deadline > meet.date)
      return alert("La validation doit précéder la compétition.");
    const eventId = meet?.id;
    add(picked.map(dive => {
      const lists = library.find(c => diveKey(c.dive) === diveKey(dive))?.lists;
      return { ...fields,dive,milestones:[
        ...(start && start !== last && f.get("first") ? [{blockId:start,stage:Number(f.get("first")),criterion:""}] : []),
        ...(last ? [{blockId:last,stage:fields.target,criterion:fields.criterion}] : [])],
        meets:eventId && meet ? [{eventId, stage:fields.target,deadline:fields.deadline ?? meet.date,
          listId:lists?.find(l => l.id === list)?.id}] : [] };
    }));
  }}>
    <b>{view.plan.label}</b>
    <label>Appareil<select value={height} onChange={e => setHeight(e.target.value as Dive["height"])}>
      {heights.map((h,i) => <option key={h} value={h}>{apparatus[i+1]}</option>)}</select></label>
    {height === "PLATFORM" && <label>Hauteur<select value={platform} onChange={e => setPlatform(Number(e.target.value) as typeof platform)}>
      {[5,7.5,10].map(h => <option key={h} value={h}>{h} m</option>)}</select></label>}
    <label>Source<select value={list} onChange={e => setList(e.target.value)}><option value="">Bibliothèque et dossier</option>
      {[...new Map(library.flatMap(c => c.lists.map(l => [l.id,l.name] as const)))].map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <input type="search" aria-label="Code" placeholder="Rechercher un code" value={query} onChange={e => search(e.target.value)}/>
    <div className={css.choices}>{available.map(d => {
      const key = diveKey(d);
      const checked = picked.some(c => diveKey(c) === key);
      return <label key={key}><input type="checkbox" checked={checked} onChange={() =>
        pick(checked ? picked.filter(c => diveKey(c) !== key) : [...picked,d])}/>{diveLabel(d)}
        <Stage value={evidence[key]?.history[0]?.stage}/></label>;
    })}{!available.length && <p>Aucun code disponible.</p>}</div>
    <p>{picked.map(diveLabel).join(" · ")}</p>
    <TargetFields/>
    <label>Bloc de départ<select name="start" defaultValue=""><option value="">Aucun</option>
      {blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label>Stade de départ prévu<select name="first" defaultValue=""><option value="">Aucun</option>{stageChoices}</select></label>
    <label>Bloc cible<select value={last} onChange={e => lastBlock(e.target.value)}><option value="">Aucun</option>
      {blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label>Compétition cible<select value={event} onChange={e => setEvent(e.target.value)}><option value="">Aucune</option>
      {meets.filter(m => m.type === "COMPETITION" && m.id).map(m => <option key={m.id} value={m.id}>{m.title} · {date(m.date)}</option>)}</select></label>
    <button disabled={!picked.length}>Ajouter au plan ({picked.length})</button>
  </form>;
}

function MeetEditor({ view,locked,target,update }:Editor) {
  const { meets,development } = view.season;
  const [links,setLinks] = useState(target.meets);
  const lists = development?.library.find(l => diveKey(l.dive) === keyOf(target))?.lists ?? [];
  const available = meets.filter(m => m.type === "COMPETITION" && m.id && !links.some(l => l.eventId === m.id));
  return <form onSubmit={e => { e.preventDefault(); update({ ...target,meets:links }); }}>
    <fieldset disabled={locked}>
      {links.map((link,i) => {
        const meet = meets.find(m => m.id === link.eventId);
        function patch(change:Partial<typeof link>) {
          setLinks(links.map(l => l === link ? { ...l,...change } : l));
        }
        return <fieldset key={i}><b>{meet?.title ?? "Compétition indisponible"} · {meet?.date} · {heightLabel(target.dive)}</b>
          <label>Liste cible<select value={link.listId ?? ""} onChange={e => patch({listId:e.target.value || undefined})}>
            <option value="">Sans liste</option>{lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label>Valider avant le<input required type="date" max={meet?.date} value={link.deadline} onChange={e => patch({deadline:e.target.value})}/></label>
          <label>Stade requis<select value={link.stage} onChange={e => patch({stage:Number(e.target.value)})}>{stageChoices}</select></label>
          <button type="button" onClick={() => setLinks(links.filter(l => l !== link))}>Dissocier</button></fieldset>;
      })}
      <label>Compétition<select value="" onChange={e => {
        const m = available.find(m => m.id === e.target.value);
        if (m?.id) setLinks([...links,{eventId:m.id,deadline:m.date,stage:target.target}]);
      }}><option value="">Sélectionner</option>{available.map(m => <option key={m.id} value={m.id}>{m.title} · {date(m.date)}</option>)}</select></label>
      <button>Enregistrer</button>
    </fieldset>
  </form>;
}

function StepEditor({ view,locked,target,block,update }:Editor & { block:string }) {
  const { blocks,development } = view.season;
  const step = target.milestones.find(m => m.blockId === block);
  const index = blocks.findIndex(b => b.id === block);
  return <form onSubmit={e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const source = development?.targets.find(t => keyOf(t) === f.get("source"));
    if (source) {
      if (confirm("Remplacer les jalons prévus par ceux de "+diveLabel(source.dive)+" ?"))
        update({ ...target,milestones:source.milestones });
      return;
    }
    const end = blocks.findIndex(b => b.id === f.get("end"));
    const range = blocks.slice(index,end+1);
    const stage = Number(f.get("stage"));
    if (range.length > 1 && !confirm("Modifier "+range.length+" blocs consécutifs ?")) return;
    update({ ...target,milestones:[
      ...target.milestones.filter(m => !range.some(b => b.id === m.blockId)),
      ...(stage ? range.map(b => ({ blockId:b.id,stage,criterion:valueOf(f,"criterion") })) : [])] });
  }}>
    <p>{blocks[index].name} · {date(blocks[index].end)} · Plan individuel</p>
    {step && <p>Prévu · {stages[step.stage]} · {step.criterion || target.criterion}</p>}
    <p>Réel · {stages[development?.evidence[keyOf(target)]?.history[0]?.stage ?? 0]}</p>
    <p>{step ? stages[step.stage]+" · "+(step.criterion || target.criterion || "Sans critère") : "Aucun stade prévu"}</p>
    <fieldset disabled={locked}>
      <label>Stade prévu<select name="stage" defaultValue={step?.stage ?? 0}>
        <option value="0">— Retirer le jalon</option>{stageChoices}</select></label>
      <label>Critère intermédiaire<input name="criterion" defaultValue={step?.criterion} maxLength={500}/></label>
      <label>Appliquer jusqu’au bloc<select name="end" defaultValue={block}>
        {blocks.slice(index).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Copier les jalons depuis<select name="source"><option value="">Garder la ligne</option>
        {development?.targets.filter(t => t !== target).map(t => <option key={keyOf(t)} value={keyOf(t)}>{diveLabel(t.dive)}</option>)}</select></label>
      <button>Appliquer</button>
      {step && <button type="button" disabled={target.milestones.some(m => m.blockId === blocks.at(-1)?.id)}
        onClick={() => update({ ...target,milestones:target.milestones.map(m => {
          const i = blocks.findIndex(b => b.id === m.blockId);
          return i < index ? m : { ...m,blockId:blocks[i+1].id };
        }) })}>Décaler d’un bloc</button>}
    </fieldset>
  </form>;
}

function AxisEditor({ view,locked,axis,block,save }:Pick<Props,"view"|"locked"> & {
  axis?:Axis; block?:string; save:(a:Axis,remove?:boolean)=>void
}) {
  const [kind,choose] = useState(axis?.kind ?? "physical");
  const { blocks,goals,inherited } = view.season;
  const cell = axis?.cells.find(c => c.id === block);
  const local = view.plan.templateId && inherited.includes("structure");
  return <form onSubmit={e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ids = idsOf(f,"blocks");
    const source = axis?.cells.find(c => c.id === f.get("source"));
    const focus = (source?.focus ?? valueOf(f,"focus")) as Axis["cells"][number]["focus"];
    save({ id:axis?.id ?? crypto.randomUUID(),name:valueOf(f,"name"),kind,goalIds:idsOf(f,"goals"),
      cells:[...axis?.cells.filter(c => !ids.includes(c.id)) ?? [],...(focus ? ids.map(id => ({id,focus})) : [])] });
  }}>
    {view.plan.templateId && <p>{local ? "Enregistrer personnalisera la structure de cet athlète." : "Structure personnalisée"}</p>}
    <fieldset disabled={locked}>
      <label>Axe<input required maxLength={200} name="name" defaultValue={axis?.name}/></label>
      <label>Famille<select disabled={!!axis} value={kind} onChange={e => choose(e.target.value as Axis["kind"])}>
        <option value="physical">Préparation physique</option><option value="technical">Habiletés techniques</option></select></label>
      <label>Orientation<select name="focus" defaultValue={cell?.focus}><option value="">— Aucune priorité</option>
        {orientations[kind].map(f => <option key={f}>{f}</option>)}</select></label>
      {axis && <label>Copier depuis<select name="source"><option value="">Orientation choisie</option>
        {axis.cells.map(c => <option key={c.id} value={c.id}>{blocks.find(b => b.id === c.id)?.name} · {c.focus}</option>)}</select></label>}
      <label>Blocs concernés<select multiple name="blocks" defaultValue={block ? [block] : []}>
        {blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Objectifs associés<select multiple name="goals" defaultValue={axis?.goalIds}>
        {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
      <button>Enregistrer</button>
      {axis && <button type="button" onClick={() => save(axis,true)}>Retirer l’axe</button>}
    </fieldset>
  </form>;
}
