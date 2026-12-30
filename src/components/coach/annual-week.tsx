"use client";

import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { useDraftNotice } from "./use-season-editor";
import { useToast } from "@/components/ui/toast-provider";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Plus, X, Clock, Pencil, EllipsisVertical, Zap, Bed, Users, Search, AlertCircle, ChevronDown, Target, MoreHorizontal, Waves, Dumbbell, CircleCheck } from "lucide-react";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { editWeek } from "@/app/coach/planification/week-actions";
import type { readAnnualWeek, changeAnnualWeek } from "@/lib/annual-plan/service";
import { intensities, sessionTypes, type Goals } from "@/lib/annual-plan/contracts";
import { classifyVolume, daysOf, type Slot, type Change, type WeekCommand } from "@/lib/annual-plan/week";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import css from "./annual-week.module.css";

export type Calendar = Awaited<ReturnType<typeof readAnnualWeek>>["calendar"];
type Preview = NonNullable<Awaited<ReturnType<typeof changeAnnualWeek>>["preview"]>;
type Goal = Goals[number];
type Editor = { kind: "slot"; slot: Slot; anchor?: DOMRect } | { kind:"batch"; title?:string } | { kind:"members" } | { kind:"actions" } | { kind: "goal"; goal?: Goal; title?:string } | { kind: "copy" } | { kind:"prepare"; id?:string } | {kind:"menu"; slot:Slot};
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

const heights: Record<string,string> = {"1M":"1 m","3M":"3 m",PLT:"Tour"};
const heightCode = (gear:string) => {
  const name = gear.replace(/\s/g,"").toUpperCase().replace(/^TREMPLIN/,"");
  return ["TOUR","PLATEFORME"].includes(name) ? Object.keys(heights)[2] : name;
};
const priorityNames = { A:"Majeure", B:"Secondaire", C:"Mineure" };

function focusOf(slot: Slot) {
  return slot.content === slot.position ? "" : slot.content;
}

