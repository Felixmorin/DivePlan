import { useState } from "react";
import { Split, Trash2, Pencil, Check } from "lucide-react";
import Link from "@/components/ui/app-link";
import { planHref } from "@/lib/annual-plan/navigation";
import { gaps, type Structure, type Block } from "@/app/coach/planification/configuration/periods";
import { overlap, type SeasonBlock } from "@/lib/annual-plan/season";
import { resize, split } from "@/lib/annual-plan/structure";
import { date, phaseTone } from "./season-format";
import type { View } from "./season-timeline";
import styles from "./annual-season.module.css";

export type Editor = {
  selected: string;
  draft?: Structure;
  select: (id: string) => void;
  locked: boolean;
  commit: (next: Structure, id?: string) => void;
  warn: (message: string) => void;
  preview: (next?: Structure) => void;
};

export function tone(block: Block) {
  const name = block.type || block.name;
  if (/spécifique/i.test(name)) return "specific";
  if (/compétition|réalisation/i.test(name)) return "race";
  if (/transition|récupération/i.test(name)) return "rest";
  return phaseTone(name);
}

export function Inspector({ view, editor, block, edit }: {
  view: View; editor: Editor; block?: SeasonBlock; edit: () => void;
}) {
  const { season, state, plan } = view;
  const original = season.structure.blocks.find(b => b.id === block?.id);
  const [input, setDraft] = useState(original);
  const draft = editor.draft?.blocks.find(b => b.id === block?.id) ?? input;
  const [splitting, setSplitting] = useState(false);
  const { locked, commit, warn } = editor;
  if (!draft || !block || !original) return <aside className={styles.inspector}>
    <h2>Blocs de la saison</h2><p>Sélectionnez un bloc ou ajoutez une période à la saison.</p>
  </aside>;
  if (view.locked) return <aside className={styles.inspector} data-color={tone(original)} aria-label="Détails du bloc">
    <strong>{block.name}</strong>
    <span>{date(block.start)} – {date(block.end)}</span>
    {original.type && <span>{original.type}</span>}
    {original.objective && <p>{original.objective}</p>}
    <Link href={planHref(plan,"block",block.weeks[0],block.id)}>Métriques du bloc</Link>
  </aside>;
  const structure = season.structure;
  const weeks = state.weeks.filter(w => overlap(w,draft));
  const boundaries = weeks.filter(w => w.start > draft.start && w.start <= draft.end);
  const editable = !editor.draft && !locked && original.start >= season.planned.start;
  const dirty = JSON.stringify(original) !== JSON.stringify(draft);
  const duration = weeks.length;
  function submit(form: HTMLFormElement) {
    if (!draft || !original || !editable) return;
    const next = resize(structure,original,{ start:draft.start, end:draft.end });
    next.blocks = next.blocks.map(b => b.id === draft.id ? draft : b);
    if (!splitting) return commit(next,draft.id);
    try {
      const id = crypto.randomUUID();
      commit(split(next,draft,String(new FormData(form).get("boundary")),id),id);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return <aside className={styles.inspector} data-color={tone(draft)} aria-label="Détails du bloc">
    <form onSubmit={e => { e.preventDefault(); submit(e.currentTarget); }}>
      <fieldset disabled={!editable}>
        <label className={styles.blockName}><i/><input aria-label="Nom du bloc" title={draft.name} required maxLength={200}
          value={draft.name} onChange={e => setDraft({ ...draft,name:e.target.value })}/></label>
        <div className={styles.dateFields}>
          {(["start","end"] as const).map(key => <label key={key}>{key === "start" ? "Début" : "Fin"}
            <input type="date" required min={season.planned.start} max={structure.end} value={draft[key]}
              onChange={e => setDraft({ ...draft,[key]:e.target.value })}/></label>)}
        </div>
        <p aria-live="polite">Durée <strong>{duration} semaine{duration !== 1 && "s"}</strong></p>
        <label>Type de bloc
          <select aria-label="Type de bloc" value={draft.type ?? ""} onChange={e => setDraft({ ...draft,type:e.target.value || undefined })}>
            <option value="">Non précisé</option>
            {["Préparation générale","Préparation spécifique","Précompétition","Compétition","Transition","Récupération","Développement technique"]
              .map(t => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Objectif du bloc
          <textarea rows={2} maxLength={200} value={draft.objective ?? ""} placeholder="À définir"
            onChange={e => setDraft({ ...draft,objective:e.target.value })}/>
        </label>
        {splitting && <label>Début du deuxième bloc
          <select name="boundary" required defaultValue={boundaries[Math.floor(boundaries.length/2)]?.start}>
            {boundaries.map(w => <option value={w.start} key={w.start}>S{w.number} · {date(w.start)}</option>)}
          </select>
        </label>}
        <div className={styles.actions}>
          {dirty || splitting ? <>
            <button type="button" onClick={() => { setDraft(original); setSplitting(false); }}>Annuler</button>
            <button className={styles.primary} type="submit" disabled={!duration || (splitting && !boundaries.length)}>
              <Check size={16}/>{splitting ? "Scinder" : "Enregistrer"}</button>
          </> : <>
            <button type="button" disabled={!boundaries.length} onClick={() => setSplitting(true)}><Split size={16}/>Scinder le bloc</button>
            <button type="button" className={styles.danger} onClick={() => {
              if (window.confirm("Supprimer « " + draft.name + " » et ses sous-phases ?"))
                commit({ ...structure,blocks:structure.blocks.filter(b => b.id !== draft.id) });
            }}><Trash2 size={16}/>Supprimer</button>
          </>}
        </div>
      </fieldset>
    </form>
    <div className={styles.more}>
      <Link href={planHref(plan,"block",block.weeks[0],block.id)}>Métriques du bloc</Link>
      <button type="button" disabled={!editable || dirty || splitting} onClick={edit}><Pencil size={14}/>Sous-phases</button>
    </div>
    {!locked && !editor.draft && !editable && <p>Ce bloc commence avant le rattachement.</p>}
  </aside>;
}

export function available(view: View) {
  return gaps(view.season.planned,view.season.blocks);
}
