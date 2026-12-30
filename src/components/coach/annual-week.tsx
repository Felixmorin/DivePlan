"use client";

import { useRef, useState, useTransition } from "react";
import { useDraftNotice } from "./use-season-editor";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Plus, X, Clock, Pencil, EllipsisVertical, Zap, ChartColumn, Bed, Users, PanelLeft, Search, AlertCircle } from "lucide-react";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { editWeek } from "@/app/coach/planification/week-actions";
import type { readAnnualWeek, changeAnnualWeek } from "@/lib/annual-plan/service";
import { intensities, sessionTypes, type Goals } from "@/lib/annual-plan/contracts";
import { classifyVolume, suggestedVolumes, daysOf, type Slot, type Change, type WeekCommand } from "@/lib/annual-plan/week";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import blockStyles from "./annual-block.module.css";
import css from "./annual-week.module.css";

export type Calendar = Awaited<ReturnType<typeof readAnnualWeek>>["calendar"];
type Preview = NonNullable<Awaited<ReturnType<typeof changeAnnualWeek>>["preview"]>;
type Goal = Goals[number];
type Editor = { kind: "slot"; slot: Slot } | { kind: "goal"; goal?: Goal } | { kind: "copy" } | { kind:"prepare"; id?:string } | {kind:"menu"; slot:Slot};
type Props = { plan: PlanOption; state: Navigation; data: Calendar };
type Submit = (value: Change) => void;
const categories = { TECHNICAL: "Technique", PHYSICAL: "Physique", TACTICAL: "Tactique", MENTAL: "Mental" };
const statuses = { PLANNED: "Prévu", IN_PROGRESS: "En cours", ACHIEVED: "Atteint", CANCELLED: "Annulé" };
const states: Record<string, string> = {
  UNLINKED: "À lier", SCHEDULED: "Horaire lié", UNAVAILABLE: "Source inaccessible", NOT_APPLICABLE: "Non applicable",
  COMPLETED: "Terminée", ABSENT: "Absent", CANCELLED: "Annulée", UNKNOWN: "Présence inconnue", DRAFT: "Brouillon", READY: "Prête"
};
const weekday = (date: string) => new Date(date).getUTCDay();

