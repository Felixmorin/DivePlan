import { todayAt } from "./season-summary";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { undoDraft, saveSeason, updatePublication } from "@/app/coach/planification/season-actions";
import type { Structure } from "@/app/coach/planification/configuration/periods";
import { useToast } from "@/components/ui/toast-provider";
import { checkStructure } from "@/lib/annual-plan/structure";
import type { View } from "./season-timeline";
import type { Panel } from "./season-editor";

type History = { planId:string; revision: number; publication?: number; past: Structure[]; future: Structure[] };
export function useDraftNotice() {
  const { notify } = useToast();
  const router = useRouter();
  return (data: { planId:string; groupId:string; expected:number; requestId:string }, reversible = true, published = true) => {
    const message = "Modification enregistrée." + (published ? " Le plan officiel reste inchangé." : "");
    if (!reversible) return notify(message,"success",{ draft:true });
    notify(message,"success",{
      label:"Annuler", draft:true, onClick:async () => {
        const ok = await undoDraft({ groupId:data.groupId,planId:data.planId },data.expected+1,data.requestId).catch(() => false);
        if (!ok) return notify("Annulation impossible. Vérifiez la dernière version du plan.","error");
        notify("Modification annulée.");
        router.refresh();
      }
    });
  };
}

export function useSeasonEditor({ plan,season,state }: View) {
  const recorded = useDraftNotice();
  const [panel, show] = useState<Panel>();
  const today = todayAt(season.checkedAt);
  const current = season.blocks.find(b => b.start <= today && today <= b.end);
  const [active, select] = useState(current?.id ?? state.block?.id);
  const open = !season.locked && !season.archived;
  const [pending, transition] = useTransition();
  const [preview, setPreview] = useState<Structure>();
  const { notify } = useToast();
  const router = useRouter();
  const { structure, revision } = season;
  const [history, setHistory] = useState<History>({ planId:plan.planId,revision, past:[], future:[] });
  const publication = season.publications[0]?.revision;
  const { past, future } = history.planId === plan.planId && history.revision === revision && history.publication === publication && !season.archived && !season.locked ? history : { past:[], future:[] };
  const selected = season.blocks.find(b => b.id === active) ?? season.blocks[0];
  const locked = !open || pending || !!panel;

  function warn(message: string) {
    notify(message,"error");
  }

  function toggle(archive = false) {
    if (pending || (panel && (open || archive)) || preview || (season.archived && !archive)) return;
    const action = archive ? (season.archived ? "restore" : "archive") : (open ? "lock" : "unlock");
    transition(async () => {
      const key = { groupId:plan.groupId, planId:plan.planId };
      const result = await updatePublication(key,revision,action)
        .catch(() => ({ error:"Connexion interrompue. Réessayez." }));
      if ("error" in result) return warn(result.error ?? "Échec du verrouillage.");
      notify(archive ? (season.archived ? "Plan restauré." : "Plan archivé.") : open ? "Plan verrouillé." : "Plan déverrouillé.");
      router.refresh();
    });
  }

  function remember(data: { structure?: Structure }) {
    if (data.structure) {
      setHistory({ planId:plan.planId,publication,revision:revision+1, past:[...past.slice(-39),structure], future:[] });
    }
  }

  function commit(next: Structure, id?: string, action: "edit" | "undo" | "redo" = "edit") {
    setPreview(undefined);
    if (locked || next === structure || JSON.stringify(next) === JSON.stringify(structure)) return;
    try {
      const weeks = checkStructure(season,next,state.weeks);
      if (plan.athleteId && weeks.length && !window.confirm("Semaines déjà planifiées · " + weeks.map(n => "S" + n).join(", ") +
        ". Les activités et les compétitions conserveront leurs dates. Continuer ?")) return;
    } catch (e) {
      warn((e as Error).message);
      return;
    }
    const previous = new Map(structure.blocks.map(b => [b.id,b]));
    const neighbors = id && action === "edit" ? next.blocks.filter(block => {
      const old = previous.get(block.id);
      return block.id !== id && old && (old.start !== block.start || old.end !== block.end);
    }) : [];
    if (neighbors.length && !window.confirm("Ajuster aussi les blocs voisins ?\n" +
      neighbors.map(b => b.name + " · " + b.start + " – " + b.end).join("\n"))) return;
    const data = { planId:plan.planId, groupId:plan.groupId, expected:revision, expectedPublication:publication ?? null, requestId:crypto.randomUUID(), structure:next };
    function saved(version: number) {
      setHistory({
        planId:plan.planId,publication,revision:version,
        past:action === "undo" ? past.slice(0,-1) : [...past.slice(-39),structure],
        future:action === "undo" ? [...future,structure] : action === "redo" ? future.slice(0,-1) : []
      });
      if (id) select(id);
    }
    transition(async () => {
      const result = await saveSeason(data).catch(() => ({ error:"" }));
      if ("error" in result) {
        router.refresh();
        warn(result.error?.startsWith("Conflit ") ? result.error : "Impossible d’enregistrer les modifications. Réessayez.");
        return;
      }
      saved(result.saved.revision);
      recorded(data,true,!!season.publications.length);
      router.refresh();
    });
  }
  return {
    panel, show, remember, pending, open, toggle, selected, preview,
    undo:past.length ? () => commit(past.at(-1)!,undefined,"undo") : undefined,
    redo:future.length ? () => commit(future.at(-1)!,undefined,"redo") : undefined,
    editor:{ draft:preview, selected:selected?.id ?? "", select, locked, commit, preview:setPreview, warn }
  };
}
