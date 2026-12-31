import { useState, type FormEvent } from "react";
import { ChevronRight, ExternalLink } from "lucide-react";
import Link from "@/components/ui/app-link";
import { saveLogisticsEvent } from "@/app/coach/planification/constraint-actions";
import type { Preparation } from "@/lib/annual-plan/preparation";
import { genericCompetition } from "@/lib/competition-types";
import { overlap } from "@/lib/annual-plan/season";
import { CompetitionTypeSelect } from "./competition-type-select";
import { dates, presentation } from "./season-competitions";
import { meetHref } from "./season-timeline";
import { todayAt } from "./season-summary";
import type { Panel } from "./season-editor";
import type { EditorProps, Logistics, Save } from "./season-logistics";
import css from "./season-logistics.module.css";

type Meet = Preparation["meets"][number];
type Calendar = Logistics["calendar"][number];
export type EventRow = {
  title:string;date:string;end:string;location:string|null;source?:Calendar;index:number;
  priority?:Meet["priority"]; participants:string[];
};

export function eventRows(data:Logistics,prep:Preparation,athleteId:string|null) {
  function row(source:Calendar|undefined,index:number):EventRow {
    const meet=prep.meets[index];
    const entries=meet?.entries ?? [];
    const priority=entries.find(e=>e.athleteId===athleteId)?.priority ?? meet?.priority;
    return { source,index,priority,title:source?.title ?? meet.name,date:source?.date ?? meet.start,
      end:source?.end ?? meet.end,location:source?.location ?? null,
      participants:data.roster.filter(a=>{
        if (entries.length && !entries.some(e=>e.athleteId===a.athleteId)) return false;
        if (!source || athleteId || source.type==="CAMP") return true;
        const person=data.persons.find(p=>p.athleteId===a.athleteId);
        return !person || (person.start<=source.date && person.end>=source.date &&
          (!person.competitions || person.competitions.includes(source.id)));
      }).map(p=>p.athleteId) };
  }
  const rows=data.calendar.map(event=>row(event,prep.meets.findIndex(m=>m.eventId===event.id)));
  prep.meets.forEach((m,i)=>{
    if (!m.eventId && (!athleteId || !m.entries.length || m.entries.some(e=>e.athleteId===athleteId)))
      rows.push(row(undefined,i));
  });
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}

export function EventTable({view,data,period,prep,edit}:Pick<EditorProps,"view"|"data"|"period"|"prep"> & {edit:(e:EventRow)=>void}) {
  const rows=eventRows(data,prep,view.plan.athleteId).filter(r=>
    overlap({start:r.date,end:r.end},period) && (r.source?.planned || !r.source || (r.source.type==="CAMP" && r.source.shared)));
  const next=rows.find(r=>r.source?.type==="COMPETITION" && r.source.upcoming && r.participants.length);
  return <section className={css.card}>
    <h3>Compétitions et événements</h3>
    <div className={css.scroll}><table>
      <thead><tr>{["Événement","Type","Priorité","Dates","Lieu","Athlètes",""].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(r=>{
        const kind=r.source?.type==="CAMP" ? {label:"Camp",color:"var(--green)"} :
          r.source ? presentation(r.source) : genericCompetition;
        return <tr key={r.source?.id ?? r.index} onClick={()=>edit(r)}>
          <th><button onClick={e=>{e.stopPropagation();edit(r);}}><i style={{background:kind.color}}/>{r.title}
            {r===next && <span className={css.next}>Prochaine</span>}</button></th>
          <td><span className={css.badge} style={{color:kind.color,background:"color-mix(in srgb, "+kind.color+" 14%,white)"}}>{kind.label}</span></td>
          <td><span className={css.badge} data-priority={r.priority}>{r.priority ?? "—"}</span></td>
          <td>{dates({...r,location:r.location})}</td><td>{r.location || "—"}</td><td>{r.participants.length}</td>
          <td><ChevronRight size={16}/></td></tr>;
      })}</tbody>
    </table></div>
    {!rows.length && <p>Aucun événement prévu sur cette période.</p>}
  </section>;
}

type Props = EditorProps & {event?:EventRow; save:Save; show:(p:Panel)=>void; submit:(work:()=>Promise<void>)=>void};
export function EventEditor(props:Props) {
  const {event,data,prep,view}=props;
  const [id,pick]=useState("");
  const rows=eventRows(data,prep,view.plan.athleteId);
  const row=event ?? rows.find(r=>r.source?.id===id);
  return <>
    {!event && <label>Importer du calendrier<select value={id} onChange={e=>pick(e.target.value)}>
      <option value="">Créer un événement</option>
      {rows.filter(r=>r.source).map(r=><option value={r.source!.id} key={r.source!.id}>{r.title} · {dates(r)}</option>)}
    </select></label>}
    <EventForm key={id} {...props} event={row}/>
  </>;
}

