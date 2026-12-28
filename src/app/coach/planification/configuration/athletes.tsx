import { Fragment, useState } from "react";
import { ChevronDown, Search, User, Users } from "lucide-react";
import { overrides, type Configuration } from "@/lib/annual-plan/contracts";
import type { PlanOption } from "@/lib/annual-plan/navigation";
import { conflict, matchingPlans, participant, type Props, type Member } from "./draft";
import { dateLabel, PlanDatePicker } from "./dates";
import { Choice } from "./layout-parts";

export const labels = { structure: "Dates et blocs", competitions: "Compétitions cibles", volumes: "Volume par semaine",
  strength: "Focus S&C", slots: "Séances P1/P2" };

export function Avatar({ id, name }: { id: string; name: string }) {
  const color = Array.from(id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 5, 0);
  const parts = name.trim().split(/\s+/);
  return <span className={"avatar tone" + color} aria-hidden="true">
    {(parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()}
  </span>;
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

type Assignment = { inspect: (id: string) => void; historical: boolean; draft: Configuration; people: Props["roster"]; plans: PlanOption[]; today: string;
  change: (participants: Member[], manual: boolean) => void };

export function AssignmentModeSelector({ manual, choose, total }: {
  manual: boolean; choose: (value: boolean) => void; total: number;
}) {
  return <>
    <h2>Rattachement</h2><p>Choisissez les athlètes à inclure.</p>
    <Choice name="assignment" icon={Users} title="Tout le groupe" description={"Les " + total + " athlètes du groupe."}
      checked={!manual} choose={() => choose(false)}/>
    <Choice name="assignment" icon={User} title="Sélection manuelle" description="Choisir les athlètes un par un."
      checked={manual} choose={() => choose(true)}/>
  </>;
}

export function AthleteSelectionTable({ inspect, historical, draft, people, plans, change, today }: Assignment) {
  const [settings, setSettings] = useState("");
  const [query, setQuery] = useState("");
  const { participants, group, structure, source } = draft;
  const linking = source === "link";
  const members = new Map(participants.map(p => [p.athleteId, p]));
  const visible = people.filter(p => normalize(p.label).includes(normalize(query.trim())));
  const available = visible.filter(p => !conflict(plans, draft, p.athleteId!));
  const selected = available.filter(p => members.has(p.athleteId!)).length;
  const all = available.length > 0 && selected === available.length;
  const scope = query ? "les résultats visibles" : "le groupe";
  function toggle(ids: string[], checked: boolean) {
    const from = linking && today > structure.start && today <= structure.end ? today : structure.start;
    const rest = group ? participants.filter(p => !ids.includes(p.athleteId)) : [];
    change(checked ? [...rest, ...ids.map(id => members.get(id) ?? participant(id, from))] : rest, true);
  }
  return <>
    <div className="heading"><h2>Athlètes du groupe</h2>
      <strong aria-live="polite">{participants.length} sur {people.length} sélectionnés</strong>
    </div>
    <label className="search"><Search/><input type="search" aria-label="Rechercher un athlète"
      placeholder="Rechercher un athlète" value={query} onChange={e => setQuery(e.target.value)}/></label>
    {query && group && <p className="hint">La case d’en-tête concerne uniquement les résultats visibles.</p>}
    <div className="tableWrap"><table>
      <thead><tr><th>{group && <input type="checkbox" checked={all} disabled={!available.length}
        ref={el => { if (el) el.indeterminate = selected > 0 && !all; }}
        aria-label={(all ? "Désélectionner " : "Sélectionner ") + scope}
        onChange={() => toggle(available.map(p => p.athleteId!), !all)}/>}</th>
        <th>Athlète</th><th>Niveau</th></tr></thead>
      <tbody>
        {!visible.length && <tr><td colSpan={3}>{query ? "Aucun résultat." : "Aucun athlète actif dans ce groupe."}</td></tr>}
        {visible.map(person => {
          const id = person.athleteId!;
          const member = members.get(id);
          const issue = conflict(plans, draft, id);
          const prior = matchingPlans(plans, draft, id)[0];
          const disabled = !!issue && !member;
          const expanded = settings === id || (!settings && !!member && (!!prior ||
            member.effectiveFrom < structure.start || member.effectiveFrom > structure.end));
          function adjust(next: Partial<Member>) {
            change(participants.map(p => p === member ? { ...p, ...next } : p), true);
          }
          return <Fragment key={id}>
            <tr aria-disabled={disabled} onClick={e => {
              if (!disabled && e.target instanceof Element && !e.target.closest("button,input")) toggle([id], !member || !group);
            }}>
              <td><input type={group ? "checkbox" : "radio"} aria-label={person.label} checked={!!member}
                disabled={disabled} onChange={e => toggle([id], e.target.checked)}/></td>
              <td><div className="identity"><Avatar id={id} name={person.label}/><button className="profileName" type="button" onClick={() => inspect(id)}>{person.label}</button></div>
                {member && member.effectiveFrom !== structure.start && <small>À partir du {dateLabel(member.effectiveFrom)}</small>}
                {member && prior && <small>Plan individuel existant · {member.planId === prior.planId ? "Confirmé" : "À confirmer"}</small>}
                {issue && <p className="warning">{issue}</p>}</td>
              <td><div className="category">{historical ? "—" : person.level || "—"}
                {member && (group || linking) && !issue &&
                  <button type="button" aria-label={"Réglages de " + person.label}
                    aria-expanded={expanded}
                    onClick={() => setSettings(expanded ? "closed" : id)}><ChevronDown/></button>}
              </div></td>
            </tr>
            {member && (group || linking) && !issue && expanded && <tr className="settings"><td colSpan={3}>
              <div>
                {prior && <strong>Plan individuel existant</strong>}
                <PlanDatePicker label="Date de rattachement" value={member.effectiveFrom} fallback={structure.start}
                  invalid={member.effectiveFrom < structure.start || member.effectiveFrom > structure.end}
                  change={effectiveFrom => adjust({ effectiveFrom })}/>
                {prior ? <label className="consent"><input type="checkbox" checked={member.planId === prior.planId}
                  onChange={e => adjust({ planId: e.target.checked ? prior.planId : crypto.randomUUID(), custom: [] })}/>
                  Lier « {prior.name} » en conservant les sections locales et les objectifs personnels.</label> :
                  linking && <>{overrides.options.map(key =>
                    <label key={key} className="field">{labels[key]}
                      <select value={member.custom.includes(key) ? "custom" : "inherit"}
                        onChange={e => adjust({ custom: e.target.value === "custom" ?
                          [...member.custom, key] : member.custom.filter(k => k !== key) })}>
                        <option value="inherit">Hérité</option><option value="custom">Personnalisé</option>
                      </select>
                    </label>)}
                    <p className="hint">La copie personnalisée exclut les compétitions et les liens de réalisation.</p>
                  </>}
              </div>
            </td></tr>}
          </Fragment>;
        })}
      </tbody>
    </table></div>
  </>;
}