function SlotForm({ slot, data, submit, quick }: { slot: Slot; data: Calendar; submit: Submit; quick:boolean }) {
  const row = data.slots.find(r => r.slot.id === slot.id);
  const titles = [...new Set([...data.priorities,...(data.objective ? [data.objective] : []),...data.common,...data.goals,...(slot.objectives ?? [])]
    .map(v => typeof v === "string" ? v : v.title))];
  const [advanced, setAdvanced] = useState(!quick);
  const [focus, setFocus] = useState(focusOf(slot) || slot.objectives?.[0]?.title ||
    data.priorities[0] || data.objective || data.common[0]?.title || data.goals[0]?.title || "");
  const [intensity,setIntensity] = useState(slot.intensity);
  const [date, setDate] = useState(slot.date);
  const [gear, setGear] = useState(slot.equipment?.join(", ") ?? "");
  const options = data.choices.filter(o => o.local.startsWith(date) && !data.slots.some(other =>
    other.slot.id !== slot.id && (o.event ? other.slot.planningEventId === o.id : other.match.sessionId === o.id)));
  const linked = slot.sessionId ? "s:"+slot.sessionId : row?.match.sessionId ? "s:" + row.match.sessionId : slot.planningEventId ? "e:" + slot.planningEventId : "";
  const [association, setAssociation] = useState(linked);
  const key = (item: Calendar["choices"][number]) => (item.event ? "e:" : "s:") + item.id;
  const pending = row?.match.state === "SCHEDULED" && slot.planningEventId;
  const proposal = row?.proposal;
  const restricted = data.restrictions.some(r => r.status !== "Normal" && date >= r.start && date <= r.end);
  const [volume,setVolume] = useState(String(slot.volume ?? ""));
  const [priorities,setPriorities] = useState(() => new Map<string,Goal["priority"]>(slot.objectives?.map(o => [o.title,o.priority])));
  const rank = (title:string) => data.goals.find(g => g.title === title)?.priority ??
    data.common.find(g => g.title === title)?.priority ?? data.ranks[title] ?? "B";
  const gearList = gear === (slot.equipment?.join(", ") ?? "") ? slot.equipment ?? [] :
    gear.split(",").map(s => s.trim()).filter(Boolean);
  function priorityFor(title:string) {
    if (priorities.has(title)) return priorities.get(title);
    if (title === focus.trim() && title !== focusOf(slot)) return rank(title);
  }
  return <form onInvalid={e => {
    if (e.target instanceof HTMLElement && e.target.closest("[hidden]")) setAdvanced(true);
  }} onSubmit={event => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const ref = association && association === linked ? { sessionId: slot.sessionId, planningEventId: slot.planningEventId } :
      association.startsWith("s:") ? { sessionId: association.slice(2) } : association ? { planningEventId: association.slice(2) } : {};
    submit({ kind: "save", slot: {
      intensity,
      sessionType: (text(f,"type") || undefined) as Slot["sessionType"],
      dryland: text(f,"dryland") ? Number(f.get("dryland")) : undefined,
      objectives: !slot.objectives && !titles.some(priorityFor) ? undefined : titles.flatMap(title => {
        const priority = priorityFor(title);
        return priority ? [{title,priority}] : [];
      }),
      id: slot.id, date, position: text(f, "position") as Slot["position"], time: text(f, "time"),
      duration: Number(f.get("duration")), volume: text(f, "volume") ? Number(f.get("volume")) : null,
      equipment: gearList.length || slot.equipment ? gearList : undefined, content: focus.trim(), ...ref
    } });
  }}>
    <h2 className={quick ? css.sr : undefined}>{row ? "Modifier" : "Ajouter"} · {label(slot.date)} · {slot.position}</h2>
    {data.restrictions.filter(r => date >= r.start && date <= r.end).map(r => <p key={r.id}>
      {r.status} · {r.instruction} · Les modifications nécessitent une réévaluation.
    </p>)}
    <div className={css.quickFields}>
      <label>Focus<input required maxLength={200} value={focus} list="week-focus"
        onChange={e => setFocus(e.target.value)} placeholder="Focus principal"/></label>
      <datalist id="week-focus">{titles.map(t => <option key={t} value={t}/>)}</datalist>
      <div><b>Hauteur</b><div className={css.segment}>
        {Object.entries(heights).map(([code,title]) => {
          const chosen = gearList.some(item => heightCode(item) === code);
          return <button key={code} type="button" aria-pressed={chosen}
            onClick={() => setGear((chosen ? gearList.filter(v => heightCode(v) !== code) : [...gearList,code]).join(", "))}>{title}</button>;
        })}
      </div></div>
      <label>Volume<input name="volume" type="number" aria-label="Volume en plongeons" min="0" value={volume}
        onChange={e => setVolume(e.target.value)} /></label>
      {!restricted && proposal != null && slot.volume == null && <button type="button" className={css.suggest} onClick={() => setVolume(String(proposal))}>
        Suggestion selon la durée · {proposal}</button>}
      <div><b>Intensité</b><div className={css.segment}>
        {intensities.map((v,i) => <button type="button" key={v} data-level={i} title={v} aria-label={v} aria-pressed={intensity === v}
          onClick={() => setIntensity(intensity === v ? undefined : v)}><Zap size={16}/></button>)}
      </div></div>
    </div>
    <div hidden={!advanced} className={css.advanced}>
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
      <button type="button" aria-pressed={gearList.includes("Muscu")}
        onClick={() => setGear((gearList.includes("Muscu") ? gearList.filter(v => v !== "Muscu") : [...gearList,"Muscu"]).join(", "))}>Muscu</button>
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
    <div className={css.fields}>
      <label>Type<select name="type" defaultValue={slot.sessionType}>
        <option value="">Non classé</option>{sessionTypes.map(t => <option key={t}>{t}</option>)}
      </select></label>
      <label>À sec (min)<input name="dryland" type="number" min="0" max="1440" defaultValue={slot.dryland}/></label>
    </div>
    {titles.map(title => <label key={title}>{title}
      <select value={priorityFor(title) ?? ""}
        onChange={e => setPriorities(new Map(priorities).set(title,e.target.value as Goal["priority"]))}>
        <option value="">Non associé</option>
        {Object.entries(priorityNames).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>)}
    <label>Lier une séance ou un horaire du jour<select value={association} onChange={e => setAssociation(e.target.value)}>
      <option value="">Sans lien</option>
      {linked && !options.some(o => key(o) === linked) && date === slot.date && <option value={linked}>Lien actuel</option>}
      {options.map(o => <option key={key(o)} value={key(o)}>{o.local.slice(11)} · {o.title} {o.event && "· Horaire"}</option>)}
    </select></label>
    {date !== slot.date && linked && !association && <p>Le changement de date retire la liaison. Vérifiez les séances du nouveau jour.</p>}
    {row && <p>Retirer le lien ou le créneau conserve la séance et son horaire.</p>}
    {row && <Button type="button" variant="outline" onClick={() => submit({ kind: "remove", id: slot.id })}>Supprimer le créneau</Button>}
    {row?.match.sessionId ? <Link href={"/coach/sessions/" + row.match.sessionId}>Ouvrir la séance liée →</Link> :
      pending ? <Link href={createUrl(pending)}>Continuer dans Séances →</Link> :
      row?.match.state === "UNLINKED" && <Button variant="outline" type="button"
        onClick={() => submit({ kind: "schedule", id: slot.id })}>Créer une séance pour le créneau enregistré</Button>}
    </div>
    <div className={css.bottom}>
      <button type="button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>{advanced ? "Moins d’options" : "Plus d’options"}</button>
      <Button type="submit">Appliquer</Button>
    </div>
  </form>;
}