function EventForm({view,data,prep,period,event,submit,save,done,close,show}:Props) {
  const { season, plan, locked }=view;
  const source=event?.source;
  const meet=event && prep.meets[event.index];
  const [kind,choose]=useState(source?.type ?? "COMPETITION");
  const [review,confirm]=useState<()=>Promise<void>>();
  const [summary,describe]=useState("");
  const [priority,select]=useState(event?.priority ?? "B");
  const today=todayAt(season.checkedAt);
  const start=today>=period.start && today<=period.end ? today : period.start;
  const calendarTarget=source ? (!source.shared ? "athlete:"+plan.athleteId : source.groupId ? "group:"+source.groupId : "club")
    : plan.athleteId ? "athlete:"+plan.athleteId : "group:"+plan.groupId;
  function assign(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const ids=form.getAll("entries").map(String);
    const entries=ids.map(athleteId=>({athleteId,priority:(form.get("priority-"+athleteId) || priority) as Meet["priority"]}));
    const individual=plan.athleteId && source?.type==="COMPETITION" ?
      [{athleteId:plan.athleteId,priority}] : undefined;
    const next:Meet={eventId:source?.id,name:source?.title ?? String(form.get("name")),start:source?.date ?? String(form.get("start")),
      end:source?.end ?? String(form.get("end")),priority,entries:individual ?? entries};
    const meets=prep.meets.slice();
    if (event && event.index>=0) meets[event.index]=next;
    else meets.push(next);
    const competitions=source?.type==="COMPETITION" && !source.planned ? [...season.competitionIds,source.id] : undefined;
    const count=plan.athleteId ? 1 : entries.length || data.roster.length;
    describe(next.name+" · priorité "+priority+" · "+count+" athlète"+(count===1?"":"s")+
      (plan.athleteId ? " · Personnalisation du plan individuel" : " · Attribution à publier avec le groupe"));
    confirm(()=>()=>save({...prep,meets,
      excludedMeetIds:prep.excludedMeetIds?.filter(id=>id!==source?.id)},competitions));
  }
  return <div onChange={()=>confirm(undefined)}>
    {event && <h3>{event.title} · {dates(event)}</h3>}
    {source && <div className={css.bar}>
      <Link href={meetHref(view,source)}>Détail dans Compétitions <ExternalLink size={16}/></Link>
      {source.planned && <button onClick={()=>{close();show({kind:"competition",meetId:source.id});}}>Objectifs</button>}
    </div>}
    {(source || !event) && <form onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      if (String(form.get("endsAt") || form.get("startsAt")) < String(form.get("startsAt"))) {
        const end=e.currentTarget.querySelector<HTMLInputElement>("[name=endsAt]")!;
        end.setCustomValidity("La fin doit suivre le début de l’événement.");
        end.reportValidity();
        end.setCustomValidity("");
        return;
      }
      describe("Calendrier · "+(calendarTarget==="club" ? "club entier" : source?.shared && plan.athleteId ? "groupe entier" : plan.label)+" · "+form.get("title")+" · "+String(form.get("startsAt")).replace("T"," à ")+
        (form.get("endsAt") ? " – "+String(form.get("endsAt")).replace("T"," à ") : "")+" · "+(form.get("location") || "Lieu à préciser"));
      confirm(()=>async ()=>{
        await saveLogisticsEvent({groupId:plan.groupId,planId:plan.planId},season.revision,form);
        done("Calendrier mis à jour");
      });
    }}>
      <fieldset disabled={locked}>
        <input type="hidden" name="eventId" value={source?.id ?? ""}/>
        <label>Événement<select name="type" value={kind} onChange={e=>choose(e.target.value as typeof kind)}>
          <option value="COMPETITION">Compétition</option><option value="CAMP">Camp</option></select></label>
        {kind==="COMPETITION" && <CompetitionTypeSelect value={source?.competitionType}/>}
        <label>Nom<input name="title" required minLength={3} defaultValue={source?.title}/></label>
        <label>Début<input name="startsAt" type="datetime-local" required min={data.start+"T00:00"} max={season.structure.end+"T23:59"}
          defaultValue={source?.startTime ?? start+"T09:00"}/></label>
        {kind==="COMPETITION" && <label>Fin<input name="endsAt" type="datetime-local" required max={season.structure.end+"T23:59"}
          defaultValue={source?.endTime ?? (source?.date ?? start)+"T17:00"}/></label>}
        <label>Durée (min)<input name="duration" type="number" min="1" max="10080" defaultValue={source?.duration ?? ""}/></label>
        <label>Lieu<input name="location" defaultValue={source?.location ?? ""}/></label>
        <button type="submit">{source ? "Modifier dans le calendrier" : "Ajouter au calendrier"}</button>
        <small>Calendrier · {calendarTarget==="club" ? "club entier" : source?.shared && plan.athleteId ? "groupe entier" : plan.label}</small>
      </fieldset>
    </form>}
    {event && <form onSubmit={assign}><fieldset disabled={locked}>
      {!source && <>
        <label>Nom<input name="name" required defaultValue={event.title}/></label>
        <label>Du<input name="start" type="date" required defaultValue={event.date}/></label>
        <label>Au<input name="end" type="date" required defaultValue={event.end}/></label>
      </>}
      <label>Priorité du plan<select value={priority} onChange={e=>select(e.target.value as Meet["priority"])}>
        {["A","B","C"].map(p=><option key={p}>{p}</option>)}</select></label>
      {!plan.athleteId && <details open><summary>Athlètes · sélection vide pour tout le groupe</summary>
        {data.roster.map(p=><div key={p.athleteId} className={css.bar}>
          <label><input type="checkbox" name="entries" value={p.athleteId}
            defaultChecked={!!meet?.entries.some(e=>e.athleteId===p.athleteId)}/>{p.label}</label>
          <select aria-label={"Priorité de "+p.label} name={"priority-"+p.athleteId}
            defaultValue={meet?.entries.find(e=>e.athleteId===p.athleteId)?.priority ?? ""}>
            <option value="">Priorité du plan</option><option>A</option><option>B</option><option>C</option>
          </select></div>)}
      </details>}
      <button type="submit">{source && !source.planned && kind==="COMPETITION" ? "Importer dans le plan" : "Enregistrer dans le plan"}</button>
    </fieldset></form>}
    {review && <div className={css.review}>
      <strong>{summary}</strong>
      <p>Les modifications du calendrier sont partagées dès la confirmation. Les attributions du groupe suivent la publication du plan.</p>
      <button className={css.primary} onClick={()=>submit(review)}>Confirmer</button>
    </div>}
  </div>;
}
