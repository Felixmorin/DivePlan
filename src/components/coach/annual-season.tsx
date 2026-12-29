"use client";

import { useRef, useState } from "react";
import { useSeasonEditor } from "./use-season-editor";
import { available, Inspector } from "./season-inspector";
import { Lock, LockOpen, Send, MoreHorizontal, ArrowRight, Pencil } from "lucide-react";
import { Highlights, GoalsAndResults } from "./season-summary";
import { GroupPublication, PublicationDialog, type Modal } from "./season-publication";
import { useRouter } from "next/navigation";
import { ChevronDown, Check, Download, Plus, Users } from "lucide-react";
import Link from "@/components/ui/app-link";
import { useToast } from "@/components/ui/toast-provider";

import { seasonWeeks } from "@/lib/annual-plan/contracts";
import { planHref, tabs, type Tab, type PlanOption } from "@/lib/annual-plan/navigation";
import { DeleteAnnualPlan } from "./delete-annual-plan";
import { download, range } from "./season-format";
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
      <Picker active={plan.planId} value={plan.label} label="Athlète ou groupe" avatar={plan.label.trim().split(/\s+/).map(w => w[0]).slice(0,2).join("").toUpperCase()}
        entries={Array.from(owners.values(),p => ({ id:p.planId, text:p.label, type:p.athleteId ? "Athlète" : "Groupe" }))} pick={select}/>
      <Picker active={plan.planId} value={plan.name} label="Saison" entries={seasons.map(p => ({ id:p.planId,text:describe(p) }))} pick={select}/>
      {!plan.athleteId && <button type="button" className={styles.roster} onClick={() => show({kind:"people"})}>
        <Users size={16}/>{followers.length} athlète{followers.length !== 1 && "s"}</button>}
      {source && <button type="button" className={styles.roster} onClick={() => show({kind:"tracking"})}>
        {view.season.inherited.includes("structure") ? "Hérité de " : "Personnalisé depuis "}{source.label}</button>}

    <nav aria-label="Vues du plan annuel" className={styles.tabs}>
      {Object.entries(tabs).map(([id,title]) => <Link key={id} href={planHref(plan,id as Tab,week.number,block?.id)}
        aria-current={id === "season" ? "page" : undefined}>{id === "block" ? "Blocs" : id === "week" ? "Semaines" : id === "season" ? "Saison active" : title}</Link>)}
    </nav>
    </header>
  </>;
}