const label = (date: string) => new Date(date).toLocaleDateString("fr-CA", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const amount = (value?: number | null) => value ?? "—";
const createUrl = (id: string) => "/coach/sessions/new?annualSlot=1&planningEventId=" + encodeURIComponent(id);
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function SlotForm({ slot, data, submit }: { slot: Slot; data: Calendar; submit: Submit }) {
  const row = data.slots.find(r => r.slot.id === slot.id);
  const titles = [...new Set([...data.priorities,...data.common,...data.goals,...(slot.objectives ?? [])]
    .map(v => typeof v === "string" ? v : v.title))];
  const [date, setDate] = useState(slot.date);
  const [gear, setGear] = useState(slot.equipment?.join(", ") ?? "");
  const options = data.choices.filter(o => o.local.startsWith(date) && !data.slots.some(other =>
    other.slot.id !== slot.id && (o.event ? other.slot.planningEventId === o.id : other.match.sessionId === o.id)));
  const linked = slot.sessionId ? "s:"+slot.sessionId : row?.match.sessionId ? "s:" + row.match.sessionId : slot.planningEventId ? "e:" + slot.planningEventId : "";
  const [association, setAssociation] = useState(linked);
  const key = (item: Calendar["choices"][number]) => (item.event ? "e:" : "s:") + item.id;
  const pending = row?.match.state === "SCHEDULED" && slot.planningEventId;
  return <form onSubmit={event => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const ref = association && association === linked ? { sessionId: slot.sessionId, planningEventId: slot.planningEventId } :
      association.startsWith("s:") ? { sessionId: association.slice(2) } : association ? { planningEventId: association.slice(2) } : {};
    submit({ kind: "save", slot: {
      intensity: (text(f,"intensity") || undefined) as Slot["intensity"],
      sessionType: (text(f,"type") || undefined) as Slot["sessionType"],
      dryland: text(f,"dryland") ? Number(f.get("dryland")) : undefined,
      objectives: titles.flatMap((title,i) => {
        const priority = text(f,"priority"+i) as Goal["priority"];
        return priority ? [{title,priority}] : [];
      }),
      id: slot.id, date, position: text(f, "position") as Slot["position"], time: text(f, "time"),
      duration: Number(f.get("duration")), volume: text(f, "volume") ? Number(f.get("volume")) : null,
      equipment: text(f, "equipment").split(",").map(s => s.trim()).filter(Boolean), content: text(f, "content"), ...ref
    } });
  }}>
    {!!data.priorities?.length && <details><summary>Suggestions du bloc</summary>
      {data.priorities.map(p => <button type="button" key={p} onClick={e => {
        const field = e.currentTarget.form?.elements.namedItem("content");
        if (field instanceof HTMLTextAreaElement) {
          field.value = [field.value,p].filter(Boolean).join(" · ").slice(0,field.maxLength);
          field.dispatchEvent(new Event("input",{bubbles:true}));
        }
      }}>+ {p}</button>)}</details>}
    <h2>{row ? "Modifier" : "Ajouter"} · {label(slot.date)} · {slot.position}</h2>
    {data.restrictions.filter(r => date >= r.start && date <= r.end).map(r => <p key={r.id}>
      {r.status} · {r.instruction} · Les modifications nécessitent une réévaluation.
    </p>)}
    <div className={css.fields}>
      <label>Jour<select value={date} onChange={e => { setDate(e.target.value); if (e.target.value !== slot.date) setAssociation(""); }}>
        {daysOf(data.week, data.week.start).filter(d => d >= data.from).map(d => <option key={d} value={d}>{label(d)}</option>)}
      </select></label>
      <label>Passage<select name="position" defaultValue={slot.position}><option>P1</option><option>P2</option></select></label>
      <label>Début · Montréal<input required name="time" type="time" defaultValue={slot.time} /></label>
      <label>Durée (min)<input required name="duration" type="number" min="1" max="1440" defaultValue={slot.duration} /></label>
    </div>
    <label>Agrès et préparation<input name="equipment" maxLength={200} value={gear} onChange={e => setGear(e.target.value)}
      placeholder="1M, 3M, PLT, Muscu" /></label>
    <div className={css.actions}>
      {["1M", "3M", "PLT", "Muscu"].map(item => {
        const values = gear.split(",").map(v => v.trim()).filter(Boolean);
        const selected = values.includes(item);
        return <button key={item} type="button" aria-pressed={selected}
          onClick={() => setGear((selected ? values.filter(v => v !== item) : [...values, item]).join(", "))}>{item}</button>;
      })}
    </div>
    {row?.adapted && row.reference && <div className={css.actions}>
      {(["content","volume","time","duration","sessionType","intensity","equipment","dryland"] as const).map(key => {
        const model = row.reference!;
        const fields = {content:"Contenu", volume:"Volume", time:"Heure", duration:"Durée", intensity:"Intensité",
          sessionType:"Type",equipment:"Matériel",dryland:"À sec"};
        return JSON.stringify(slot[key]) !== JSON.stringify(model[key]) && <button key={key} type="button"
          onClick={() => submit({kind:"save",slot:{...slot,[key]:model[key]}})}>Rétablir · {fields[key]}</button>;
      })}
    </div>}
    <label>Contenu<textarea required name="content" maxLength={200} defaultValue={slot.content || data.priorities[0] || data.common[0]?.title || data.goals[0]?.title}
      placeholder="Éducatifs, tops, compulsoires, ceinture…" /></label>
    <div className={css.fields}>
      <label>Intensité prévue<select name="intensity" defaultValue={slot.intensity}>
        <option value="">Non classée</option>{intensities.map(t => <option key={t}>{t}</option>)}
      </select></label>
      <label>Type<select name="type" defaultValue={slot.sessionType}>
        <option value="">Non classé</option>{sessionTypes.map(t => <option key={t}>{t}</option>)}
      </select></label>
      <label>À sec (min)<input name="dryland" type="number" min="0" max="1440" defaultValue={slot.dryland}/></label>
      <label>Volume (plongeons)<input name="volume" type="number" min="0" defaultValue={slot.volume ?? ""} placeholder="Inconnu" /></label>
    </div>
    {titles.map((title,i) => <label key={title}>{title}
      <select name={"priority"+i} defaultValue={slot.objectives?.find(o => o.title === title)?.priority ?? ""}>
        <option value="">Non associé</option><option value="A">Majeure</option>
        <option value="B">Secondaire</option><option value="C">Mineure</option>
      </select></label>)}
    <label>Lier une séance ou un horaire du jour<select value={association} onChange={e => setAssociation(e.target.value)}>
      <option value="">Sans lien</option>
      {linked && !options.some(o => key(o) === linked) && date === slot.date && <option value={linked}>Lien actuel</option>}
      {options.map(o => <option key={key(o)} value={key(o)}>{o.local.slice(11)} · {o.title} {o.event && "· Horaire"}</option>)}
    </select></label>
    {date !== slot.date && linked && !association && <p>Le changement de date retire la liaison. Vérifiez les séances du nouveau jour.</p>}
    {row && <p>Retirer le lien ou le créneau conserve la séance et son horaire.</p>}
    <div className={css.actions}>
      <Button type="submit">Vérifier</Button>
      {row && <Button type="button" variant="outline" onClick={() => submit({ kind: "remove", id: slot.id })}>Supprimer le créneau</Button>}
    </div>
    {row?.match.sessionId ? <Link href={"/coach/sessions/" + row.match.sessionId}>Ouvrir la séance liée →</Link> :
      pending ? <Link href={createUrl(pending)}>Continuer dans Séances →</Link> :
      row?.match.state === "UNLINKED" && <Button variant="outline" type="button"
        onClick={() => submit({ kind: "schedule", id: slot.id })}>Créer une séance pour le créneau enregistré</Button>}
  </form>;
}

