import { keys, resolve, sections, validate, type Goals, type Sections } from "./contracts";

type Entry = Record<string,unknown>;
const object = (v:unknown): v is Entry => !!v && typeof v === "object" && !Array.isArray(v);
const identity = (v:unknown) => object(v) ? String(v.id ?? v.week) : String(v);

function equal(a:unknown,b:unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => equal(v,b[i]));
  if (!object(a) || !object(b)) return false;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => equal(a[k],b[k]));
}

const names:Record<string,string> = {
  equipment:"Matériel", baseline:"Départ", description:"Description", evidence:"Preuve", indicator:"Indicateur",
  priority:"Priorité", kind:"Type", preparation:"Préparation", domain:"Domaine", competitionId:"Compétition",
  name:"Nom", start:"Début", end:"Fin", objective:"Objectif", type:"Type", volume:"Volume",
  focus:"Priorité", time:"Heure", date:"Date", duration:"Durée", content:"Contenu", position:"Position",
  title:"Titre", target:"Cible", due:"Échéance", week:"Semaine", blockId:"Bloc", weekStartsOn:"Premier jour",
  sessionId:"Séance", planningEventId:"Horaire", category:"Catégorie", unit:"Unité", status:"Statut"
};

export function displayValue(value:unknown):string {
  if (value === undefined) return "Absent";
  if (value === null) return "Non défini";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (Array.isArray(value)) return value.map(displayValue).join(", ") || "Aucun";
  if (!object(value)) return String(value);
  return Object.entries(value).filter(([k]) => k !== "id" && k !== "draft")
    .map(([k,v]) => (names[k] ? names[k]+" · " : "")+displayValue(v)).join(" · ");
}

export function fieldChanges(before:unknown,after:unknown) {
  if (!object(before) || !object(after)) return [{ field:"Élément", before:displayValue(before), after:displayValue(after) }];
  return [...new Set([...Object.keys(before),...Object.keys(after)])]
    .filter(k => !equal(before[k],after[k]))
    .map(k => ({ field:names[k] ?? k, before:displayValue(before[k]), after:displayValue(after[k]) }));
}

export type Issue = {
  id:string; element:string; field:string; current:string; incoming:string;
  local:string | null; group:string | null; decision:string | null
};

