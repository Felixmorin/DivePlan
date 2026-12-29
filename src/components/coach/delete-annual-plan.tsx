"use client";

import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, LoaderCircle, ShieldCheck, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";
import { previewDeletion, confirmDeletion } from "@/app/coach/planification/configuration/actions";
import { dateLabel } from "@/app/coach/planification/configuration/dates";
import type { PlanOption } from "@/lib/annual-plan/navigation";

import styles from "./delete-annual-plan.module.css";

function initials(label: string) {
  return label.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toLocaleUpperCase("fr-CA");
}

type Preview = NonNullable<Awaited<ReturnType<typeof previewDeletion>>["value"]>;

export function DeleteAnnualPlan({ plan, options, triggerRef }: {
  plan: PlanOption;
  options: PlanOption[];
  triggerRef?: Ref<() => void>;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [deleteLinked, setDeleteLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = { groupId: plan.groupId, planId: plan.planId };

  const count = preview?.attached.length ?? 0;
  const confirmationLabel = !count ? "Supprimer le plan" :
    deleteLinked ? "Supprimer les " + (count + 1) + " plans" : "Supprimer uniquement le plan de groupe";
  const linked = options.filter(p => p.templateId === plan.planId);
  const athletes = new Map(linked.map(p => [p.athleteId, p]));

  async function open() {
    if (dialog.current?.open || submitting.current) return;
    setDeleteLinked(false);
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

  useImperativeHandle(triggerRef, () => open);

  async function confirm() {
    if (!preview || submitting.current || !dialog.current?.open) return;
    const token = deleteLinked ? preview.cascadeConfirmation : preview.confirmation;
    if (!token) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await confirmDeletion(target, token);
      if (!result.value) {
        setError(result.error!);
        return;
      }
      dialog.current?.close();
      notify(count && !deleteLinked
        ? "Plan de groupe supprimé. " + (count === 1 ? "Le plan individuel est conservé." : "Les " + count + " plans individuels sont conservés.")
        : "Suppression confirmée. Vous pouvez créer un nouveau plan aux mêmes dates.");
      router.replace(result.value);
    } catch {
      setError("Réponse indisponible. Actualisez la liste pour vérifier si le plan a été supprimé.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <>
    {!triggerRef && <Button type="button" variant="outline" onClick={open} disabled={busy}
      className="border-red-200 text-red-800 hover:border-red-400 hover:bg-red-50 hover:text-red-900">
      <Trash2 size={17} aria-hidden/>Supprimer le plan
    </Button>}
    <dialog ref={dialog} aria-labelledby="delete-plan-title" aria-describedby="delete-plan-summary"
      onCancel={e => { if (submitting.current) e.preventDefault(); }}
      className={styles.dialog}>
      <header className={styles.heading}>
        <span><Trash2 aria-hidden/></span>
        <h2 id="delete-plan-title">Supprimer ce plan de saison ?</h2>
        <button type="button" aria-label="Fermer" disabled={busy} onClick={() => dialog.current?.close()}>
          <X aria-hidden/>
        </button>
      </header>
      <div id="delete-plan-summary" className={styles.summary}>
        <CalendarDays aria-hidden/>
        <div>
          <strong>{plan.label} · {plan.name}</strong>
          <p>{dateLabel(plan.start)} – {dateLabel(plan.end)}</p>
        </div>
      </div>
      {preview && <>
        {count > 0 ? <>
          <fieldset className={styles.choice} disabled={busy}>
            <legend>Que faire des plans individuels liés au groupe ?</legend>
            <label>
              <input type="radio" name="linkedPlans" checked={!deleteLinked} onChange={() => setDeleteLinked(false)}/>
              <span>Conserver les plans individuels
                <small>Chaque plan devient autonome et garde les réglages hérités, les objectifs et les personnalisations de l’athlète.</small>
              </span>
            </label>
            <label>
              <input type="radio" name="linkedPlans" checked={deleteLinked} onChange={() => setDeleteLinked(true)}/>
              <span>Supprimer aussi les plans individuels
                <small>Les plans des athlètes ci-dessous et leurs personnalisations seront supprimés.</small>
              </span>
            </label>
          </fieldset>
          <ul className={styles.people} aria-label="Athlètes concernés" tabIndex={0}>
            {linked.map(p => <li key={p.planId}>
              <span aria-hidden>{initials(p.label)}</span>
              <div>{p.label}
                {(p.start !== plan.start || p.end !== plan.end || p.name !== plan.name) &&
                  <small>{p.name} · {dateLabel(p.start)} – {dateLabel(p.end)}</small>}
              </div>
            </li>)}
          </ul>
        </> : <p>{plan.athleteId ? "Seul le plan de cet athlète sera supprimé." :
          "Seul ce plan de groupe sera supprimé."}</p>}
        <div className={styles.history}>
          <ShieldCheck aria-hidden/>
          <div>Les séances réalisées, les résultats et l’historique seront conservés.
            <small>{count && !deleteLinked ? "Les dates des plans individuels restent réservées." : "Ces dates seront disponibles pour un nouveau plan."}</small>
          </div>
        </div>
      </>}
      {!preview && !error && <p role="status">Vérification des rattachements…</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        <Button variant="outline" type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Annuler</Button>
        <Button type="button" disabled={!preview || busy || !!error} onClick={confirm}>
          {busy ? <LoaderCircle className="animate-spin" aria-hidden/> : <Trash2 aria-hidden/>}
          {busy ? "Suppression…" : confirmationLabel}
        </Button>
      </div>
    </dialog>
  </>;
}
