"use client";

import { DashboardHeader, SelectedBlock, Checks, Reports } from "./season-dashboard";

import { useEffect, useRef, useState } from "react";
import { usePlanningTooltip } from "./planning-element-tooltip";
import { useSeasonEditor } from "./use-season-editor";
import { available, Inspector } from "./season-inspector";
import { Lock, LockOpen, Send, MoreHorizontal, Pencil } from "lucide-react";
import { SeasonLoad } from "./season-load";
import { Development } from "./development";
import { GroupPublication, PublicationDialog, type Modal } from "./season-publication";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Check, Download, Plus, Trash2, Users } from "lucide-react";
import Link from "@/components/ui/app-link";
import { useToast } from "@/components/ui/toast-provider";

import { seasonWeeks } from "@/lib/annual-plan/contracts";
import { planHref, planTabHref, seasonSections, tabs, type Tab, type PlanOption } from "@/lib/annual-plan/navigation";
import { DeleteAnnualPlan } from "./delete-annual-plan";
import { download, range } from "./season-format";
import { Timeline, type Phase, type View } from "./season-timeline";
import { Overview } from "./season-overview";
import { PlanningEditorPanel } from "./planning-editor-panel";
import type { Panel } from "./season-editor";

import type { SeasonBlock } from "@/lib/annual-plan/season";
import styles from "./annual-season.module.css";

