import { useState, useTransition } from "react";
import { ArrowRight, ChevronRight, Plus } from "lucide-react";
import Link from "@/components/ui/app-link";
import { reviewAdaptations } from "@/app/coach/planification/constraint-actions";
import { sessionResources, types, statuses, type Decision, type Rule, type Impact } from "@/lib/annual-plan/constraints";
import type { Preparation } from "@/lib/annual-plan/preparation";
import { overlap, type Period } from "@/lib/annual-plan/season";
import type { View } from "./season-timeline";
import { range } from "./season-format";
import { todayAt } from "./season-summary";
import type { EditorProps, Logistics } from "./season-logistics";
import css from "./season-logistics.module.css";

type Person = Logistics["persons"][number];
export type EditRule = { people:Person[]; item:Person["rules"][number] };
type Proposal = { commands:Decision[]; results:{ confirmation:string; weeks:Impact[] }[] };
const quantity = (value:number|null) => value == null ? "inconnu" : value.toLocaleString("fr-CA");
const difference = (n:number) => (n>0 ? "+" : "")+n;

function effect({sessions,before,after,minutes,rule}:EditRule["item"]) {
  const parts = [sessions+" séance"+(sessions===1?"":"s")+" touchée"+(sessions===1?"":"s")];
  if (before.sessions!==after.sessions) parts.push(difference(after.sessions-before.sessions)+" séance(s)");
  if (before.volume!=null && after.volume!=null && before.volume!==after.volume)
    parts.push(difference(after.volume-before.volume)+" pl.");
  if (minutes) parts.push(difference(minutes)+" min");
  if (rule.equipment) parts.push(rule.equipment);
  if (sessions && rule.reduction && before.sessions===after.sessions) parts.push("−"+rule.reduction+" % demandé");
  return parts.join(" · ");
}

export function Adaptations({view,data,period,breaks,edit,availability,href}:{
  view:View;data:Logistics;period:Period;breaks:Preparation["breaks"];
  edit:(item?:EditRule)=>void; availability:()=>void; href:string;
}) {
  const today=todayAt(view.season.checkedAt);
  const rows:{start:string;key:string;name:string;period:Period;scope:string;effect:string;status:string;action:(()=>void)|undefined}[]=[];
  const grouped = new Map<string,EditRule>();
  for (const person of data.persons) {
    for (const item of person.rules) {
      if (!overlap(item.rule,period)) continue;
      // Individual edits or different effective impacts split a collective row.
      const key=JSON.stringify(item);
      const entry=grouped.get(key);
      if (entry) entry.people.push(person);
      else grouped.set(key,{people:[person],item});
    }
    for (const [i,r] of (person.cancelled ?? []).entries()) {
      if (!overlap(r,period)) continue;
      rows.push({start:r.start,key:person.planId+"cancel"+i,name:r.name || r.type,period:r,
        scope:person.label,effect:"Adaptation retirée",status:"Annulé",action:undefined});
    }
  }
  for (const [key,entry] of grouped) {
    const {item,people}=entry;
    const {rule,stale}=item;
    const status=stale || (rule.review && rule.review<=today) ? "À confirmer" :
      rule.end<today ? "Résolu" : rule.status==="Normal" && rule.type!=="Sans impact" ? "À traiter" : "Appliqué";
    const names=people.length===1 ? people[0].label :
      people.length===data.persons.length ? "Groupe" : people.length+" athlètes";
    rows.push({start:rule.start,key,name:rule.name || rule.type,period:rule,scope:names,
      effect:effect(item)+(people.length>1 ? " par athlète" : ""),status,action:()=>edit(entry)});
  }
  for (const [i,b] of breaks.entries()) {
    const slots=data.slots.filter(s=>s.date>=b.start && s.date<=b.end);
    rows.push({start:b.start,key:"break"+i,name:b.name,period:b,scope:view.plan.athleteId ? view.plan.label : "Groupe",
      effect:b.reduced ? b.reduced.dry+" min à sec · "+b.reduced.water+" min en piscine" : "Interruption prévue",
      status:b.end<today ? "Résolu" : slots.length && !b.reduced ? "À confirmer" : "Appliqué",action:availability});
  }
  rows.sort((a,b)=>a.start.localeCompare(b.start));
  return <section className={css.card}>
    <div className={css.bar}><h3>Contraintes et adaptations</h3>
      <button className={css.primary} disabled={view.locked} onClick={()=>edit()}><Plus size={15}/>Contrainte</button></div>
    <div className={css.scroll}><table><thead><tr>{["Contrainte","Période","Portée","Impact sur le plan","Statut",""].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.key} onClick={r.action} data-cancelled={!r.action || undefined}>
        <th><button disabled={!r.action} onClick={e=>{e.stopPropagation();r.action?.();}}>{r.name}</button></th>
        <td>{range(r.period,false)}</td><td>{r.scope}</td><td>{r.effect}</td>
        <td><span className={css.badge} data-state={r.status}>{r.status}</span></td>
        <td>{r.action && <ChevronRight size={16}/>}</td></tr>)}</tbody></table></div>
    {!rows.length && <p>Aucune contrainte sur cette période.</p>}
    <Link className={css.link} href={href}>Voir les impacts dans Charge <ArrowRight size={16}/></Link>
  </section>;
}

