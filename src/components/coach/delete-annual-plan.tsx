"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";
import { previewDeletion, confirmDeletion } from "@/app/coach/planification/configuration/actions";
import { dateLabel } from "@/app/coach/planification/configuration/dates";
import type { PlanOption } from "@/lib/annual-plan/navigation";

type Preview = NonNullable<Awaited<ReturnType<typeof previewDeletion>>["value"]>;

export function DeleteAnnualPlan({ plan, options }: { plan: PlanOption; options: PlanOption[] }) {
  const router = useRouter();
  const { notify } = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const target = { groupId: plan.groupId, planId: plan.planId };

  const linked = options.filter(p => p.templateId === plan.planId);
  const athletes = new Map(linked.map(p => [p.athleteId, p]));

  async function open() {
    if (dialog.current?.open || submitting.current) return;
    setPreview(undefined);
    setError("");
    dialog.current?.showModal();
    try {
      const result = await previewDeletion(target);
      if (!dialog.current?.open) return;
      if (!result.value) return setError(result.error!);
      const current = result.value;
      if (current.athleteId !== plan.athleteId || current.name !== plan.name ||
        current.start !== plan.start || current.end !== plan.end ||
        current.attached.length !== linked.length || current.attached.some(id => !athletes.has(id))) {
        return setError("Ce plan a changé. Actualisez la page avant de le supprimer.");
      }
      setPreview(current);
    } catch {
      setError("Impossible de vérifier les plans concernés. Fermez cette fenêtre et réessayez.");
    }
  }

  async function confirm() {
    if (!preview || submitting.current || !dialog.current?.open) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await confirmDeletion(target, preview.confirmation);
      if (!result.value) {
        setError(result.error!);
        return;
      }
      dialog.current?.close();
      notify("Plan supprimé. Vous pouvez créer un nouveau plan aux mêmes dates.");
      router.replace(result.value);
    } catch {
      setError("Réponse indisponible. Actualisez la liste pour vérifier si le plan a été supprimé.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <>
    <Button type="button" variant="outline" onClick={open} disabled={busy}
      className="border-red-200 text-red-800 hover:border-red-400 hover:bg-red-50 hover:text-red-900">
      <Trash2 size={17} aria-hidden/>Supprimer le plan
    </Button>
    <dialog ref={dialog} aria-labelledby="delete-plan-title" aria-describedby="delete-plan-summary"
      onCancel={e => { if (submitting.current) e.preventDefault(); }}
      className="m-auto max-h-[90dvh] w-[min(32rem,92vw)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-[var(--color-ink)] shadow-xl backdrop:bg-slate-950/40">
      <h2 id="delete-plan-title" className="text-xl font-bold">Supprimer ce plan annuel ?</h2>
      <p id="delete-plan-summary" className="mt-4 font-semibold">{plan.label} · {plan.name}<br/>
        {dateLabel(plan.start)} – {dateLabel(plan.end)}</p>
      {preview && <div className="mt-4 space-y-3 text-sm leading-6">
        {preview.attached.length ? <>
          <p>Le plan du groupe et <strong>{preview.attached.length === 1 ? "le plan individuel rattaché" :
            "les " + preview.attached.length + " plans individuels rattachés"}</strong> seront supprimés,
            y compris leurs personnalisations.</p>
          <ul className="max-h-36 list-disc overflow-y-auto pl-5">
            {linked.map(p =>
              <li key={p.planId}>{p.label} · {p.name} ({p.start} – {p.end})</li>)}
          </ul>
        </> : <p>{plan.athleteId ? "Seul le plan de cet athlète sera supprimé." :
          "Seul ce plan de groupe sera supprimé."}</p>}
        <p>Les séances réalisées, les résultats et l’historique seront conservés. La suppression libérera ces dates pour un nouveau plan.</p>
      </div>}
      {!preview && !error && <p className="mt-4" role="status">Vérification des rattachements…</p>}
      {error && <p className="mt-4 text-sm font-medium text-red-800" role="alert">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="outline" type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Annuler</Button>
        <Button type="button" disabled={!preview || busy || !!error} onClick={confirm}
          className="bg-red-700 text-white hover:bg-red-800">
          {busy ? <LoaderCircle className="animate-spin" size={17}/> : <Trash2 size={17}/>}
          {busy ? "Suppression…" : "Confirmer la suppression"}
        </Button>
      </div>
    </dialog>
  </>;
}
