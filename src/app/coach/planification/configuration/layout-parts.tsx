import { ArrowLeft, ArrowRight, Check, LoaderCircle, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./wizard.module.css";

export function Choice({ name, icon: Icon, title, description, checked, choose }: {
  name: string; icon: LucideIcon; title: string; description: string; checked: boolean; choose: () => void;
}) {
  return <label className="choice">
    <input name={name} type="radio" checked={checked} onChange={choose}/>
    <Icon size={26}/><span><strong>{title}</strong><small>{description}</small></span>
  </label>;
}

const titles = ["Groupe et saison", "Athlètes", "Entraînement", "Objectifs et compétitions", "Périodisation", "Vérification"];

function AnnualPlanStepper({ step, go, reached }: { step: number; go: (step: number) => void; reached: number }) {
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const nav = list.current!;
    function align() {
      const label = nav.querySelector<HTMLElement>('[aria-current] span')!;
      nav.style.setProperty("--offset", (label.getBoundingClientRect().left - nav.getBoundingClientRect().left) + "px");
      nav.style.setProperty("--length", label.getBoundingClientRect().width + "px");
    }
    const observer = new ResizeObserver(align);
    for (const button of nav.querySelectorAll("button")) observer.observe(button);
    observer.observe(nav);

    align();
    return () => observer.disconnect();
  }, [step]);
  return <nav aria-label="Configuration du plan">
    <div className="mobileStep">Étape {step + 1} sur 6 · {titles[step]}</div>
    <ol className="steps" ref={list}>
      {titles.map((title, i) => <li key={title} data-complete={i < step}>
        <button type="button" disabled={i > reached} aria-current={i === step ? "step" : undefined}
          aria-label={title} onClick={() => go(i)}>
          <b>{i < step ? <Check/> : i + 1}</b><span>{title}</span>
        </button>
      </li>)}
    </ol>
  </nav>;
}

export function AnnualPlanWizardLayout({ step, subtitle, left, right, go, reached, back, next, exit, status,
  busy, disabled, error, reverse }: {
  step: number; subtitle: string; left: ReactNode; right: ReactNode; go: (step: number) => void;
  reached: number; back: () => void; next: () => void; exit: () => void; status: ReactNode;
  busy: boolean; disabled: boolean; error: string; reverse: boolean;
}) {
  const alert = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);
  return <div className={styles.wizard} aria-busy={busy}>
    <div className="inner">
      <header>
        <div><h1>Configurer le plan annuel</h1><p>{subtitle}</p></div>
        <button type="button" onClick={exit} disabled={busy}><ArrowLeft/>Retour au plan</button>
      </header>
      <fieldset disabled={busy} className="body">
        <AnnualPlanStepper step={step} reached={reached} go={go}/>
        <div className="columns" data-step={step} data-reverse={reverse} key={step}>
          <section>{left}</section>
          {right && <section>{right}</section>}
        </div>
      </fieldset>
      <footer>
        {error && <p ref={alert} tabIndex={-1} role="alert">{error}</p>}
        <button type="button" className="outline" disabled={busy} onClick={back}>
          {step > 0 && <ArrowLeft/>}{step > 0 ? "Précédent" : "Annuler"}
        </button>
        <span role="status">{status}</span>
        <button type="button" className="primary" disabled={disabled || busy} onClick={next}>
          {busy ? <LoaderCircle className="spin"/> : step === 5 && <Check/>}
          {step === 5 ? "Créer le plan annuel" : "Continuer"}
          {step !== 5 && !busy && <ArrowRight className="next"/>}
        </button>
      </footer>
    </div>
  </div>;
}
