"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Check, Download, Plus, Users } from "lucide-react";
import Link from "@/components/ui/app-link";
import { useToast } from "@/components/ui/toast-provider";
import { toMontrealDateInputValue } from "@/lib/timezone";
import { seasonWeeks } from "@/lib/annual-plan/contracts";
import { planHref, tabs, type Tab, type PlanOption } from "@/lib/annual-plan/navigation";
import { DeleteAnnualPlan } from "./delete-annual-plan";
import { download, range, values } from "./season-format";
import { Timeline, type Phase, type View } from "./season-timeline";
import { Overview } from "./season-overview";
import { SeasonSheet, type Panel } from "./season-editor";

import type { SeasonBlock } from "@/lib/annual-plan/season";
import styles from "./annual-season.module.css";

type Props = View & { options: PlanOption[] };
function Picker({ value, label, entries, pick, avatar, active }: { value: string; label: string; active: string;
  entries: { id: string; text: string; type?: string }[]; pick: (id: string) => void; avatar?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button className={styles.picker} type="button" aria-label={label + ", " + value} aria-haspopup="dialog"
      aria-expanded={open} onClick={e => {
        const el = dialog.current!;
        const rect = e.currentTarget.getBoundingClientRect();
        setOpen(true);
        el.showModal();
        el.style.setProperty("--x", Math.max(8,Math.min(rect.x,innerWidth-el.offsetWidth-8)) + "px");
        el.style.setProperty("--y", Math.max(8,Math.min(rect.bottom+6,innerHeight-el.offsetHeight-8)) + "px");
        el.querySelector<HTMLElement>("[aria-current]")?.focus();
      }}>{avatar && <b>{avatar}</b>}<span>{value}</span><ChevronDown size={17}/></button>
    <dialog ref={dialog} aria-label={label} className={styles.pickerMenu} onClose={() => setOpen(false)}
      onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div>
        <h2>{label}</h2>
        {entries.map(entry => <button type="button" key={entry.id} aria-current={entry.id === active || undefined}
          onClick={() => { dialog.current?.close(); pick(entry.id); }}>
          <span>{entry.text}{entry.type && <small>{entry.type}</small>}</span>
          {entry.id === active && <Check size={18}/>}
        </button>)}
      </div>
    </dialog>
  </>;
}

function Toolbar({ view, show }: { view: Props; show: (panel: Panel) => void }) {
  const { plan, state, options } = view;
  const followers = options.filter(p => p.templateId === plan.planId);
  const source = options.find(p => p.planId === plan.templateId);
  const { week, block } = state;
  const router = useRouter();
  const { notify } = useToast();
  const same = options.filter(p => p.start === plan.start && p.end === plan.end);
  const owners = new Map<string, PlanOption>();
  for (const option of [plan,...same.filter(p => p.groupId === plan.groupId), ...same, ...options]) {
    const key = option.athleteId ? "athlete:" + option.groupId + ":" + option.athleteId : "group:" + option.groupId;
    if (!owners.has(key)) owners.set(key, option);
  }
  const seasons = options.filter(p => p.groupId === plan.groupId && p.athleteId === plan.athleteId);
  function describe(p: PlanOption) {
    const count = seasonWeeks({ start:p.start, end:p.end, weekStartsOn:p.weekStartsOn ?? 1 }).length;
    return p.name + " · " + range(p) + " (" + count + " sem.)";
  }
  function select(id: string) {
    const target = options.find(p => p.planId === id);
    if (target && target.planId !== plan.planId) router.push(planHref(target,"season",week.number,block?.id), { scroll:false });
  }
  return <>
    <header className={styles.header}>
      <h1 className="sr-only">Plan annuel · {plan.label} · {plan.name}</h1>
      <Picker active={plan.planId} value={plan.label} label="Athlète ou groupe" avatar={plan.label.trim().split(/\s+/).map(w => w[0]).slice(0,2).join("").toUpperCase()}
        entries={Array.from(owners.values(),p => ({ id:p.planId, text:p.label, type:p.athleteId ? "Athlète" : "Groupe" }))} pick={select}/>
      <Picker active={plan.planId} value={describe(plan)} label="Saison" entries={seasons.map(p => ({ id:p.planId,text:describe(p) }))} pick={select}/>
      {!plan.athleteId && <button type="button" className={styles.roster} onClick={() => show({kind:"people"})}>
        <Users size={16}/>{followers.length} athlète{followers.length !== 1 && "s"}</button>}
      {source && <button type="button" className={styles.roster} onClick={() => show({kind:"tracking"})}>
        {source.label} · {view.season.inherited.includes("structure") ? "Hérité" : "Personnalisé"}</button>}
      <div className={styles.commands}>
        <button className={styles.primary} type="button" onClick={() => show({kind:"edit"})}><Plus size={18}/>Modifier le plan</button>
        <button type="button" className={styles.export} title="Exporter le plan au format CSV"
          onClick={() => { try { download(view); notify("Votre plan est prêt"); }
            catch { notify("Export CSV impossible. Réessayez.","error"); } }}>
          <Download size={18}/>Exporter
        </button>
      </div>
    </header>
    <nav aria-label="Vues du plan annuel" className={styles.tabs}>
      {Object.entries(tabs).map(([id,title]) => <Link key={id} href={planHref(plan,id as Tab,week.number,block?.id)}
        aria-current={id === "season" ? "page" : undefined}>{title}</Link>)}
    </nav>
  </>;
}

function Highlights({ view, show }: { view: Props; show: (panel: Panel) => void }) {
  const { season, plan } = view;
  const summary = values(season.planned);
  const targets = season.goals.filter(g => g.status !== "CANCELLED").map(g => g.title);
  return <div className={styles.highlights}>
    <button type="button" className={styles.metrics} onClick={() => show({kind:"tracking"})}
      title="Comparer le plan initial, le plan ajusté et les réalisations">
      {["jours d’entraînement","séances eau","séances S&C","compétitions"].map((name,i) =>
        <span key={name}><b>{summary[i]}</b>{name}</span>)}
    </button>
    <button type="button" className={styles.goals} onClick={() => show({kind:"goals"})}>
      <strong>Objectifs de saison <ChevronRight size={19}/></strong>
      <span>{targets.length ? targets.join("　·　") : season.goals.length ? "Consulter les objectifs annulés" :
        plan.athleteId ? "Ajouter un objectif individuel" : "Ajouter un objectif commun"}</span>
    </button>
  </div>;
}

export function SeasonView(props: Props) {
  const { plan, options, season, state } = props;
  const [panel, show] = useState<Panel>();
  const model = options.find(o => o.planId === plan.templateId);
  const members = options.filter(o => o.templateId === plan.planId);
  const today = toMontrealDateInputValue(new Date(season.checkedAt));
  const { planned } = season;
  function edit(b: SeasonBlock, phase?: Phase) {
    show({ kind:"edit", blockId:b.id, phaseId:phase?.id });
  }
  return <div className={styles.season}>
    <Toolbar view={props} show={show}/>
    {season.structure.draft && <p role="status">Brouillon · Plan en préparation</p>}
    {season.structure.preparation && <details>
      <summary>Préparation de la saison</summary>
      <p>{season.structure.preparation.facilities.join(" · ")}</p>
      {season.structure.preparation.breaks.map((item,i) => <p key={i}>{item.name} · {item.start} – {item.end}</p>)}
      {season.structure.preparation.meets.map((m,i) => {
        const entry = m.entries.find(e => e.athleteId === plan.athleteId);
        if (plan.athleteId && m.entries.length && !entry) return null;
        return <p key={i}>{entry?.priority ?? m.priority} · {m.name} · {m.start} – {m.end}</p>;
      })}
    </details>}
    <Highlights view={props} show={show}/>
    <Timeline view={props} edit={edit}/>
    <Overview view={props} today={today} edit={edit}/>
    <footer className={styles.foot}>
      <div>
        {!plan.athleteId && <button type="button" onClick={() => show({kind:"people"})}>
          <Users size={17}/>{members.length} athlète{members.length !== 1 && "s"} lié{members.length !== 1 && "s"} · Séances communes</button>}
        {model && <Link href={planHref(model,"season",state.week.number,state.block?.id)}>
          Modèle · {model.label} · {season.inherited.includes("structure") ? "Blocs hérités" : "Blocs personnalisés"}</Link>}
        {plan.athleteId && <Link href={planHref(plan,"season",state.week.number,state.block?.id) + "&constraints=1"}>Contraintes et absences</Link>}
        <button type="button" onClick={() => show({kind:"tracking"})}>Initial, ajusté et réalisé</button>
        <Link href={planHref(plan,"week",state.week.number,state.block?.id)}>Ouvrir S{state.week.number}</Link>
      </div>
      <p>Prévisions · Une journée par date, une séance mixte dans chaque discipline. Le tiret indique une donnée manquante.
        Les blocs comptent les semaines touchées.</p>
      {!!planned.unknown && <p>Disciplines incomplètes pour {planned.unknown} créneau(x). Totaux partiels.</p>}
      {!!season.missing && <p>{season.missing} séance(s) inaccessible(s).</p>}
      {!planned.days && <p>Aucune séance prévue pour la période sélectionnée.</p>}
      <DeleteAnnualPlan plan={plan} options={options}/>
    </footer>
    {panel && <SeasonSheet view={props} options={options} panel={panel} dismiss={() => show(undefined)}/>}
  </div>;
}