function GoalForm({ goal, data, submit }: { goal?: Goal; data: Calendar; submit: Submit }) {
  return <form onSubmit={event => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    submit({ kind: "goal", goal: {
      ...goal, priority: text(f,"priority") as Goal["priority"], id: goal?.id ?? crypto.randomUUID(), week: data.week.start, title: text(f, "title"),
      category: text(f, "category") as Goal["category"], baseline: text(f, "baseline") ? Number(f.get("baseline")) : null,
      target: Number(f.get("target")), unit: text(f, "unit"), due: text(f, "due"), status: text(f, "status") as Goal["status"],
      evidence: text(f, "evidence") || undefined
    } });
  }}>
    <h2>Objectif de la semaine {data.week.number}</h2>
    <label>Intitulé<input name="title" required maxLength={200} defaultValue={goal?.title} /></label>
    <label>Priorité<select name="priority" defaultValue={goal?.priority ?? "B"}>
      <option value="A">Majeure</option><option value="B">Secondaire</option><option value="C">Mineure</option>
    </select></label>
    <label>Catégorie<select name="category" defaultValue={goal?.category}>
      {Object.entries(categories).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <div className={css.fields}>
      <label>Départ<input type="number" step="any" name="baseline" defaultValue={goal?.baseline ?? ""} /></label>
      <label>Cible<input type="number" step="any" name="target" required defaultValue={goal?.target} /></label>
      <label>Unité<input required name="unit" maxLength={200} defaultValue={goal?.unit} /></label>
      <label>Échéance<input required type="date" name="due" min={data.from > data.week.start ? data.from : data.week.start}
        max={data.week.end} defaultValue={goal?.due ?? data.week.end} /></label>
    </div>
    <label>Statut<select name="status" defaultValue={goal?.status}>
      {Object.entries(statuses).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <label>Preuve si atteint<textarea name="evidence" maxLength={2000} defaultValue={goal?.evidence} /></label>
    <div className={css.actions}>
      <Button>Vérifier</Button>
      {goal && <Button type="button" variant="outline" onClick={() => submit({ kind: "removeGoal", id: goal.id })}>Supprimer</Button>}
    </div>
  </form>;
}

function Confirmation({ preview, command, confirm }: {
  preview: Preview; command: WeekCommand; confirm: () => void;
}) {
  const { change } = command;
  const blocked = !!preview.copies.length && preview.copies.every(c => c.reason);
  const title = change.kind === "copy" ? "Copier vers la semaine " + change.destination :
    change.kind === "schedule" ? "Créer un horaire de groupe et ouvrir Séances" :
    change.kind === "remove" ? "Supprimer ce créneau du plan" : change.kind === "removeGoal" ? "Supprimer cet objectif" :
    change.kind === "assign" ? "Copier les intentions vers le plan individuel" :
    change.kind === "prepare" ? "Créer les brouillons dans Séances" : change.kind === "goal" ? change.goal.title : label(change.slot.date) + " · " + change.slot.position + " · " + change.slot.time + " · " + change.slot.content;
  return <div className={css.review}>
    <h2>{title}</h2>
    {change.kind === "save" && (change.slot.sessionId || change.slot.planningEventId) && <p>Les heures de la séance et de l’horaire se modifient dans leur fiche.</p>}
    {change.kind === "copy" && preview.copies.some(c => c.reason) && <p role="status">
      {preview.copies.filter(c => c.reason).length} conflit(s) · {preview.copies.filter(c => !c.reason).length} à copier
    </p>}
    {change.kind === "goal" && <p>{categories[change.goal.category]} · {change.goal.target} {change.goal.unit} · {change.goal.due} · {statuses[change.goal.status]}</p>}
    {change.kind === "remove" && <p>La séance et l’horaire associés resteront disponibles.</p>}
    {change.kind === "schedule" && <p>L’horaire sera visible dans Planning. Terminez la création et vérifiez les affectations dans Séances.</p>}
    {change.kind === "save" && <p>{change.slot.intensity} {change.slot.sessionType} · {change.slot.duration} min · {amount(change.slot.volume)} plongeons · {change.slot.equipment?.join(" · ")} · {change.slot.sessionId ? "Séance liée" : change.slot.planningEventId ? "Horaire lié" : "Sans lien"}</p>}
    {change.kind === "prepare" && change.items.map(item => <p key={item.id}>{item.title} · {amount(item.volume)} plongeons</p>)}
    {change.kind === "copy" && change.drafts && <p>Créer aussi les brouillons des créneaux libres.</p>}
    {change.kind === "copy" && change.schedule !== false && !change.drafts && <p>Seuls les créneaux libres seront copiés, sans liaison ni séance. Vérifiez les restrictions à destination.</p>}
    {preview.copies.map(c => <p key={c.next.id}>{c.date ?? "Hors semaine"} · {c.next.position} · {c.next.time} · {c.next.content}
      <strong> · {c.reason ?? (c.replaceId ? "Remplacer les intentions existantes" : "Disponible")}</strong></p>)}
    {preview.inherited && <p>Les valeurs personnalisées de cet athlète seront comparées au groupe lors de la publication.</p>}
    {!!preview.skipped && <p>{preview.skipped} créneau(x) du modèle sans affectation seront exclus de cette personnalisation.</p>}
    {blocked && <p role="alert">Corrigez les conflits ou choisissez une autre destination.</p>}
    <Button disabled={blocked} onClick={confirm}>Confirmer</Button>
  </div>;
}

export function AnnualWeek({ data, plan, state, options }: Props & { options: PlanOption[] }) {
  const { week, slots, total, restrictions } = data;
  const router = useRouter();
  const recorded = useDraftNotice();
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query,setQuery] = useState("");
  const [collapsed,collapse] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  const [review, setReview] = useState<{ command: WeekCommand; preview: Preview }>();
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const dates = daysOf(week, data.from);
  const href = (n: number) => planHref(plan, "week", n, state.blockFor(n)?.id);
  function edit(value: Editor) {
    setEditor(value);
    setReview(undefined);
    setError("");
    modal.current?.showModal();
  }
  function send(command: WeekCommand, confirmation?: string) {
    setError("");
    start(async () => {
      const answer = await editWeek(command, confirmation).catch(() => ({
        error: "La réponse a été interrompue. Vérifiez la semaine avant de réessayer.", result: undefined
      }));
      if (!answer.result) return setError(answer.error);
      if (answer.result.preview) {
        setReview({command,preview:answer.result.preview});
        if (!modal.current?.open) modal.current?.showModal();
        return;
      }
      modal.current?.close();
      if (!plan.athleteId && command.change.kind !== "assign") recorded(command,!answer.result.eventId && command.change.kind !== "prepare" && !(command.change.kind === "copy" && command.change.drafts));
      if (command.change.kind === "assign") {
        const destination = options.find(p => p.planId === command.planId);
        if (destination) router.push(planHref(destination,"week",week.number));
      } else if (answer.result.eventId) router.push(createUrl(answer.result.eventId));
      else if (command.change.kind === "copy") router.push(href(command.change.destination));
      else router.refresh();
    });
  }
  function submit(change: Change) {
    send({ change, week: week.number, expected: data.revision, planId: plan.planId, groupId: plan.groupId, requestId: crypto.randomUUID() });
  }
  const adjacent = (delta: number, name: string, icon: React.ReactNode) => {
    const n = week.number + delta;
    return state.weeks.some(w => w.number === n) ? <Link aria-label={name} href={href(n)}>{icon}</Link> :
      <button aria-label={name} disabled>{icon}</button>;
  };
  const individual = !!plan.athleteId;
  const group = plan.templateId ?? plan.planId;
  const members = options.filter(o => o.planId === group || o.templateId === group || o.planId === plan.planId);
  const athletes = members.filter(o => o.athleteId);
  const [expanded, expand] = useState<string[]>([]);
  const [drag, setDrag] = useState<Slot>();

  const duration = (n?: number | null) => n == null ? "—" : n < 60 ? n+" min" : Math.floor(n/60)+" h"+(n%60 ? " "+n%60 : "");
  const visible = slots.filter(r => r.match.state !== "NOT_APPLICABLE");
  const pending = visible.filter(r => r.applicable && !r.match.sessionId && ["UNLINKED","SCHEDULED"].includes(r.match.state)
    && !data.choices.some(o => o.local === r.slot.date+"T"+r.slot.time && o.id !== r.slot.planningEventId));
  const applicable = visible.filter(r => r.applicable);
  const suggestions = suggestedVolumes(applicable.map(r => ({...r.slot,volume:r.adjusted ?? null})),data.target);
  const goals = [...data.common,...data.goals];
  const titles = [...new Set([...goals.map(g => g.title),...data.priorities,...visible.flatMap(r => r.slot.objectives?.map(o => o.title) ?? [])])];
  const days = dates.map(date => {
    const rows = visible.filter(r => r.slot.date === date).sort((a,b) => a.slot.time.localeCompare(b.slot.time));
    const meets = data.meets.filter(e => e.date <= date && e.end >= date);
    const choices = data.choices.filter(o => o.local.startsWith(date) && !slots.some(r =>
      o.event ? r.slot.planningEventId === o.id : r.match.sessionId === o.id));
    const rules = restrictions.filter(r => date >= r.start && date <= r.end);
    const rest = !rows.length && !choices.length && !meets.length && !rules.length && !expanded.includes(date);
    return { date, rows, meets, choices, rules, rest };
  });
  function add(date:string, original?:Slot, choice?:Calendar["choices"][number]) {
    const position = slots.some(r => r.slot.date === date && r.slot.position === "P1") ? "P2" : "P1";
    const slot: Slot = { time:position === "P1" ? "08:00" : "16:00", duration:60, volume:null, content:"",
      ...original, id:crypto.randomUUID(), date, position, sessionId:undefined, planningEventId:undefined };
    if (choice) {
      slot.time = choice.local.slice(11);
      slot.content = choice.title;
      if (choice.event) slot.planningEventId = choice.id;
      else slot.sessionId = choice.id;
    }
    edit({kind:"slot",slot});
  }
  function move(slot:Slot, date:string) {
    if (slot.sessionId || slot.planningEventId) return edit({kind:"slot",slot});
    const position = slots.some(r => r.slot.date === date && r.slot.position === slot.position)
      ? slot.position === "P1" ? "P2" : "P1" : slot.position;
    submit({kind:"save",slot:{...slot,date,position}});
  }
  const short = (d:string) => ["Dim.","Lun.","Mar.","Mer.","Jeu.","Ven.","Sam."][weekday(d)];
  const dateRange = (start:string,end:string) => {
    const fmt = (d:string,month:boolean,year:boolean) => new Date(d).toLocaleDateString("fr-CA",{
      day:"numeric",month:month?"short":undefined,year:year?"numeric":undefined,timeZone:"UTC"});
    return fmt(start,start.slice(0,7)!==end.slice(0,7),start.slice(0,4)!==end.slice(0,4))+" – "+fmt(end,true,true);
  };
  const priorityNames = { A:"Majeure", B:"Secondaire", C:"Mineure" };
  const changes = visible.filter(r => r.adapted);
  const choose = (p:PlanOption) => planHref(p,"week",week.number);
  function selectMember(p:PlanOption) {
    if (individual && !p.athleteId) {
      try { sessionStorage.setItem("week-athlete:"+group,plan.planId); } catch { /* navigation remains available */ }
    }
    router.push(choose(p),{scroll:false});
  }
  const eligible = editor?.kind === "prepare" && editor.id ? pending.filter(r => r.slot.id === editor.id) : pending;
  const mySlot = editor?.kind === "menu" ? editor.slot : undefined;
  const selectedRow = slots.find(r => r.slot.id === mySlot?.id);
  const groupOption = members.find(p => !p.athleteId);
  function lastAthlete() {
    try { return athletes.find(p => p.planId === sessionStorage.getItem("week-athlete:"+group)); }
    catch { return undefined; }
  }
  const athleteOption = individual ? plan : athletes[0];
  return <section className={css.week} aria-busy={busy}>
    <div className={blockStyles.heading+" "+css.toolbar} aria-busy={busy}>
      <h1>Planification de la semaine</h1>
      <div className={css.nav}>
        {adjacent(-1,"Semaine précédente",<ChevronLeft size={17}/>)}
        <select aria-label="Aller à la semaine" value={week.number} onChange={e => router.push(href(Number(e.target.value)),{scroll:false})}>
          {state.weeks.map(w => <option value={w.number} key={w.start}>Semaine {w.number}</option>)}
        </select>
        {adjacent(1,"Semaine suivante",<ChevronRight size={17}/>)}
      </div>
      <strong>{dateRange(dates[0],week.end)}</strong>
      {data.current === week.number && <span className={css.pill}>Semaine actuelle</span>}
      {state.block && <Link className={css.block} href={planHref(plan,"block",week.number,state.block.id)}>{state.block.name}{data.phase && " · "+data.phase}</Link>}
      <div className={css.toggle}>
        <button aria-pressed={!individual} disabled={!groupOption} onClick={() => groupOption && selectMember(groupOption)}>Groupe</button>
        <button aria-pressed={individual} disabled={!athleteOption} onClick={() => athleteOption && selectMember(lastAthlete() ?? athleteOption)}>Athlète</button>
      </div>
      <button disabled={!data.current} onClick={() => data.current && router.push(href(data.current))}>Aujourd’hui</button>
      <button disabled={state.weeks.length<2} onClick={() => edit({kind:"copy"})}><Copy size={16}/> Copier la semaine</button>
      <button className={css.primary} disabled={busy || !pending.length} onClick={() => edit({kind:"prepare"})}>
        <Plus size={17}/> Préparer {pending.length} séance{pending.length !== 1 && "s"}
      </button>
    </div>
    <div className={css.workspace} data-small={collapsed}>
      <aside className={css.roster}>
        <div className={css.bar}>{!collapsed && <h3>Athlètes</h3>}
          <button aria-label={collapsed ? "Afficher les athlètes" : "Réduire les athlètes"} onClick={() => collapse(!collapsed)}><PanelLeft size={18}/></button>
        </div>
        {!collapsed && <label><Search size={16}/><input type="search" aria-label="Rechercher un athlète" placeholder="Rechercher un athlète" value={query} onChange={e => setQuery(e.target.value)}/></label>}
        {members.filter(p => !p.athleteId || p.label.toLowerCase().includes(query.toLowerCase())).map(p => {
          const person = data.roster.find(r => r.id === p.planId);
          const count = person?.changes;
          const warning = person?.issue ?? (p.planId === plan.planId ? restrictions.map(r => r.instruction).join(" · ") : "");
          return <Link key={p.planId} href={choose(p)} onClick={e => {
            if (!p.athleteId && individual && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
              e.preventDefault();
              selectMember(p);
            }
          }} title={p.athleteId ? p.label : "Plan du groupe"}
            aria-current={p.planId === plan.planId ? "true" : undefined}>
            <b>{p.athleteId ? p.label.split(" ").map(v => v[0]).slice(0,2).join("") : <Users size={17}/>}</b>
            {!collapsed && <span>{p.athleteId ? p.label : "Plan du groupe"}
              {!!count && <small>{count} adaptation{count>1 && "s"}</small>}</span>}
            {!!warning && <span title={warning} aria-label={warning}><AlertCircle size={15}/></span>}
          </Link>;
        })}
        {!collapsed && <footer>{athletes.length} athlète{athletes.length !== 1 && "s"}</footer>}
      </aside>
      <div className={css.main}>
        <select className={css.mobile} aria-label="Plan du groupe ou athlète" value={plan.planId}
          onChange={e => selectMember(members.find(p => p.planId === e.target.value)!)}>
          {members.map(p => <option key={p.planId} value={p.planId}>{p.athleteId ? p.label : "Plan du groupe"}</option>)}
        </select>
        <div className={css.panel}>
          <div className={css.summary}>
            <strong>{individual ? "Volume individuel" : "Plongeons / athlète"}</strong>
            <span title="Volume initial de la saison">{amount(total.initial.volume)} planifiés</span>
            <span>{amount(total.adjusted.volume)} ajustés</span>
            <span title={total.partial ? "Données partielles" : "Journaux d’entraînement"}>{data.actual == null ? "—" : +data.actual.toFixed(1)} réalisés{total.partial && data.actual != null && "*"}</span>
            <span>{amount(total.sessions)} / {total.adjusted.sessions} séances</span>
            <span title="Durées des blocs des séances réalisées">Piscine {duration(data.minutes.pool)} · Sec {duration(data.minutes.dry)}</span>
            <button onClick={() => setOpen(!open)} aria-expanded={open}><CalendarDays size={15}/> Détails</button>
          </div>
          {open && <div className={css.notice}>
            <p>Plan v{data.revision} · {label(data.today)} · {total.partial ? "Données partielles" : "Séances vérifiées"} · Publié {amount(total.published.volume)} · Cible {amount(data.target)}</p>
            {!individual && <p>Réalisé moyen sur les athlètes contributeurs · Durée par séance · {total.absences} absences</p>}
            {data.focus && <p>Focus à sec · {data.focus}</p>}
            {data.meets.map(e => <p key={e.id}>{label(e.date)} · {e.title} {e.location}</p>)}
            <Link href={planHref(plan,"competitions",week.number,state.block?.id)}>Préparation compétition</Link>
          </div>}
          <div className={css.scroll} role="region" aria-label="Calendrier hebdomadaire" tabIndex={0}>
            <div className={css.days} style={{gridTemplateColumns:days.map(d => d.rest ? "3.6rem" : "minmax(12.4rem,1fr)").join(" ")}}>
              {days.map(({date,rows,choices,meets,rules,rest}) => {
                const active = rows.filter(r => r.applicable);
                const volume = active.length && active.every(r => r.adjusted != null) ? active.reduce((n,r) => n+(r.adjusted ?? 0),0) : null;
                return <section className={css.day} key={date} aria-label={label(date)} data-rest={rest} data-today={date === data.today}
                  onDragOver={e => e.preventDefault()} onDrop={e => {
                    e.preventDefault();
                    if (drag && drag.date !== date && rows.length < 2) move(drag,date);
                    setDrag(undefined);
                  }}>
                  {rest ? <button title="Ouvrir le jour de repos" onClick={() => expand([...expanded,date])}>
                    {short(date)}<br/>{Number(date.slice(-2))}<Bed size={20}/><Plus size={15}/>
                  </button> : <>
                    <header>
                      <h3>{short(date)} {Number(date.slice(-2))}</h3>
                      {rows.length ? <span className={css.pill}>{amount(volume)} plongeons</span> :
                        <button onClick={() => expand(expanded.filter(d => d !== date))}>Repos</button>}
                    </header>
                    {meets.map(e => <Link key={e.id} className={css.warning} href={planHref(plan,"competitions",week.number)}>{e.title}</Link>)}
                    {rules.map(r => <Link key={r.id} className={css.warning} href={href(week.number)+"&constraints=1"}>{r.status} · {r.instruction} {r.stale && " · À réévaluer"}</Link>)}
                    {rows.map(row => {
                      const { slot:s,match,adapted } = row;
                      const change = () => edit({kind:"slot",slot:s});
                      const end = new Date(Date.parse(date+"T"+s.time+"Z")+s.duration*60000).toISOString().slice(11,16);
                      const level = classifyVolume({...s,volume:row.adjusted ?? null},row.reference);
                      const objective = s.objectives?.[0];
                      const url = match.sessionId ? "/coach/sessions/"+match.sessionId : undefined;
                      const ready = ["READY","COMPLETED"].includes(match.state);
                      return <article key={s.id} className={css.card} draggable={!url && !s.planningEventId}
                        onDragStart={() => setDrag(s)} onDragEnd={() => setDrag(undefined)}>
                        <div className={css.line}>
                          <strong>{s.position}</strong>
                          {url ? <Link data-tone={ready?"mint":"blue"} href={url}>{states[match.state] ?? "Liée"}</Link> :
                            <span data-tone="blue">{match.state === "UNLINKED" || match.state === "SCHEDULED" ? "À préparer" : states[match.state]}</span>}
                          {adapted && <span data-tone="purple">Adapté</span>}
                          <button aria-label={"Modifier "+label(date)+" "+s.position} onClick={change}><Pencil size={14}/></button>
                          <button aria-label={"Actions "+label(date)+" "+s.position} onClick={() => edit({kind:"menu",slot:s})}><EllipsisVertical size={16}/></button>
                        </div>
                        <div className={css.time}><Clock size={14}/>{s.time} – {end}</div>
                        <div className={css.tags}>
                          <label data-tone={s.intensity === "Élevée" ? "red" : s.intensity === "Modérée" ? "gold" : s.intensity ? "mint" : "grey"}>
                            <Zap size={13}/>Int. {s.intensity?.toLowerCase() ?? "—"}
                            <select aria-label={"Intensité "+label(date)+" "+s.position} value={s.intensity ?? ""} disabled={busy}
                              onChange={e => submit({kind:"save",slot:{...s,intensity:(e.target.value || undefined) as Slot["intensity"]}})}>
                              <option value="">Non classée</option>{intensities.map(v => <option key={v}>{v}</option>)}
                            </select>
                          </label>
                          <button onClick={change} title="Plongeons par minute comparés au créneau de référence" data-tone={level === "élevé" ? "purple" : level === "modéré" ? "blue" : "grey"}>
                            <ChartColumn size={13}/>Vol. {level}</button>
                          <label className={css.type}>{s.sessionType ?? "+ Type"}
                            <select aria-label={"Type "+label(date)+" "+s.position} value={s.sessionType ?? ""} disabled={busy}
                              onChange={e => submit({kind:"save",slot:{...s,sessionType:(e.target.value || undefined) as Slot["sessionType"]}})}>
                              <option value="">Non classé</option>{sessionTypes.map(v => <option key={v}>{v}</option>)}
                            </select>
                          </label>
                        </div>
                        <button className={css.content} onClick={change}>
                          {s.dryland != null && s.dryland > 0 && <span>Sec {s.dryland} min</span>}
                          {s.dryland !== s.duration && <span>{s.dryland == null ? "Durée totale" : "Piscine"} {s.duration-(s.dryland ?? 0)} min {s.equipment?.join(" · ")}</span>}
                          <span>{s.content}</span>
                        </button>
                        {objective && <button data-priority={objective.priority} onClick={change}>{priorityNames[objective.priority]} · {objective.title}</button>}
                        <button className={css.pill} onClick={change} title={"Initial "+amount(row.reference?.volume)+" · Intention "+amount(s.volume)}>
                          {row.dives != null && (individual ? row.dives : row.done ? +(row.dives/row.done).toFixed(1) : "—")+" / "}
                          {row.applicable ? amount(row.adjusted)+" plongeons" : "Retiré"}
                        </button>
                        {row.people != null && (row.done || row.absent) ? <small>{amount(row.done)}/{row.people} réalisés · {amount(row.absent)} abs.</small> : null}
                        {match.date && match.date !== date && <small>Déplacée au {label(match.date)}</small>}
                      </article>;
                    })}
                    {choices.map(o => {
                      const sameTime = rows.find(r => r.match.state === "UNLINKED" && r.slot.time === o.local.slice(11));
                      return <button key={o.id} className={css.choice} disabled={!sameTime && rows.length>=2} onClick={() => {
                        if (!sameTime) return add(date,undefined,o);
                        const slot = {...sameTime.slot};
                        if (o.event) slot.planningEventId = o.id;
                        else slot.sessionId = o.id;
                        edit({kind:"slot",slot});
                      }}>
                      {o.local.slice(11)} · {o.title} · Lier</button>;})}
                    {rows.length < 2 && <button className={css.add} onClick={() => add(date)}><Plus size={15}/> Ajouter une séance</button>}
                  </>}
                </section>;
              })}
            </div>
          </div>
        </div>
        <section className={css.goals}>
          <div className={css.bar}>
            <h2>Objectifs de la semaine — {plan.label}</h2>
            {!!data.priorities.length && <span className={css.pill}>Hérités du bloc</span>}
            <button onClick={() => edit({kind:"goal"})}><Plus size={15}/> Objectif</button>
          </div>
          {!titles.length && <p>Aucun objectif cette semaine.</p>}
          {titles.map(title => {
            const goal = goals.find(g => g.title === title);
            const linked = visible.filter(r => r.slot.objectives?.some(o => o.title === title));
            const rank = linked[0]?.slot.objectives?.find(o => o.title === title)?.priority ?? goal?.priority;
            const personal = goal && data.goals.includes(goal);
            return <div key={title} className={css.objective}>
              <b data-priority={rank}>{rank ? priorityNames[rank] : "À prioriser"}</b>
              <button onClick={() => {
                if (goal && (personal || !individual)) edit({kind:"goal",goal});
                else if (linked.length) edit({kind:"slot",slot:linked[0].slot});
                else edit({kind:"goal"});
              }}>
                {title} <small>· {personal ? "Individuel" : goal ? "Groupe" : "Bloc"}</small>
              </button>
              <div><CalendarDays size={15}/>
                {linked.map(({slot}) => <button key={slot.id} onClick={() => edit({kind:"slot",slot})}>{short(slot.date)} {slot.position}</button>)}
                {!linked.length && <span>Non assigné</span>}
                <select aria-label={"Associer "+title} value="" onChange={e => {
                  const slot = slots.find(r => r.slot.id === e.target.value)?.slot;
                  if (slot) submit({kind:"save",slot:{...slot,objectives:[...slot.objectives ?? [],{title,priority:rank ?? "B"}]}});
                }}><option value="">+</option>
                  {visible.filter(r => !linked.includes(r)).map(({slot:s}) => <option key={s.id} value={s.id}>{label(s.date)} {s.position}</option>)}
                </select>
              </div>
              {goal && <span title={goal.evidence}>{amount(goal.baseline)} → {goal.target} {goal.unit} · {statuses[goal.status]}</span>}
            </div>;
          })}
          {individual && <div className={css.adaptations}><strong>Adaptations individuelles</strong>
            {changes.map(({slot:s}) => <button key={s.id} onClick={() => edit({kind:"slot",slot:s})}>{s.content} · {s.equipment?.join(" ")} · {amount(s.volume)} ({short(s.date)})</button>)}
            <Link href={href(week.number)+"&constraints=1"}>{restrictions.length ? "Restrictions · "+restrictions.length : "Restrictions et absences"}</Link>
          </div>}
        </section>
      </div>
    </div>
    {error && !editor && <p role="alert">{error} <button onClick={() => router.refresh()}>Actualiser</button></p>}
    <dialog ref={modal} className={css.dialog} aria-label="Modifier la semaine" onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => { setEditor(undefined); setReview(undefined); }}>
      <button className={css.close} aria-label="Fermer" disabled={busy} onClick={() => modal.current?.close()}><X size={18} /></button>
      <fieldset disabled={busy} key={editor?.kind}>
        {review ? <>
          <Confirmation {...review} confirm={() => send(review.command, review.preview.confirmation)} />
          <button onClick={() => setReview(undefined)}>Retour</button>
        </> : mySlot ? <div className={css.review}>
          <h2>{label(mySlot.date)} · {mySlot.position}</h2>
          <Button onClick={() => edit({kind:"slot",slot:mySlot})}>Modifier les intentions ou déplacer</Button>
          {selectedRow?.match.sessionId && <Link href={"/coach/sessions/"+selectedRow.match.sessionId}>Ouvrir la séance</Link>}
          {pending.some(r => r.slot.id === mySlot.id) && <Button onClick={() => edit({kind:"prepare",id:mySlot.id})}>Préparer la séance</Button>}
          <label>Dupliquer vers<select defaultValue="" onChange={e => add(e.target.value,mySlot)}>
            <option value="" disabled>Choisir une journée</option>
            {days.filter(d => d.rows.length<2).map(d => <option key={d.date} value={d.date}>{label(d.date)}</option>)}
          </select></label>
          {athletes.length > Number(individual) && <label>Copier les intentions vers un athlète
            <select defaultValue="" onChange={e => {
              const target = data.roster.find(r => r.id === e.target.value);
              if (target) send({ groupId:plan.groupId,planId:target.id,expected:target.revision,requestId:crypto.randomUUID(),
                week:week.number,change:{kind:"assign",id:mySlot.id,sourcePlan:plan.planId,sourceRevision:data.revision} });
            }}>
              <option disabled value="">Choisir un athlète</option>
              {athletes.filter(p => p.planId !== plan.planId && data.roster.some(v => v.id === p.planId))
                .map(p => <option key={p.planId} value={p.planId}>{p.label}</option>)}
            </select>
          </label>}
          {individual && selectedRow?.adapted && selectedRow.reference && <button onClick={() => submit({kind:"save",slot:selectedRow.reference!})}>Rétablir ce créneau du groupe</button>}
          <button onClick={() => submit({kind:"remove",id:mySlot.id})}>Retirer du plan</button>
        </div> : editor?.kind === "prepare" ? <form onSubmit={e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit({kind:"prepare",items:eligible.flatMap(({slot},i) => f.has("include"+i) ?
            [{id:slot.id,title:text(f,"title"+i),volume:text(f,"volume"+i)?Number(f.get("volume"+i)):null}] : [])});
        }}>
          <h2>Préparer les séances</h2>
          {restrictions.map(r => <p key={r.id}>{r.status} · {r.instruction}</p>)}
          {eligible.map(({slot:s,previous},i) => <section key={s.id}>
            <label><span><input type="checkbox" name={"include"+i} defaultChecked/> {label(s.date)} · {s.time} · {s.duration} min</span>
              <input required name={"title"+i} maxLength={200} defaultValue={s.content || data.priorities[0]}/></label>
            <p>{[s.sessionType,s.intensity,s.equipment?.join(", "),...(s.objectives?.map(o => o.title) ?? [])].filter(Boolean).join(" · ")}</p>
            {previous && previous.content !== s.content && <button type="button" title={previous.content} onClick={e => {
              const input = e.currentTarget.form?.elements.namedItem("title"+i);
              if (input instanceof HTMLInputElement) input.value = previous.content;
            }}>Reprendre le contenu du {label(previous.date)} · {previous.content}</button>}
            <label>Plongeons proposés<input name={"volume"+i} type="number" min="0" defaultValue={suggestions[applicable.findIndex(r => r.slot.id === s.id)] ?? ""}/></label>
            <button type="button" onClick={() => edit({kind:"slot",slot:s})}>Modifier les intentions</button>
          </section>)}
          <Button>Vérifier les brouillons</Button>
        </form> : editor?.kind === "copy" ? <form onSubmit={e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit({kind:"copy",source:Number(f.get("source")),destination:week.number,
            focus:f.has("focus"),types:f.has("types"),volume:f.has("volume"),intensity:f.has("intensity"),
            objectives:f.has("objectives"),drafts:f.has("drafts"),adaptations:f.has("adaptations"),schedule:f.has("schedule")});
        }}>
          <h2>Copier vers la semaine {week.number}</h2>
          <label>Semaine source<select name="source" defaultValue={week.number-1}>
            {state.weeks.filter(w => w.number !== week.number).map(w => <option key={w.start} value={w.number}>
              S{w.number} · {dateRange(w.start,w.end)}</option>)}
          </select></label>
          {Object.entries({schedule:"Horaires",focus:"Focus",types:"Types de séance",intensity:"Intensité",volume:"Volume",objectives:"Objectifs",adaptations:"Adaptations individuelles",drafts:"Nouveaux brouillons dans Séances"})
            .filter(([id]) => individual || id !== "adaptations").map(([id,title]) =>
            <label key={id}><span><input type="checkbox" name={id} defaultChecked={id!=="drafts"}/> {title}</span></label>)}
          <Button>Aperçu des conflits</Button>
        </form> : editor?.kind === "slot" ? <SlotForm key={editor.slot.id} data={data} slot={editor.slot} submit={submit} /> :
          editor?.kind === "goal" && <GoalForm key={editor.goal?.id} data={data} goal={editor.goal} submit={submit} />}
      </fieldset>
      {busy && <p role="status">Vérification…</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </section>;
}
