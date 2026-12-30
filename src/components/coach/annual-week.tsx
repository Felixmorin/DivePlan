"use client";

import { useRef, useState, useTransition } from "react";
import { useDraftNotice } from "./use-season-editor";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Plus, X } from "lucide-react";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { editWeek } from "@/app/coach/planification/week-actions";
import type { readAnnualWeek, changeAnnualWeek } from "@/lib/annual-plan/service";
import type { Goals } from "@/lib/annual-plan/contracts";
import { daysOf, type Slot, type Change, type WeekCommand } from "@/lib/annual-plan/week";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import css from "./annual-week.module.css";

export type Calendar = Awaited<ReturnType<typeof readAnnualWeek>>["calendar"];
type Preview = NonNullable<Awaited<ReturnType<typeof changeAnnualWeek>>["preview"]>;
type Goal = Goals[number];
type Editor = { kind: "slot"; slot: Slot } | { kind: "goal"; goal?: Goal } | { kind: "copy" };
type Props = { plan: PlanOption; state: Navigation; data: Calendar };
type Submit = (value: Change) => void;
const categories = { TECHNICAL: "Technique", PHYSICAL: "Physique", TACTICAL: "Tactique", MENTAL: "Mental" };
const statuses = { PLANNED: "Prévu", IN_PROGRESS: "En cours", ACHIEVED: "Atteint", CANCELLED: "Annulé" };
const states: Record<string, string> = {
  UNLINKED: "À lier", SCHEDULED: "Horaire lié", UNAVAILABLE: "Source inaccessible", NOT_APPLICABLE: "Non applicable",
  COMPLETED: "Terminée", ABSENT: "Absent", CANCELLED: "Annulée", UNKNOWN: "Présence inconnue", DRAFT: "Brouillon", READY: "Prête"
};
const weekday = (date: string) => new Date(date).getUTCDay();
const weekend = (date: string) => [0, 6].includes(weekday(date));
const label = (date: string) => new Date(date).toLocaleDateString("fr-CA", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const amount = (value?: number | null) => value ?? "—";
const createUrl = (id: string) => "/coach/sessions/new?annualSlot=1&planningEventId=" + encodeURIComponent(id);
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function SlotForm({ slot, data, submit }: { slot: Slot; data: Calendar; submit: Submit }) {
  const row = data.slots.find(r => r.slot.id === slot.id);
  const [date, setDate] = useState(slot.date);
  const [gear, setGear] = useState(slot.equipment?.join(", ") ?? "");
  const options = data.choices.filter(o => o.local.startsWith(date) && !data.slots.some(other =>
    other.slot.id !== slot.id && (o.event ? other.slot.planningEventId === o.id : other.match.sessionId === o.id)));
  const linked = row?.match.sessionId ? "s:" + row.match.sessionId : slot.planningEventId ? "e:" + slot.planningEventId : "";
  const [association, setAssociation] = useState(linked);
  const key = (item: Calendar["choices"][number]) => (item.event ? "e:" : "s:") + item.id;
  const pending = row?.match.state === "SCHEDULED" && slot.planningEventId;
  return <form onSubmit={event => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const ref = association && association === linked ? { sessionId: slot.sessionId, planningEventId: slot.planningEventId } :
      association.startsWith("s:") ? { sessionId: association.slice(2) } : association ? { planningEventId: association.slice(2) } : {};
    submit({ kind: "save", slot: {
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
    <label>Contenu<textarea required name="content" maxLength={200} defaultValue={slot.content}
      placeholder="Éducatifs, tops, compulsoires, ceinture…" /></label>
    <label>Volume (plongeons)<input name="volume" type="number" min="0" defaultValue={slot.volume ?? ""} placeholder="Inconnu" /></label>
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
      ...goal, id: goal?.id ?? crypto.randomUUID(), week: data.week.start, title: text(f, "title"),
      category: text(f, "category") as Goal["category"], baseline: text(f, "baseline") ? Number(f.get("baseline")) : null,
      target: Number(f.get("target")), unit: text(f, "unit"), due: text(f, "due"), status: text(f, "status") as Goal["status"],
      evidence: text(f, "evidence") || undefined
    } });
  }}>
    <h2>Objectif de la semaine {data.week.number}</h2>
    <label>Intitulé<input name="title" required maxLength={200} defaultValue={goal?.title} /></label>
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
    change.kind === "goal" ? change.goal.title : label(change.slot.date) + " · " + change.slot.position + " · " + change.slot.time + " · " + change.slot.content;
  return <div className={css.review}>
    <h2>{title}</h2>
    {change.kind === "save" && (change.slot.sessionId || change.slot.planningEventId) && <p>Les heures de la séance et de l’horaire se modifient dans leur fiche.</p>}
    {change.kind === "copy" && preview.copies.some(c => c.reason) && <p role="status">
      {preview.copies.filter(c => c.reason).length} conflit(s) · {preview.copies.filter(c => !c.reason).length} à copier
    </p>}
    {change.kind === "goal" && <p>{categories[change.goal.category]} · {change.goal.target} {change.goal.unit} · {change.goal.due} · {statuses[change.goal.status]}</p>}
    {change.kind === "remove" && <p>La séance et l’horaire associés resteront disponibles.</p>}
    {change.kind === "schedule" && <p>L’horaire sera visible dans Planning. Terminez la création et vérifiez les affectations dans Séances.</p>}
    {change.kind === "save" && <p>{change.slot.duration} min · {amount(change.slot.volume)} plongeons · {change.slot.equipment?.join(" · ")} · {change.slot.sessionId ? "Séance liée" : change.slot.planningEventId ? "Horaire lié" : "Sans lien"}</p>}
    {change.kind === "copy" && <p>Seuls les créneaux libres seront copiés, sans liaison ni séance. Vérifiez les restrictions à destination.</p>}
    {preview.copies.map(c => <p key={c.next.id}>{c.date ?? "Hors semaine"} · {c.next.position} · {c.next.time} · {c.next.content}
      <strong> · {c.reason ?? "Disponible"}</strong></p>)}
    {preview.inherited && <p>Cette modification personnalisera l’ensemble des créneaux de la saison pour cet athlète.</p>}
    {!!preview.skipped && <p>{preview.skipped} créneau(x) du modèle sans affectation seront exclus de cette personnalisation.</p>}
    {blocked && <p role="alert">Corrigez les conflits ou choisissez une autre destination.</p>}
    <Button disabled={blocked} onClick={confirm}>Confirmer</Button>
  </div>;
}