export function ConstraintEditor({view,data,period,edit,resource,done}:EditorProps & {edit?:EditRule;resource?:string}) {
  const current=edit?.item.rule;
  const [mode,setMode]=useState<Rule["status"]>(current?.status ?? statuses[0]);
  const [preview,review]=useState<Proposal>();
  const [error,report]=useState("");
  const [busy,run]=useTransition();
  const people=edit?.people ?? data.persons;
  const today=todayAt(view.season.checkedAt);
  const start=current?.start ?? (today>=period.start && today<=period.end ? today : period.start);
  const equipment=new Set(data.slots.flatMap(s=>[...sessionResources(s)]));
  function send(commands:Decision[],tokens?:string[]) {
    report("");
    run(async ()=>{
      try {
        const result=await reviewAdaptations(commands,tokens);
        if (!result.results) {
          review(undefined);
          report(result.error);
        } else if (tokens) done(commands[0].rule ? "Adaptation enregistrée" : "Adaptation annulée");
        else review({commands,results:result.results});
      } catch { report("Connexion interrompue. Réessayez."); }
    });
  }
  function propose(fields:FormData,cancel=false) {
    const get=(key:string)=>String(fields.get(key) ?? "");
    const selected=people.filter(p=>fields.getAll("people").includes(p.planId));
    if (!selected.length) return report("Sélectionnez au moins un plan modifiable.");
    if (!cancel && selected.some(p=>get("start")<p.start || get("end")>p.end))
      return report("Vérifiez les dates de rattachement des athlètes sélectionnés.");
    const value:Rule|null=cancel ? null : {
      type:get("type") as Rule["type"],name:get("name") || undefined,
      start:get("start"),end:get("end"),review:get("review") || null,
      area:get("area"),instruction:get("instruction"),equipment:get("equipment") || undefined,
      position:(get("position") || undefined) as Rule["position"],status:mode,
      reduction:mode===statuses[2]?100:mode===statuses[0]?0:Number(get("reduction"))
    };
    const requestId=crypto.randomUUID();
    send(selected.map(p=>({groupId:view.plan.groupId,planId:p.planId,athleteId:p.athleteId,revision:p.revision,sequence:p.sequence,
        requestId,id:current?.id ?? requestId,rule:value})));
  }
  if (people.length===0) return <p>Rattachez des athlètes au plan de groupe pour enregistrer une adaptation.</p>;
  return <form onChange={()=>review(undefined)} onSubmit={e=>{
    e.preventDefault();
    propose(new FormData(e.currentTarget));
  }}>
    <fieldset disabled={busy || people.every(p=>p.locked)}>
      <label>Type<select name="type" defaultValue={current?.type ?? (resource ? types[8] : types[5])}>
        {types.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Nom<input name="name" maxLength={120} defaultValue={current?.name ?? resource}/></label>
      <div className={css.inputs}>
        <label>Début<input type="date" required name="start" defaultValue={start} min={data.start} max={view.season.structure.end}/></label>
        <label>Fin incluse<input type="date" required name="end" defaultValue={current?.end ?? start} min={data.start} max={view.season.structure.end}/></label>
      </div>
      <details open={people.length>1}><summary>Athlètes concernés ({people.length})</summary>
        {people.map(p=><label key={p.planId}><input type="checkbox" name="people" value={p.planId}
          disabled={p.locked} defaultChecked={!p.locked}/>{p.label}{p.locked && " · Plan verrouillé"}</label>)}
      </details>
      <div className={css.inputs}>
        <label>Séances<select name="position" defaultValue={current?.position}>
          <option value="">Toutes sur la période</option><option>P1</option><option>P2</option></select></label>
        <label>Matériel de séance<select name="equipment" defaultValue={current?.equipment ?? (resource && equipment.has(resource) ? resource : "")}>
          <option value="">Tout matériel</option>{[...equipment].map(item=><option key={item}>{item}</option>)}</select></label>
      </div>
      <label>Motif ou installation<input name="area" maxLength={120} defaultValue={current?.area ?? resource}/></label>
      <label>Adaptation proposée<select value={mode} onChange={e=>setMode(e.target.value as Rule["status"])}>
        {statuses.map((s,i)=><option key={s} value={s}>{["Maintenir la charge","Ajuster le volume","Retirer les séances"][i]}</option>)}
      </select></label>
      {mode===statuses[1] && <label>Réduction du volume (%)<input required type="number" name="reduction" min="0" max="99"
        defaultValue={current?.status===mode ? current.reduction : undefined}/></label>}
      <label>Consigne partagée avec l’athlète<textarea required name="instruction" maxLength={1000} defaultValue={current?.instruction}/></label>
      <label>Réévaluation<input type="date" name="review" defaultValue={current?.review ?? ""}/></label>
      <button type="submit">Prévisualiser</button>
      {current && <button type="button" onClick={e=>propose(new FormData(e.currentTarget.form!),true)}>Annuler cette adaptation</button>}
    </fieldset>
    {preview && <div className={css.review}>
      <strong>{preview.commands[0].rule ? "Adaptation" : "Annulation"} · {preview.commands.length} athlète(s)</strong>
      {preview.results.map(({weeks},i)=><div key={i}>
        <b>{people.find(p=>p.planId===preview.commands[i].planId)?.label}</b>
        {weeks.map(w=><p key={w.number}>S{w.number} · {w.before.sessions} → {w.after.sessions} séances ·
          {" "}{quantity(w.before.volume)} → {quantity(w.after.volume)} plongeons
          {" · "+w.affected+" séance(s) ciblée(s) · "+difference(w.minuteDelta ?? 0)+" min"}
          {w.overlaps>0 && " · "+w.overlaps+" chevauchement(s)"}</p>)}
      </div>)}
      <p>En cas de chevauchement, seule la réduction la plus forte s’applique à chaque séance.</p>
      <button type="button" className={css.primary} disabled={busy} onClick={()=>send(preview.commands,preview.results.map(r=>r.confirmation))}>Confirmer {preview.commands[0].rule ? "l’adaptation" : "l’annulation"}</button>
    </div>}
    {busy && <p role="status">Calcul en cours…</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