export function SeasonView(props: Props) {
  const { plan, options, season, state } = props;
  const { panel, show, selected, open, toggle, pending, editor, undo, redo, preview, remember } = useSeasonEditor(props);
  const { notify } = useToast();
  const view = props;
  const { locked } = editor;
  const [modal, display] = useState<Modal>();
  const [inspecting, inspect] = useState(false);
  const [menu, setMenu] = useState<"add"|"more">();
  const official = season.publications[0];
  const published = official?.revision === season.revision;
  const status = season.archived ? "Archivé" : published ? "Publié" : official ? "Modifications non publiées" : "Brouillon";
  const unavailable = pending || !!panel || !!preview || season.archived;
  function add() {
    const gaps = available(props);
    if (!gaps.length || gaps.length > 1) {
      show({ kind:"edit", blockId:selected?.id });
      notify(gaps.length ? "Choisissez les dates du nouveau bloc." : "La saison est complète. Scindez un bloc ou ajustez ses dates.");
      return;
    }
    const free = gaps[0];
    const id = crypto.randomUUID();
    const structure = season.structure;
    editor.commit({ ...structure,blocks:[...structure.blocks,{ ...free,id,name:"Nouveau bloc",phases:[] }] },id);
  }
  const model = options.find(o => o.planId === plan.templateId);
  const { planned } = season;
  function edit(b: SeasonBlock, phase?: Phase) {
    editor.select(b.id);
    if (!locked) show({ kind:"edit", blockId:b.id, phaseId:phase?.id });
  }
  return <div className={styles.season}>
    <Toolbar view={props} show={show}/>
    <div className={styles.titleLine} aria-busy={pending}>
      <h1>Plan de saison</h1>
      <span className={styles.badge} data-official={published} data-draft={!!official && !published}>{status}</span>
      <div className={styles.actions} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(undefined); }}
        onKeyDown={e => { if (e.key === "Escape") setMenu(undefined); }}>
        <button disabled={unavailable} aria-pressed={!open} onClick={() => toggle()}>
          {open ? <LockOpen/> : <Lock/>}{open ? "Déverrouillé" : "Verrouillé"}
        </button>
        <div>
          <button disabled={locked} aria-expanded={menu === "add"} onClick={() => setMenu(menu === "add" ? undefined : "add")}><Plus/>Ajouter<ChevronDown/></button>
          {menu === "add" && <div className={styles.dropdown} onClick={() => setMenu(undefined)}>
            <button onClick={add}>Bloc</button>
            <button onClick={() => display("competition")}>Compétition</button>
            <button onClick={() => show({kind:"goals",add:true})}>Objectif</button>
          </div>}
        </div>
        <button aria-label="Exporter au format CSV" title="Exporter le plan au format CSV" onClick={() => {
          try { download(view); notify("Votre plan est prêt"); }
          catch { notify("Export CSV impossible. Réessayez.","error"); }
        }}><Download/></button>
        {!published && !season.archived && <button className={styles.publish} disabled={unavailable}
          onClick={() => display("publish")}><Send/>{official ? "Publier les modifications" : "Publier"}</button>}
        <div>
          <button aria-label="Plus d’options" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? undefined : "more")}><MoreHorizontal/></button>
          {menu === "more" && <div className={styles.dropdown} onClick={() => setMenu(undefined)}>
            <button onClick={() => display("history")}>Historique des versions</button>
            <button disabled={locked} onClick={() => show({kind:"edit"})}>Modifier le plan</button>
            <button disabled={pending} onClick={() => toggle(true)}>{season.archived ? "Restaurer le plan" : "Archiver le plan"}</button>
            <button onClick={() => show({kind:"tracking"})}>Suivi de la saison</button>
          </div>}
        </div>
      </div>
    </div>
    {!plan.athleteId && !published && !season.archived && <p className={styles.affected}>
      {season.affected} {season.affected === 1 ? "athlète concerné" : "athlètes concernés"} à la prochaine publication
    </p>}
    {modal === "publish" && !plan.athleteId ? <GroupPublication view={props} close={() => display(undefined)}/> :
      modal && <PublicationDialog view={props} mode={modal} close={() => display(undefined)}/>}
    <Highlights view={view}/>
    <Timeline view={props} edit={edit} editor={editor} preview={preview} undo={undo} redo={redo}
      track={() => show({kind:"tracking"})}/>
    {selected && <div className={styles.selection}>
      <div><small>Bloc sélectionné</small><b>{selected.name}</b></div>
      <div><b>Priorité du bloc</b>{selected.objective || season.goals.find(g => g.blockId === selected.id)?.title || "À définir"}</div>
      <button disabled={locked} onClick={() => edit(selected)}><Pencil/>Modifier le bloc</button>
      <Link href={planHref(plan,"week",selected.weeks[0],selected.id)}>Voir les semaines <ArrowRight/></Link>
    </div>}
    <GoalsAndResults view={props} locked={locked} show={show}/>
    <details className={styles.tools} open={inspecting} onToggle={e => inspect(e.currentTarget.open)}>
      <summary>Préparation, détails et suivi des blocs</summary>
      {season.structure.preparation && <div>
        <p>{season.structure.preparation.facilities.join(" · ")}</p>
        {season.structure.preparation.breaks.map((item,i) => <p key={i}>{item.name} · {item.start} – {item.end}</p>)}
        {season.structure.preparation.meets.map((m,i) => {
          const entry = m.entries.find(e => e.athleteId === plan.athleteId);
          if (plan.athleteId && m.entries.length && !entry) return null;
          return <p key={i}>{entry?.priority ?? m.priority} · {m.name} · {m.start} – {m.end}</p>;
        })}
      </div>}
      {open && season.inherited.includes("structure") && <p role="status">La modification des blocs personnalise uniquement le plan de cet athlète.</p>}
      <Inspector key={(selected?.id ?? "") + "-" + season.revision + "-" + open}
        view={props} editor={editor} block={selected} edit={() => selected && edit(selected)}/>
    <Overview view={{ ...props,locked }} edit={edit} editor={editor}/>
    <footer className={styles.foot}>
      <div>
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
      <button type="button" disabled={locked} onClick={() => show({kind:"edit"})}>Modifier le plan</button>
      {!locked && <DeleteAnnualPlan plan={plan} options={options}/>}
    </footer>
    </details>
    {panel && <SeasonSheet key={season.revision} locked={!open} committed={remember} view={props} options={options} panel={panel} dismiss={() => show(undefined)}/>}
  </div>;
}