// Sparse sections are the persistence boundary. Within a custom section,
// follow the group's new fields unless the athlete actually changed them.
export function rebase(base:Sections, local:Partial<Sections>, model:Sections, goals:Goals,
  choices:string[], layer:string, published?:Sections, from = base.structure.start, officialIssues:Issue[] = []) {
  const issues:Issue[] = [];
  const preserved = new Set<string>();
  const individual = resolve(local,base).data;
  const result = { ...local };

  function decide(path:string, element:string, field:string, current:unknown, incoming:unknown,
    keep:string | null, replace:string | null) {
    // A single choice covers the same dependency in both personal layers.
    const prior = officialIssues.find(i => i.id === "official:"+path && i.current === displayValue(current) &&
      i.incoming === displayValue(incoming) && i.local === keep && i.group === replace);
    if (prior) return prior.decision === "group";
    const id = layer+":"+path;
    const decision = keep && choices.includes(id+":local") ? "local" : replace && choices.includes(id+":group") ? "group" : null;
    issues.push({ id, element, field, current:displayValue(current), incoming:displayValue(incoming),
      local:keep, group:replace, decision });
    return decision === "group";
  }

  function merge(old:unknown, own:unknown, next:unknown, path:string, label:string, field:string, priority:unknown):unknown {
    if (equal(own,next)) return own;
    if (Array.isArray(own) && !own.length && keys.includes(field as typeof keys[number])) {
      preserved.add(label);
      return own;
    }
    if (equal(old,own)) return next;
    if (equal(old,next)) {
      preserved.add(label);
      return own;
    }
    if (Array.isArray(old) && Array.isArray(own) && Array.isArray(next)) {
      if (![...old,...own,...next].every(v => typeof v === "string" || object(v) && ("id" in v || "week" in v))) {
        if (equal(own,priority)) return own;
        return decide(path,label,names[field] ?? field,own,next,
          "Conserver la liste personnelle.","Utiliser la liste du groupe.") ? next : own;
      }
      const index = (array:unknown[]) => new Map(array.map(v => [identity(v),v]));
      const prior = index(old);
      const current = index(own);
      const proposal = index(next);
      const pinned = index(Array.isArray(priority) ? priority : []);
      const values = [...new Set([...proposal.keys(),...current.keys()])].map(id => {
        const item = current.get(id) ?? proposal.get(id);
        const title = object(item) ? String(item.name ?? item.title ?? item.date ?? item.week ?? id) : id;
        return merge(prior.get(id),current.get(id),proposal.get(id),path+"/"+id,title,"Élément",pinned.get(id));
      }).filter(v => v !== undefined);
      if (["blocks","phases","periods"].includes(field)) values.sort((a,b) =>
        String((a as Entry).start).localeCompare(String((b as Entry).start)));
      return values;
    }
    if (object(old) && object(own) && object(next)) {
      const out:Entry = {};
      for (const k of new Set([...Object.keys(own),...Object.keys(next)])) {
        const value = merge(old[k],own[k],next[k],path+"/"+k,label,k,object(priority) ? priority[k] : undefined);
        if (value !== undefined) out[k] = value;
      }
      return out;
    }
    // An established personal override has precedence. Concurrent, different
    // edits to an inherited field require a choice, as does deleting a local item.
    if (next !== undefined && (own === undefined || (priority !== undefined && !equal(priority,old)))) {
      preserved.add(label);
      return own;
    }
    const linked = object(own) && !!(own.sessionId || own.planningEventId);
    const useGroup = decide(path,label,names[field] ?? field,own,next,
      "Conserver la valeur personnelle dans ce plan.",
      linked ? null : next === undefined ? "Retirer cet élément du plan." : "Reprendre uniquement cette valeur du groupe.");
    if (!useGroup) preserved.add(label);
    return useGroup ? next : own;
  }

  for (const key of keys) {
    if (!(key in local)) continue;
    const value = merge(base[key],individual[key],model[key],key,individual.structure.name,key,published?.[key]);
    Object.assign(result,{ [key]:value });
  }
  const data = resolve(result,model).data;
  // Personal goals never leave the personal revision. Retain the referenced
  // block when the template drops it, unless the coach detaches the goal.
  const individualBlocks = new Map(individual.structure.blocks.map(b => [b.id,b]));
  const personal = goals.map(g => {
    if (!g.blockId || model.structure.blocks.some(b => b.id === g.blockId) ||
        (local.structure?.blocks.some(b => b.id === g.blockId) && !base.structure.blocks.some(b => b.id === g.blockId))) return g;
    const block = individualBlocks.get(g.blockId);
    if (!block) return g;
    const detach = decide("goal/"+g.id,g.title,"Bloc lié",block.name,undefined,
      "Garder le bloc individuel et son objectif.","Dissocier l’objectif du bloc en conservant son contenu.");
    if (detach) {
      const copy = { ...g };
      delete copy.blockId;
      return copy;
    }
    if (data.structure.blocks.some(b => b.id === g.blockId)) return g;
    result.structure = { ...data.structure,blocks:[...data.structure.blocks,block].sort((a,b) => a.start.localeCompare(b.start)) };
    data.structure = result.structure;
    return g;
  });
  const proposed = new Map(data.slots.map(s => [s.id,s]));
  for (const slot of individual.slots) {
    if (slot.date < from && !local.slots) continue;
    if (!slot.sessionId && !slot.planningEventId) continue;
    const match = proposed.get(slot.id);
    if (match && match.sessionId === slot.sessionId && match.planningEventId === slot.planningEventId &&
        match.date === slot.date && match.time === slot.time) continue;
    if (issues.some(issue => issue.id === layer+":slots/"+slot.id)) continue;
    decide("session/"+slot.id,slot.content,"Séance liée",slot,match,
      "Garder le créneau et sa liaison. La séance reste intacte.",null);
    result.slots = [...data.slots.filter(s => s.id !== slot.id),slot];
    data.slots = result.slots;
  }
  // Different IDs can still collide in the same position on a given day.
  const personalIds = new Set(individual.slots.map(s => s.id));
  const occupied = new Map(data.slots.filter(s => !personalIds.has(s.id)).map(s => [s.date+s.position,s]));
  for (const own of data.slots.filter(s => personalIds.has(s.id))) {
    const other = occupied.get(own.date+own.position);
    if (!other) continue;
    const linked = !!(own.sessionId || own.planningEventId);
    const groupLinked = !!(other.sessionId || other.planningEventId);
    const preferGroup = decide("collision/"+own.id+"/"+other.id,own.date+" · "+own.position,
      "Créneaux simultanés",own,other,groupLinked ? null : "Conserver le créneau individuel à cet horaire.",
      linked ? null : "Remplacer le créneau personnel sans séance liée.");
    result.slots = data.slots.filter(s => s !== (preferGroup ? own : other));
    data.slots = result.slots;
  }
  // Cross-field edits can be valid on each branch and invalid in combination.
  // A coach can pin the previous calendar only if it keeps all references valid.
  if (!equal(individual.structure,data.structure)) {
    try {
      validate(data,personal,from);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Dates incompatibles";
      try {
        validate({ ...data,structure:individual.structure },personal,from);
        decide("calendar",individual.structure.name,reason,individual.structure,data.structure,
          "Conserver les dates et les blocs individuels pour maintenir les liens.",null);
        result.structure = individual.structure;
        data.structure = individual.structure;
      } catch {
        // A plan with no valid fallback is reported by the final validation.
      }
    }
  }
  return { sections:result, goals:personal, issues, preserved:[...preserved], data:sections.parse(data), individual };
}