type Props = View & { options: PlanOption[]; blockBusy?:boolean; beforeSwitch?:()=>boolean };
function Picker({ value, label, entries, pick, avatar, active, roster }: { value: string; label: string; active: string;
  entries: { id: string; text: string; type?: string }[]; pick: (id: string) => void; avatar?: string; roster?:boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button className={roster ? styles.roster : styles.picker} type="button" aria-label={label + ", " + value} aria-haspopup="dialog"
      aria-expanded={open} onClick={e => {
        const el = dialog.current!;
        const rect = e.currentTarget.getBoundingClientRect();
        setOpen(true);
        el.showModal();
        el.style.setProperty("--x", Math.max(8,Math.min(rect.x,innerWidth-el.offsetWidth-8)) + "px");
        el.style.setProperty("--y", Math.max(8,Math.min(rect.bottom+6,innerHeight-el.offsetHeight-8)) + "px");
        el.querySelector<HTMLElement>("[aria-current]")?.focus();
      }}>{roster ? <><Users size={16}/>{value}</> :
        <>{avatar && <b>{avatar}</b>}<span>{value}</span><ChevronDown size={17}/></>}</button>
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

type ToolbarProps = {
  view: Pick<Props,"plan"|"state"|"options">;
  inherited: boolean;
  request?: (action:()=>void)=>void;
  show?: (panel: Panel) => void;
};

function PlanToolbar({ view, show, request, inherited }: ToolbarProps) {
  const { plan, state, options } = view;
  const followers = options.filter(p => p.templateId === plan.planId);
  const source = options.find(p => p.planId === plan.templateId);
  const { week, block, tab } = state;
  const router = useRouter();
  const section = useSearchParams().get("section");
  const same = options.filter(p => p.start === plan.start && p.end === plan.end);
  const owners = new Map<string, PlanOption>();
  for (const option of [plan,...same.filter(p => p.groupId === plan.groupId), ...same, ...options]) {
    if (tab === "week" && option.templateId && option.planId !== plan.planId &&
        options.some(p => p.planId === option.templateId)) continue;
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
    if (!target || target.planId === plan.planId) return;
    const suffix = tab === "season" && (section === "development" || section === "load") ? "&section="+section : "";
    const go = () => router.push(planHref(target,tab,week.number,block?.id)+suffix,{scroll:false});
    if (request) request(go);
    else go();
  }
  return <header className={styles.header}>
      <Picker active={plan.planId} value={plan.label} label="Athlète ou groupe" avatar={plan.label.trim().split(/\s+/).map(w => w[0]).slice(0,2).join("").toUpperCase()}
        entries={Array.from(owners.values(),p => ({ id:p.planId, text:p.label, type:p.athleteId ? "Athlète" : "Groupe" }))} pick={select}/>
      <Picker active={plan.planId} value={plan.name} label="Saison" entries={seasons.map(p => ({ id:p.planId,text:describe(p) }))} pick={select}/>
      {tab === "week" && !plan.athleteId && <span className={styles.roster}>
        <Users size={16}/>{followers.length} athlète{followers.length !== 1 && "s"}</span>}
      {tab !== "week" && !plan.athleteId && (show ? <button type="button" className={styles.roster} onClick={() => show({kind:"people"})}>
        <Users size={16}/>{followers.length} athlète{followers.length !== 1 && "s"}</button> :
        <Picker roster active={plan.planId} label="Athlètes du groupe" pick={select}
          value={followers.length+" athlète"+(followers.length !== 1 ? "s" : "")}
          entries={[{id:plan.planId,text:"Plan du groupe"},...followers.map(p => ({id:p.planId,text:p.label}))]}/>)}
      {tab !== "week" && source && <button type="button" className={styles.roster} onClick={() => show ? show({kind:"tracking"}) : select(source.planId)}>
        {inherited ? "Hérité de " : "Personnalisé depuis "}{source.label}</button>}
    <nav aria-label="Vues du plan annuel" className={styles.tabs}>
      {Object.entries(tabs).map(([id,title]) => <Link key={id} href={planTabHref(plan,id as Tab,state)}
        aria-current={id === tab ? "page" : undefined}>{id === "week" ? "Semaines" : id === "season" ? "Saison" : title}</Link>)}
    </nav>
  </header>;
}

export function WeekHeader({view,inherited}:Pick<ToolbarProps,"view"|"inherited">) {
  return <div className={styles.season}>
    <div className={styles.canvas}>
      <PlanToolbar view={view} inherited={inherited}/>
    </div>
  </div>;
}

export function SeasonView(props: Props) {
  const { plan, options, season, state } = props;
  const { panel, show:setPanel, selected, open, toggle, pending, editor, undo, redo, preview, remember } = useSeasonEditor(props);
  const { notify } = useToast();
  const [editingPlan,setEditingPlan] = useState<string>();
  const editing = editingPlan === plan.planId;
  const [zoom,setZoom] = useState("Année");
  const params = useSearchParams();
  const router = useRouter();
  const blockView = state.tab === "block";
  const tab = blockView ? -1 : Math.max(0,seasonSections.indexOf(params.get("section") ?? ""));
  function switchTab(i:number) {
    if (tab === i) return;
    setEditingPlan(undefined);
    const visit = () => {
      const url = new URL(location.href);
      if (i) url.searchParams.set("section",seasonSections[i]);
      else url.searchParams.delete("section");
      if (i === 1 && !season.development) router.push(url.pathname+url.search,{scroll:false});
      else window.history.pushState(null,"",url);
    };
    if (guard.current) guard.current(visit);
    else visit();
  }

  const [modal, display] = useState<Modal>();
  const inline = editing && open && tab === 0 && !panel && !modal;
  const view = { ...props,locked:editor.locked || (tab === 0 && !editing) };
  const { locked } = editor;

  const deletePlan = useRef<(() => void) | null>(null);
  const moreOptions = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<"add"|"more">();
  const official = season.publications[0];
  const published = official?.revision === season.revision;
  const status = season.archived ? "Archivé" : published ? "Publié" : official ? "Modifications non publiées" : "Brouillon";
  const unavailable = pending || !!panel || !!preview || season.archived;
  const [mobile,setMobile] = useState(false);
  useEffect(() => {
    const query = matchMedia("(max-width:900px)");
    const sync = () => setMobile(query.matches);
    sync();
    query.addEventListener("change",sync);
    return () => query.removeEventListener("change",sync);
  },[]);
  const guard = useRef<((action:()=>void)=>void) | null>(null);
  const [draft,setDraft] = useState<typeof preview>();
  const [blockedRevision,markBlocked] = useState<number>();
  const [selection,setSelection] = useState<Panel>();
  const inspectBlock = selection?.kind === "edit" && selection.blockId === selected?.id ? selection : undefined;
  const [sequence,bump] = useState(0);
  function navigate(next?:Panel) {
    setDraft(undefined);
    setPanel(next);
    bump(n => n + 1);
    if (next) {
      if (!next.add && ["edit","week","competition","volume"].includes(next.kind)) setSelection(next);
      if (next.blockId) editor.select(next.blockId);
    }
  }
  function show(next:Panel) {
    if (props.blockBusy) return;
    if (panel && !next.add && panel.kind === next.kind && panel.week === next.week &&
        panel.goalId === next.goalId && panel.blockId === next.blockId && panel.phaseId === next.phaseId &&
        panel.meetId === next.meetId && !panel.add) return;
    if (guard.current) guard.current(() => navigate(next));
    else navigate(next);
  }
  function pick(next:Panel) {
    if (panel) show(next);
    else {
      setSelection(next);
      if (next.blockId) editor.select(next.blockId);
    }
  }
  function add() {
    const free = available(props)[0];
    show({kind:"edit",add:true,start:free?.start,end:free?.end});
  }
  const { trigger, tooltip } = usePlanningTooltip();
  const preparation = season.structure.preparation;
  const meets = tab === 3 ? preparation?.meets.flatMap(meet => {
    const entry = meet.entries.find(e => e.athleteId === plan.athleteId);
    if (plan.athleteId && meet.entries.length && !entry) return [];
    return [{ ...meet, priority: entry?.priority ?? meet.priority }];
  }) ?? [] : [];
  function edit(b: SeasonBlock, phase?: Phase) {
    show({ kind:"edit", blockId:b.id, phaseId:phase?.id });
  }
  return <div className={styles.season} data-development={tab === 1 || tab === 2 || undefined} data-load={tab === 2 || undefined} data-panel={!!panel} onClickCapture={e => {
    const link = (e.target as Element).closest("a[href]");
    if (!guard.current || !(link instanceof HTMLAnchorElement) || link.target || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    guard.current(() => location.assign(link.href));
  }}>
    <div className={styles.canvas} inert={!!panel && mobile}>
    <PlanToolbar view={props} inherited={season.inherited.includes("structure")} show={show} request={action => {
      if (props.beforeSwitch && !props.beforeSwitch()) return;
      if (guard.current) guard.current(action);
      else action();
    }}/>
    {!blockView && <>
    <div className={styles.titleLine} aria-busy={pending}>
      <h1>Plan de saison</h1>
      {(!published || season.archived) && <span className={styles.badge} data-official={published} data-draft={!published && !season.archived}>{status}</span>}
      {!plan.athleteId && !published && !season.archived && <span className={styles.affected}>
        {season.affected} {season.affected === 1 ? "athlète concerné" : "athlètes concernés"} à la prochaine publication
      </span>}
      <div className={styles.actions} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(undefined); }}
        onKeyDown={e => { if (e.key === "Escape") setMenu(undefined); }}>
        <button title={open ? "Verrouiller" : "Déverrouiller"} aria-label={open ? "Verrouiller" : "Déverrouiller"} disabled={unavailable} aria-pressed={!open} onClick={() => { setEditingPlan(undefined);toggle(); }}>
          {open ? <LockOpen/> : <Lock/>}
        </button>
        {tab !== 2 && <><div>
          <button disabled={!open || pending} aria-expanded={menu === "add"} onClick={() => setMenu(menu === "add" ? undefined : "add")}><Plus/>Ajouter<ChevronDown/></button>
          {menu === "add" && <div className={styles.dropdown} onClick={() => setMenu(undefined)}>
            <button onClick={add}>Bloc</button>
            <button onClick={() => show({kind:"competition",add:true})}>Compétition</button>
            <button onClick={() => show({kind:"week",week:state.week.start})}>Semaine</button>
            <button onClick={() => show({kind:"volume"})}>Volume</button>
            <button onClick={() => show({kind:"indicator",add:true})}>Indicateur</button>
            <button onClick={() => show({kind:"goals",add:true})}>Objectif</button>
          </div>}
        </div>
        {tab === 0 ? <button aria-pressed={inline} disabled={!open || pending || !!panel} onClick={() => setEditingPlan(editing ? undefined : plan.planId)}>
          {inline ? <><Check/>Terminer l’édition</> : <><Pencil/>Modifier</>}
        </button> : <button disabled={!open} onClick={() => show({kind:"edit"})}><Pencil/>Modifier</button>}
        <button aria-label="Exporter au format CSV" title="Exporter le plan au format CSV" onClick={() => {
          try { download(view); notify("Votre plan est prêt"); }
          catch { notify("Export CSV impossible. Réessayez.","error"); }
        }}><Download/></button>
        </>}
        {!published && !season.archived && <button className={styles.publish} disabled={unavailable}
          onClick={() => display("publish")}><Send/>Publier</button>}
        <div>
          <button ref={moreOptions} aria-label="Plus d’options" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? undefined : "more")}><MoreHorizontal/></button>
          {menu === "more" && <div className={styles.dropdown} onClick={() => setMenu(undefined)}>
            <button disabled={!!panel} onClick={() => display("history")}>Historique des versions</button>
            <button onClick={() => show({kind:"edit"})}>{open ? "Modifier" : "Consulter"} le plan</button>
            <button disabled={pending || !!panel} onClick={() => toggle(true)}>{season.archived ? "Restaurer le plan" : "Archiver le plan"}</button>
            <button onClick={() => show({kind:"tracking"})}>Suivi de la saison</button>
            <button className={styles.deletePlan} disabled={locked || unavailable} aria-haspopup="dialog"
              onClick={() => {
                moreOptions.current?.focus();
                deletePlan.current?.();
              }}>
              <Trash2/>Supprimer le plan
            </button>
            {!open && <small className={styles.deleteHint}>
              {season.archived ? "Restaurez le plan pour le supprimer." : "Déverrouillez le plan pour le supprimer."}
            </small>}
          </div>}
        </div>
      </div>
    </div>
    {!locked && !unavailable && <DeleteAnnualPlan plan={plan} options={options} triggerRef={deletePlan}/>}
    {modal === "publish" && !plan.athleteId ? <GroupPublication view={props} close={blocked => {
      markBlocked(blocked ? season.revision : undefined);
      display(undefined);
    }}/> :
      modal && <PublicationDialog view={props} mode={modal} close={() => display(undefined)}/>}
    <DashboardHeader view={view} tab={tab} select={switchTab} show={show}/>
    </>}
    {tab === 0 && <Timeline key={plan.planId+"-"+season.revision+"-"+inline} editing={inline} zoom={zoom} setZoom={setZoom} view={props} athletes={plan.athleteId ? 1 : options.filter(p => p.templateId === plan.planId).length} volumeOnly={false} pick={pick} show={show} selection={selection} editor={editor} preview={draft ?? preview} undo={undo} redo={redo}
      track={() => show({kind:"tracking"})}/>}
    {inline && season.inherited.includes("structure") && <p role="status">La modification de la structure personnalise uniquement le plan de cet athlète.</p>}
    {tab === 2 && <SeasonLoad key={plan.planId} view={view} show={show} options={options}/>}
    {tab === 0 && <>
      {!inline && selected && <SelectedBlock view={view} block={selected} show={show} selection={inspectBlock}>
        {open && season.inherited.includes("structure") && <p role="status">La modification des blocs personnalise uniquement le plan de cet athlète.</p>}
        <Inspector key={selected.id + "-" + season.revision + "-" + open}
          view={view} editor={{...editor,locked:view.locked}} block={selected} edit={() => edit(selected)}/>
        <Overview view={view} edit={edit} editor={{...editor,locked:view.locked}}/>
      </SelectedBlock>}
      <Checks view={view} show={show} blocked={!published && blockedRevision === season.revision}
        review={() => display("publish")} unavailable={unavailable}/>
    </>}
    {tab === 1 && !season.development && <p role="status">Chargement du développement…</p>}
    {tab === 1 && season.development && <Development key={plan.planId+"-"+season.revision} view={props} locked={!open || pending || !!panel}
      show={show} options={options}/>}
    {tab === 4 && <Reports view={view} show={show}/>}
    {tab === 3 && <section className={styles.logistics}>
      {tooltip}
      <h2>Logistique</h2>
      {!!preparation?.facilities.length && <p>{preparation.facilities.join(" · ")}</p>}
      {preparation?.breaks.map((item,i) => <p key={i} tabIndex={0}
        {...trigger("break-"+i, () => ({ ...item,type:"Logistique" }))}>{item.name} · {item.start} – {item.end}</p>)}
      {meets.map((m,i) => <p key={i} tabIndex={0}
        {...trigger("logistics-"+i, () => ({
          type:"Logistique", name:m.name, start:m.start, end:m.end, priority:m.priority,
          location:m.eventId ? season.meets.find(event => event.id === m.eventId)?.location : undefined
        }))}>{m.priority} · {m.name} · {m.start} – {m.end}</p>)}
      {!preparation?.facilities.length && !preparation?.breaks.length && !meets.length &&
        <p>Aucune installation, interruption ou compétition prévue.</p>}
    </section>}
    </div>
    {panel && <PlanningEditorPanel key={sequence} panel={panel} view={props} guardRef={guard} navigate={navigate}
      busy={pending} committed={remember} unlock={() => toggle()} preview={setDraft}/>}
  </div>;
}