function GoalForm({ goal, title, data, submit }: { goal?: Goal; title?:string; data: Calendar; submit: Submit }) {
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
    <label>Intitulé<input name="title" required maxLength={200} defaultValue={goal?.title ?? title} /></label>
    <label>Priorité<select name="priority" defaultValue={goal?.priority ?? "B"}>
      <option value="A">{priorityNames.A}</option><option value="B">{priorityNames.B}</option><option value="C">{priorityNames.C}</option>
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

function BatchForm({ rows,titles,title,rank,submit }: {
  rows: Calendar["slots"]; titles:string[]; title?:string; rank?:Goal["priority"]; submit:Submit;
}) {
  const [chosen,setChosen] = useState(title ?? "");
  const [distribute,distributeVolume] = useState(false);
  const [message,setMessage] = useState("");
  const [ids,setIds] = useState<string[]>([]);
  const selected = rows.filter(r => ids.includes(r.slot.id));
  return <form onSubmit={event => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const content = text(f,"content") || undefined;
    const sessionType = text(f,"type") as Slot["sessionType"];
    const intensity = text(f,"intensity") as Slot["intensity"];
    if (!ids.length || !(content || chosen || sessionType || intensity || distribute))
      return setMessage("Sélectionnez les séances et les intentions à appliquer.");
    if (distribute && selected.every(r => r.proposal == null))
      return setMessage("Sélectionnez au moins une séance avec un volume proposé.");
    submit({kind:"batch",ids,content,sessionType:sessionType || undefined,intensity:intensity || undefined,distribute,
      objective:chosen ? { title:chosen,priority:text(f,"rank") as "A"|"B"|"C" } : undefined});
  }}>
    <h2>Modifier plusieurs séances</h2>
    <label>Associer une priorité<select value={chosen} onChange={e => setChosen(e.target.value)}>
      <option value="">Aucune modification</option>{titles.map(t => <option key={t}>{t}</option>)}
    </select></label>
    {chosen && <label>Importance<select name="rank" defaultValue={rank ?? "B"}>
      {Object.entries(priorityNames).map(([v,name]) => <option value={v} key={v}>{name}</option>)}
    </select></label>}
    <label>Remplacer le focus<input name="content" maxLength={200} placeholder="Conserver le focus de chaque séance"/></label>
    <div className={css.fields}>
      <label>Type<select name="type"><option value="">Conserver</option>{sessionTypes.map(v => <option key={v}>{v}</option>)}</select></label>
      <label>Intensité<select name="intensity"><option value="">Conserver</option>{intensities.map(v => <option key={v}>{v}</option>)}</select></label>
    </div>
    {rows.some(r => r.proposal != null) && <label><span><input type="checkbox" checked={distribute}
      onChange={e => {
        distributeVolume(e.target.checked);
        if (e.target.checked && !ids.length) setIds(rows.filter(r => r.proposal != null).map(r => r.slot.id));
      }}/> Répartir les volumes manquants au prorata du temps en piscine</span></label>}
    <button type="button" onClick={() => setIds(ids.length === rows.length ? [] : rows.map(r => r.slot.id))}>
      {ids.length === rows.length ? "Tout désélectionner" : "Tout sélectionner"}</button>
    {rows.map(({slot:s,proposal,adjusted,adapted}) => <label key={s.id}><span>
      <input type="checkbox" checked={ids.includes(s.id)} onChange={e => setIds(e.target.checked ? [...ids,s.id] : ids.filter(id => id !== s.id))}/>
      {" "+label(s.date)+" · "+s.time+" · "+s.content}{adapted && " · Adapté"}
      {adjusted != null ? " · "+adjusted+" plong." : proposal != null && " · Suggestion "+proposal}
    </span></label>)}
    {message && <p role="alert">{message}</p>}
    <Button>Vérifier la sélection</Button>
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
    change.kind === "batch" ? "Modifier "+change.ids.length+" séances" :
    change.kind === "notes" ? "Enregistrer le bilan de la semaine" :
    change.kind === "prepare" ? "Créer les brouillons dans Séances" : change.kind === "goal" ? change.goal.title : label(change.slot.date) + " · " + change.slot.position + " · " + change.slot.time + " · " + change.slot.content;
  return <div className={css.review}>
    <h2>{title}</h2>
    {change.kind === "notes" && <p>{change.notes || "Retirer le bilan de cette semaine"}</p>}
    {change.kind === "batch" && <p>{[change.content,change.objective?.title,change.sessionType,change.intensity,
      change.distribute && "Répartir les volumes manquants"].filter(Boolean).join(" · ")}</p>}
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
  const { notify } = useToast();
  const modal = useRef<HTMLDialogElement>(null);
  const [metrics, showMetrics] = useState(false);
  const [query,setQuery] = useState("");
  const [allTitles,showTitles] = useState(false);
  const [tracking,showTracking] = useState(false);
  const trackingPanel = useRef<HTMLDetailsElement>(null);
  const [editor, setEditor] = useState<Editor>();
  const [review, setReview] = useState<{ command: WeekCommand; preview: Preview }>();
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const dates = daysOf(week, data.from);
  const href = (n: number) => planHref(plan, "week", n, state.blockFor(n)?.id);
  const anchor = editor?.kind === "slot" && !review ? editor.anchor : undefined;
  useLayoutEffect(() => {
    const el = modal.current;
    if (!el || !anchor) return;
    const rect = anchor;
    function position() {
      if (!el) return;
      const {width,height} = el.getBoundingClientRect();
      const left = Math.max(8,Math.min(rect.left + rect.width/2-width/2,innerWidth-width-8));
      const below = rect.bottom + 10;
      const top = below + height < innerHeight - 8 ? below :
        rect.top > height+10 ? rect.top-height-10 : Math.max(8,innerHeight-height-8);
      el.style.setProperty("--left",left+"px");
      el.style.setProperty("--top",top+"px");
    }
    const observer = new ResizeObserver(position);
    observer.observe(el);
    position();
    window.addEventListener("resize",position);
    return () => { observer.disconnect(); window.removeEventListener("resize",position); };
  },[anchor]);
  function edit(value: Editor) {
    setEditor(value);
    setReview(undefined);
    setError("");
    if (!modal.current?.open) modal.current?.showModal();
    requestAnimationFrame(() => {
      const el = modal.current;
      if (!el?.open) return;
      el.scrollTop = 0;
      if (value.kind === "slot" || value.kind === "members")
        el.querySelector<HTMLInputElement>("input[list],input[type=search]")?.select();
    });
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
        modal.current?.scrollTo(0,0);
        return;
      }
      modal.current?.close();
      if (!plan.athleteId && command.change.kind !== "assign") recorded(command,!answer.result.eventId && command.change.kind !== "prepare" && !(command.change.kind === "copy" && command.change.drafts));
      if (plan.athleteId && command.change.kind === "save") notify("Séance enregistrée.", "success");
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
  const currentWeek = state.weeks.find(w => w.number === data.current);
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
  const pending = visible.filter(r => r.applicable && r.slot.duration >= 15 && r.slot.duration <= 600 &&
    !r.match.sessionId && ["UNLINKED","SCHEDULED"].includes(r.match.state)
    && !data.choices.some(o => o.local === r.slot.date+"T"+r.slot.time && o.id !== r.slot.planningEventId));
  const applicable = visible.filter(r => r.applicable);
  const distributed = applicable.reduce((sum,r) => sum + (r.adjusted ?? 0),0);
  const missing = applicable.filter(r => (!focusOf(r.slot) && !r.slot.objectives?.length) ||
    r.adjusted == null && r.slot.duration > (r.slot.dryland ?? 0));
  const defined = applicable.length - missing.length;
  const percent = applicable.length ? Math.round(100 * defined / applicable.length) : 0;
  const planned = applicable.length > 0 && !missing.length;
  const sessionsLabel = (n:number) => n === 1 ? "séance définie" : "séances définies";
  const excess = data.target == null ? 0 : distributed - data.target;
  function details() {
    showTracking(true);
    requestAnimationFrame(() => trackingPanel.current?.scrollIntoView({block:"start"}));
  }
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
  const changes = visible.filter(r => r.adapted);
  const choose = (p:PlanOption) => planHref(p,"week",week.number);
  const rankOf = (title:string) => goals.find(g => g.title === title)?.priority ?? data.ranks[title] ??
    visible.flatMap(r => r.slot.objectives ?? []).find(o => o.title === title)?.priority;
  const highlights = [...new Set([...data.priorities,...goals.map(g => g.title)])];
  const roster = members.filter(p => p.athleteId || p.planId === group).map(p => ({
    p, person:data.roster.find(r => r.id === p.planId)
  }));
  const eligible = editor?.kind === "prepare" && editor.id ? pending.filter(r => r.slot.id === editor.id) : pending;
  const mySlot = editor?.kind === "menu" ? editor.slot : undefined;
  const selectedRow = slots.find(r => r.slot.id === mySlot?.id);
  return <section className={css.week} aria-busy={busy}>
    <div className={css.toolbar}>
      <h1 className={css.sr}>Planification de la semaine</h1>
      <div className={css.nav}>
        {adjacent(-1,"Semaine précédente",<ChevronLeft size={17}/>)}
        <select aria-label="Aller à la semaine" value={week.number} onChange={e => router.push(href(Number(e.target.value)),{scroll:false})}>
          {state.weeks.map(w => <option value={w.number} key={w.start}>Semaine {w.number}</option>)}
        </select>
        {adjacent(1,"Semaine suivante",<ChevronRight size={17}/>)}
        <button type="button" className={css.goToday}
          disabled={!currentWeek || currentWeek.number === week.number}
          title={currentWeek ? "Revenir à la semaine "+currentWeek.number : "Aucune semaine active dans ce plan"}
          onClick={() => currentWeek && router.push(href(currentWeek.number), { scroll:false })}>
          Aujourd’hui
        </button>
      </div>
      <strong>{dateRange(dates[0],week.end)}</strong>
      {data.current === week.number && <span className={css.pill}>En cours</span>}
      <button className={css.member} onClick={() => { setQuery(""); edit({kind:"members"}); }} aria-haspopup="dialog">
        <Users size={17}/><span>{individual ? plan.label : "Plan du groupe"}</span>
        <ChevronDown size={16}/>
      </button>
      <button disabled={state.weeks.length<2} onClick={() => edit({kind:"copy"})}><Copy size={16}/> Copier</button>
      <button className={css.primary} disabled={busy || !pending.length} onClick={() => edit({kind:"prepare"})}>
        Préparer {pending.length} séance{pending.length !== 1 && "s"}
      </button>
    </div>
    <div className={css.bar}>
      <strong>Priorités du bloc</strong>
      {(allTitles ? highlights : highlights.slice(0,3)).map(title => <button key={title} data-priority={rankOf(title) ?? "none"}
        title={[rankOf(title) && priorityNames[rankOf(title)!],title].filter(Boolean).join(" · ")} onClick={() => edit({kind:"batch",title})}>{title}</button>)}
      {highlights.length>3 && <button onClick={() => showTitles(!allTitles)}>{allTitles ? "Réduire" : "+"+(highlights.length-3)}</button>}
      <button className={css.square} aria-label="Ajouter une priorité hebdomadaire" onClick={() => edit({kind:"goal"})}><Plus size={16}/></button>
      {data.target != null && <span>Objectif · <strong>{data.target} plongeons{!individual && " / athlète"}</strong></span>}
      <button className={css.link} aria-expanded={metrics} onClick={() => showMetrics(!metrics)}>Détails</button>
    </div>
    {metrics && <div className={css.notice}>
      {state.block && <Link href={planHref(plan,"block",week.number,state.block.id)}>{state.block.name}{data.phase && " · "+data.phase}</Link>}
      {data.objective && <p>{data.objective}</p>}
      {visible.map(({slot,reference,adjusted,dives,done,people,absent,match}) => {
        const level = classifyVolume({...slot,volume:adjusted ?? null},reference);
        return <p key={slot.id}><strong>{label(slot.date)} · {slot.time}</strong> · {states[match.state] ?? match.state}
          {" · Intention "+amount(slot.volume)+" · Ajusté "+amount(adjusted)}
          {level !== "—" && " · Volume "+level}
          {dives != null && " · Réalisé "+dives}
          {people != null && " · "+amount(done)+"/"+people+" présences · "+amount(absent)+" absences"}
          {slot.dryland != null && " · À sec "+duration(slot.dryland)}
          {" · Piscine "+duration(slot.duration-(slot.dryland ?? 0))}
        </p>;
      })}
      <button onClick={details}>Objectifs et suivi</button>
    </div>}
    <div className={css.panel} data-editing={!!anchor}>
          <div className={css.scroll} role="region" aria-label="Calendrier hebdomadaire" tabIndex={0}>
            <div className={css.days} style={{gridTemplateColumns:days.map(d => d.rest ? "minmax(5.25rem,.43fr)" : "minmax(var(--session-width,10rem),1fr)").join(" ")}}>
              {days.map(({date,rows,choices,meets,rules,rest}) => {
                const canAdd = slots.filter(r => r.slot.date === date).length < 2;
                const scheduled = rows.filter(r => r.applicable);
                const count = scheduled.filter(r => !missing.includes(r)).length;
                const dayStatus = !count ? "none" : count === scheduled.length ? "full" : "partial";
                const today = date === data.today;
                const badge = today && <span className={css.today}>Aujourd’hui</span>;
                return <section className={css.day} key={date} aria-label={label(date)} data-rest={rest} data-today={today} aria-current={today ? "date" : undefined}
                  onDragOver={e => e.preventDefault()} onDrop={e => {
                    e.preventDefault();
                    if (drag && drag.date !== date && canAdd) move(drag,date);
                    setDrag(undefined);
                  }}>
                  {rest ? <button className={css.rest} title="Ouvrir le jour de repos" onClick={() => expand([...expanded,date])}>
                    <strong>{short(date)} {Number(date.slice(-2))}</strong>{badge}<span><Bed size={16}/> Repos</span>
                  </button> : <>
                    <header>
                      <h3>{short(date)} {Number(date.slice(-2))}
                        <span className={css.dot} data-state={dayStatus} role="img"
                          aria-label={scheduled.length ? count+" sur "+scheduled.length+" "+sessionsLabel(scheduled.length) : "Aucune séance prévue"}/>
                        {badge}
                      </h3>
                      {canAdd && <button aria-label={"Ajouter une séance "+label(date)} onClick={() => add(date)}><Plus size={17}/></button>}
                    </header>
                    {!rows.length && !choices.length && !meets.length && !rules.length && <button
                      onClick={() => expand(expanded.filter(d => d !== date))}>Repos</button>}
                    {meets.map(e => <Link key={e.id} className={css.warning} href={planHref(plan,"competitions",week.number)}>{e.title}</Link>)}
                    {rules.map(r => <Link key={r.id} className={css.warning} href={href(week.number)+"&constraints=1"}>{r.status} · {r.instruction} {r.stale && " · À réévaluer"}</Link>)}
                    {rows.map(row => {
                      const { slot:s,match,adapted } = row;
                      const change = (e: React.MouseEvent<HTMLButtonElement>) =>
                        edit({kind:"slot",slot:s,anchor:e.currentTarget.getBoundingClientRect()});
                      const end = new Date(Date.parse(date+"T"+s.time+"Z")+s.duration*60000).toISOString().slice(11,16);
                      const focus = focusOf(s) || s.objectives?.[0]?.title;
                      const url = match.sessionId ? "/coach/sessions/"+match.sessionId : undefined;
                      const complete = row.applicable && !missing.includes(row);
                      const priority = focus ? s.objectives?.find(o => o.title === focus)?.priority ?? rankOf(focus) : undefined;
                      const dry = s.dryland === s.duration;
                      const Icon = dry ? Dumbbell : Waves;
                      const category = dry ? "À sec" : s.dryland ? "Mixte" : "Piscine";
                      const hasVolume = row.applicable && row.adjusted != null;
                      const showTags = s.equipment?.length || hasVolume || s.intensity || s.sessionType || adapted;
                      return <article key={s.id} className={css.card} draggable={!url && !s.planningEventId}
                        onDragStart={() => setDrag(s)} onDragEnd={() => setDrag(undefined)}>
                        <div className={css.time}>
                          <Clock size={15}/>{s.time} – {end}
                          <button aria-label={"Actions "+label(date)+" "+s.position} onClick={() => edit({kind:"menu",slot:s})}><EllipsisVertical size={16}/></button>
                        </div>
                        <button id={"week-slot-"+s.id} className={css.content} onClick={change} disabled={busy}
                          data-empty={!focus && row.applicable} data-priority={row.applicable ? priority : undefined}>
                          <strong>
                            <Icon size={19} aria-hidden="true"/>
                            <span>{focus && <span className={css.sr}>{category} · </span>}{focus || category}</span>
                            {focus && <Pencil size={14} aria-hidden="true"/>}
                          </strong>
                          {showTags ? (
                            <span className={css.tags}>
                              {s.equipment?.map(v => <span key={v}>{heights[heightCode(v)] ?? v}</span>)}
                              {hasVolume && <span>{row.adjusted} plong.</span>}
                              {s.intensity && <span data-intensity={s.intensity} title={"Intensité "+s.intensity.toLowerCase()}>
                                <Zap size={14} fill="currentColor" aria-hidden="true"/> Int. {s.intensity.toLowerCase()}</span>}
                              {s.sessionType && <span>{s.sessionType}</span>}
                              {adapted && <span data-tone="purple">Adapté</span>}
                            </span>
                          ) : null}
                          {!row.applicable ? <span>Retirée</span> : complete ?
                            <span className={css.defined}>Définie</span> :
                            <span className={css.define}><Plus size={15}/>{focus ? "Compléter la séance" : "Définir la séance"}</span>}
                        </button>
                        {url ? <Link className={css.status} data-state={match.state} href={url}>{states[match.state] ?? "Liée"} ↗</Link> :
                          !["UNLINKED","SCHEDULED"].includes(match.state) && <small>{states[match.state]}</small>}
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
                  </>}
                </section>;
              })}
            </div>
          </div>
      <div className={css.progress} data-planned={planned}>
        <div className={css.planning} aria-live="polite">
          <strong>{defined}/{applicable.length} {sessionsLabel(applicable.length)}</strong>
          <progress value={defined} max={applicable.length || 1} aria-label="Planification de la semaine"/>
          <span>{percent} %</span>
        </div>
        <strong>{distributed}{data.target != null && " / "+data.target} {distributed === 1 ? "plongeon réparti" : "plongeons répartis"}</strong>
        {excess>0 && <span className={css.warning}>+{excess} au-dessus de la cible</span>}
        {planned && <span className={css.success}><CircleCheck size={16}/> Semaine planifiée</span>}
        {!!missing.length && <button onClick={() => {
          const slot = missing[0].slot;
          const trigger = document.getElementById("week-slot-"+slot.id);
          trigger?.scrollIntoView({block:"nearest",inline:"nearest"});
          edit({kind:"slot",slot,anchor:trigger?.getBoundingClientRect()});
        }}>{missing.length} à compléter</button>}
        <button className={css.more} aria-label="Actions de la semaine" onClick={() => edit({kind:"actions"})}><MoreHorizontal size={19}/></button>
      </div>
    </div>
    <div className={css.folds}>
      <details>
        <summary><Users size={18}/> Adaptations individuelles <small>{athletes.length} athlète{athletes.length!==1 && "s"}</small><ChevronDown size={18}/></summary>
        <div className={css.adaptations}>
          {roster.filter(({p}) => p.athleteId).map(({p,person}) =>
            <Link key={p.planId} href={choose(p)} aria-current={p.planId === plan.planId ? "true" : undefined}>
              <strong>{p.label}</strong>
              {person && <span>{person.changes} adaptation{person.changes>1 && "s"}</span>}
              {person?.issue && <span className={css.warning}>{person.issue}</span>}
              <span>{p.planId === plan.planId ? "Sélectionné" : "Personnaliser →"}</span>
            </Link>)}
          {!athletes.length && <p>Aucun plan individuel rattaché.</p>}
          {individual && <>
            <strong>{data.inherited ? "Créneaux hérités du groupe" : "Plan individuel"} · {plan.label}</strong>
            {changes.map(({slot:s,reference}) => <div key={s.id}>
              <button onClick={() => edit({kind:"slot",slot:s})}>{short(s.date)} · {s.time} · {s.content} · {amount(s.volume)}</button>
              {reference && <button onClick={() => submit({kind:"save",slot:reference})}>Rétablir le groupe</button>}
            </div>)}
            <Link href={href(week.number)+"&constraints=1"}>{restrictions.length ? "Restrictions · "+restrictions.length : "Restrictions et absences"}</Link>
          </>}
        </div>
      </details>
      <details ref={trackingPanel} open={tracking} onToggle={e => showTracking(e.currentTarget.open)}>
        <summary><Target className={css.trackingIcon} size={18}/> Objectifs et suivi<ChevronDown size={18}/></summary>
        <section className={css.goals}>
          <div className={css.head}>
            <h2>Objectifs de la semaine</h2>
            <button onClick={() => edit({kind:"goal"})}><Plus size={15}/> Objectif</button>
          </div>
          {!titles.length && <p>Aucun objectif cette semaine.</p>}
          {titles.map(title => {
            const goal = goals.find(g => g.title === title);
            const linked = visible.filter(r => r.slot.objectives?.some(o => o.title === title));
            const rank = rankOf(title);
            const personal = goal && data.goals.includes(goal);
            return <div key={title} className={css.objective}>
              <b data-priority={rank}>{rank ? priorityNames[rank] : "À prioriser"}</b>
              <button onClick={() => {
                if (goal && (personal || !individual)) edit({kind:"goal",goal});
                else if (linked.length) edit({kind:"slot",slot:linked[0].slot});
                else edit({kind:"goal",title});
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
          <div className={css.summary}>
            <strong>{individual ? "Volume individuel" : "Plongeons / athlète"}</strong>
            <span title="Volume initial de la saison">{amount(total.initial.volume)} planifiés</span>
            <span>{amount(total.adjusted.volume)} ajustés</span>
            <span title={total.partial ? "Données partielles" : "Journaux d’entraînement"}>{data.actual == null ? "—" : +data.actual.toFixed(1)} réalisés{total.partial && data.actual != null && "*"}</span>
            <span>{amount(total.sessions)} / {total.adjusted.sessions} séances</span>
            <span title="Durées des blocs des séances réalisées">Piscine {duration(data.minutes.pool)} · Sec {duration(data.minutes.dry)}</span>
          </div>
          <div className={css.notice}>
            <p>Plan v{data.revision} · {label(data.today)} · {total.partial ? "Données partielles" : "Séances vérifiées"} · Publié {amount(total.published.volume)} · Cible {amount(data.target)}</p>
            {!individual && <p>Réalisé moyen sur les athlètes contributeurs · Durée par séance · {total.absences} absences</p>}
            {data.focus && <p>Focus à sec · {data.focus}</p>}
            {data.meets.map(e => <p key={e.id}>{label(e.date)} · {e.title} {e.location}</p>)}
            <Link href={planHref(plan,"competitions",week.number,state.block?.id)}>Préparation compétition</Link>
          </div>
          <form className={css.notes} onSubmit={e => {
            e.preventDefault();
            submit({kind:"notes",notes:text(new FormData(e.currentTarget),"notes")});
          }}>
            {individual && data.volumesInherited && <p>Enregistrer ce bilan personnalise les volumes de la saison pour cet athlète.</p>}
            <label>Notes et bilan hebdomadaire<textarea name="notes" maxLength={2000} defaultValue={data.notes}/></label>
            <button disabled={busy}>Enregistrer le bilan</button>
          </form>
        </section>
      </details>
    </div>
    {error && !editor && <p role="alert">{error} <button onClick={() => router.refresh()}>Actualiser</button></p>}
    <dialog ref={modal} className={css.dialog} data-quick={!!anchor} aria-label={anchor ? "Intentions de la séance" : "Modifier la semaine"} onClick={e => {
      if (!busy && e.target === e.currentTarget && anchor) modal.current?.close();
    }} onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => { setEditor(undefined); setReview(undefined); }}>
      <button className={css.close} hidden={!!anchor} aria-label="Fermer" disabled={busy} onClick={() => modal.current?.close()}><X size={18} /></button>
      <fieldset disabled={busy} key={editor?.kind}>
        <div hidden={!!review}>
        {editor?.kind === "members" ? <>
          <h2>Plan du groupe ou athlète</h2>
          <label className={css.search}><Search size={16}/><input type="search" placeholder="Rechercher un athlète"
            aria-label="Rechercher un athlète" value={query} onChange={e => setQuery(e.target.value)}/></label>
          {roster.filter(({p}) => !p.athleteId || p.label.toLowerCase().includes(query.trim().toLowerCase())).map(({p,person}) =>
            <Link key={p.planId} className={css.person} href={choose(p)} aria-current={p.planId === plan.planId ? "true" : undefined}>
              <b>{p.athleteId ? p.label.split(" ").map(v => v[0]).slice(0,2).join("") : <Users size={16}/>}</b>
              {p.athleteId ? p.label : "Plan du groupe"}
              {person && <small>{person.changes} adaptation{person.changes>1 && "s"}</small>}
              {person?.issue && <span title={person.issue} aria-label={person.issue}><AlertCircle size={15}/></span>}
            </Link>)}
        </> : editor?.kind === "actions" ? <div className={css.review}>
          <h2>Actions de la semaine</h2>
          <button disabled={!applicable.length} onClick={() => edit({kind:"batch"})}>Modifier plusieurs séances · Répartir le volume</button>
          <button disabled={!data.current} onClick={() => data.current && router.push(href(data.current))}>Aujourd’hui</button>
          {state.block && <Link href={planHref(plan,"block",week.number,state.block.id)}>{state.block.name}</Link>}
        </div> : editor?.kind === "batch" ? <BatchForm rows={applicable} titles={titles} title={editor.title}
          rank={editor.title ? rankOf(editor.title) : undefined} submit={submit}/> : mySlot ? <div className={css.review}>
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
          if (!eligible.some((_,i) => f.has("include"+i))) return setError("Sélectionnez une séance à préparer.");
          submit({kind:"prepare",items:eligible.flatMap(({slot},i) => f.has("include"+i) ?
            [{id:slot.id,title:text(f,"title"+i),volume:text(f,"volume"+i)?Number(f.get("volume"+i)):null}] : [])});
        }}>
          <h2>Préparer les séances</h2>
          {restrictions.map(r => <p key={r.id}>{r.status} · {r.instruction}</p>)}
          {eligible.map(({slot:s,previous,adjusted,proposal},i) => <section key={s.id}>
            <label><span><input type="checkbox" name={"include"+i} defaultChecked onChange={e => {
                for (const field of e.currentTarget.closest("section")!.querySelectorAll<HTMLInputElement>("input:not([type=checkbox])"))
                  field.disabled = !e.target.checked;
              }}/> {label(s.date)} · {s.time} · {s.duration} min</span>
              <input required name={"title"+i} maxLength={200} defaultValue={focusOf(s) || s.objectives?.[0]?.title || data.priorities[0] || data.objective}/></label>
            <p>{[s.sessionType,s.intensity,s.equipment?.join(", "),...(s.objectives?.map(o => o.title) ?? [])].filter(Boolean).join(" · ")}</p>
            {previous && previous.content !== s.content && <button type="button" title={previous.content} onClick={e => {
              const input = e.currentTarget.form?.elements.namedItem("title"+i);
              if (input instanceof HTMLInputElement) input.value = previous.content;
            }}>Reprendre le contenu du {label(previous.date)} · {previous.content}</button>}
            <label>Plongeons proposés<input name={"volume"+i} type="number" min="0" max={data.limited.includes(s.id) ? adjusted ?? undefined : undefined} defaultValue={adjusted ?? proposal ?? ""}/></label>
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
        </form> : editor?.kind === "slot" ? <SlotForm key={editor.slot.id} quick={!!editor.anchor} data={data} slot={editor.slot} submit={submit} /> :
          editor?.kind === "goal" && <GoalForm title={editor.title} key={editor.goal?.id} data={data} goal={editor.goal} submit={submit} />}
        </div>
        {review && <>
          <Confirmation {...review} confirm={() => send(review.command, review.preview.confirmation)} />
          <button onClick={() => !editor ? modal.current?.close() : setReview(undefined)}>Retour</button>
        </>}
      </fieldset>
      {busy && <p role="status">Vérification…</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </section>;
}