export function AnnualWeek({ data, plan, state }: Props & { options: PlanOption[] }) {
  const { week, slots, total, restrictions } = data;
  const router = useRouter();
  const recorded = useDraftNotice();
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [extra, show] = useState<string[]>([]);
  const [editor, setEditor] = useState<Editor>();
  const [review, setReview] = useState<{ command: WeekCommand; preview: Preview }>();
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const dates = daysOf(week, data.from);
  const filled = (d: string) => slots.some(({ slot }) => slot.date === d);
  const visible = dates.filter(d => !weekend(d) || filled(d) || extra.includes(d) || !dates.some(date => !weekend(date)));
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
      if (answer.result.preview) return setReview({ command, preview: answer.result.preview });
      modal.current?.close();
      if (!plan.athleteId) recorded(command,!answer.result.eventId);
      if (answer.result.eventId) router.push(createUrl(answer.result.eventId));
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
  const summary: [string, number | null, number | null][] = [
    ["Initial · v1", total.initial.sessions, total.initial.volume],
    ["Planifié", total.published.sessions, total.published.volume],
    ["Ajusté", total.adjusted.sessions, total.adjusted.volume],
    ["Réalisé", total.sessions, total.dives]
  ];
  const individual = !!plan.athleteId;
  const personal = individual ? data.goals : data.common;
  return <section className={css.week}>
    <div className={css.bar}>
      <div className={css.nav}>
        {adjacent(-1, "Semaine précédente", <ChevronLeft />)}
        <select aria-label="Aller à la semaine" value={week.number} onChange={e => router.push(href(Number(e.target.value)), { scroll: false })}>
          {state.weeks.map(w => <option value={w.number} key={w.start}>Semaine {w.number} · {w.start} – {w.end}</option>)}
        </select>
        {adjacent(1, "Semaine suivante", <ChevronRight />)}
      </div>
      <div className={css.actions}>
        {dates.filter(d => weekend(d) && !filled(d) && dates.some(date => !weekend(date))).map(d =>
          <button key={d} aria-pressed={extra.includes(d)} onClick={() => show(extra.includes(d) ? extra.filter(v => v !== d) : [...extra, d])}>
            {extra.includes(d) ? "− " : "+ "}{weekday(d) ? "Sam" : "Dim"}</button>)}
        <button disabled={!slots.length || state.weeks.length < 2} onClick={() => edit({ kind: "copy" })}><Copy size={16} /> Copier horaire</button>
        <button aria-expanded={open} aria-controls={open ? "meet-prep" : undefined} onClick={() => setOpen(!open)}><CalendarDays size={16} /> Préparation compétition</button>
      </div>
    </div>
    <div className={css.summary}>{summary.map(([name, count, dives]) =>
      <div key={name}><strong>{name}</strong><div>{amount(count)} séance(s)</div><b>{amount(dives)}</b> plongeons</div>)}</div>
    <p>Plan v{data.revision} · Séances vérifiées le {new Date(data.checkedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"}
      {" · "}{total.sessions === null ? "Réalisation inconnue" : total.partial ? "Réalisation partielle" : "Réalisation documentée"} · — inconnu
      {total.initial.volume === null && !total.initial.sessions && " · Aucun volume initial saisi"}
      {total.moved > 0 && " · Séances déplacées : " + total.moved}
      {total.missing > 0 && " · Sans réalisation vérifiable : " + total.missing}
      {total.absences > 0 && " · Absences : " + total.absences}
      {data.target != null && " · Cible : " + data.target}
      {!individual && " · Prévu par athlète, réalisé cumulé du groupe"}
      {data.inherited && " · Créneaux hérités"}</p>
    {!individual && <p>Les restrictions individuelles sont accessibles dans la vue Athlète.</p>}
    {individual && <div className={css.notice}>
      <Link href={planHref(plan, "week", week.number, state.block?.id) + "&constraints=1"}>Restrictions et absences →</Link>
      {!restrictions.length && " Aucune restriction active"}
      {restrictions.map(r => <p key={r.id}>{r.start} – {r.end} · {r.status} · {r.instruction} · −{r.reduction} % {r.stale && "· À réévaluer"}</p>)}
    </div>}
    <div className={open ? css.split : undefined}>
      <div className={css.days} style={{ "--days": visible.length } as React.CSSProperties}>
        {visible.map(date => <section key={date} className={css.day}>
          <h3>{label(date)}</h3>
          {(["P1", "P2"] as const).map(position => {
            const row = slots.find(s => s.slot.date === date && s.slot.position === position);
            const slot = row?.slot;
            return row && slot ? <article key={position} className={css.filled}>
              <button aria-label={position + " " + label(date) + " · " + slot.content + " · Modifier"} onClick={() => edit({ kind: "slot", slot })}>
                <b>{position} · {slot.time}</b>
                <small>{slot.duration} min</small>
                <strong>{slot.equipment?.join(" · ")}</strong>
                <span>{slot.content}</span>
                <small>Prévu {amount(slot.volume)} · Ajusté {row.applicable ? amount(row.adjusted) : "Retiré"}</small>
                <small>Réalisé {amount(row.dives)} {row.people ? "· " + row.done + "/" + row.people : ""}</small>
                <b>{states[row.match.state] ?? "Liée"}</b>
                {!!row.absent && !individual && <small>Absences · {row.absent}</small>}
                {row.match.date && row.match.date !== date && <span>Déplacée au {label(row.match.date)}</span>}
                <span>Modifier →</span>
              </button>
              {row.match.sessionId && <Link href={"/coach/sessions/" + row.match.sessionId}>Voir la séance</Link>}
              {row.match.state === "SCHEDULED" && slot.planningEventId && <Link href={createUrl(slot.planningEventId)}>Créer la séance</Link>}
            </article> : <button key={position} className={css.empty} aria-label={"Ajouter " + position + " " + label(date)}
              onClick={() => edit({ kind: "slot", slot: { id: crypto.randomUUID(), date, position,
                time: position === "P1" ? "08:00" : "16:00", duration: 60, volume: null, content: "" } })}><Plus size={16} /> {position}</button>;
          })}
        </section>)}
      </div>
      {open && <aside id="meet-prep">
        <button aria-label="Fermer la préparation" onClick={() => setOpen(false)}><X size={16} /></button>
        <h3>Préparation compétition</h3>
        {data.meets.length ? data.meets.map((e, i) => {
          const days = (Date.parse(e.date) - Date.parse(week.end)) / 86400000;
          return <p key={i}><strong>{e.title}</strong><br />{e.date}{e.location && " · " + e.location}<br />
            {days <= 0 ? "Cette semaine" : "J−" + days + " en fin de semaine"}</p>;
        }) :
          <p>Aucune compétition à venir dans ce plan.</p>}
        {data.focus && <p>Focus S&amp;C · {data.focus}</p>}
        <Link href={planHref(plan, "competitions", week.number, state.block?.id)}>Compétitions →</Link>
      </aside>}
    </div>
    <section className={css.goals}>
      {!!data.priorities?.length && <p>Orientations du bloc · {data.priorities.join(" · ")}</p>}
      <div className={css.bar}><h2>Objectifs hebdomadaires</h2>
        <Button onClick={() => edit({ kind: "goal" })}>+ Objectif {individual ? "personnel" : "commun"}</Button></div>
      {!personal.length && !(individual && data.common.length) && <p>Aucun objectif cette semaine.</p>}
      {Object.entries(categories).map(([category, title]) => {
        const entries = [...(individual ? data.common : []), ...personal].filter(g => g.category === category);
        return entries.length ? <section key={category}><h3>{title}</h3>
          {entries.map(g => <div key={g.id}>
            <strong>{g.title}</strong> · {amount(g.baseline)} → {g.target} {g.unit} · {g.due} · {statuses[g.status]}
            {personal.includes(g) ? <button onClick={() => edit({ kind: "goal", goal: g })}>Modifier</button> : " · Groupe"}
            {g.evidence && <p>{g.evidence}</p>}
          </div>)}</section> : null;
      })}
    </section>
    <dialog ref={modal} className={css.dialog} aria-label="Modifier la semaine" onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => { setEditor(undefined); setReview(undefined); }}>
      <button className={css.close} aria-label="Fermer" disabled={busy} onClick={() => modal.current?.close()}><X size={18} /></button>
      <fieldset disabled={busy} key={editor?.kind}>
        {review ? <>
          <Confirmation {...review} confirm={() => send(review.command, review.preview.confirmation)} />
          <button onClick={() => setReview(undefined)}>Retour</button>
        </> : editor?.kind === "copy" ? <form onSubmit={e => {
          e.preventDefault();
          submit({ kind: "copy", destination: Number(new FormData(e.currentTarget).get("destination")) });
        }}>
          <h2>Copier horaire · S{week.number}</h2>
          <label>Semaine de destination<select name="destination" required defaultValue="">
            <option value="" disabled>Choisir une semaine</option>
            {state.weeks.filter(w => w.number !== week.number).map(w => <option key={w.start} value={w.number}>
              S{w.number} · {w.start} – {w.end}</option>)}
          </select></label>
          <Button>Aperçu des conflits</Button>
        </form> : editor?.kind === "slot" ? <SlotForm key={editor.slot.id} data={data} slot={editor.slot} submit={submit} /> :
          editor?.kind === "goal" && <GoalForm key={editor.goal?.id} data={data} goal={editor.goal} submit={submit} />}
      </fieldset>
      {busy && <p role="status">Vérification…</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </section>;
}
