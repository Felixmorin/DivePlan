import { useCallback, useEffect, useState } from "react";
import { newSession, restore, type Props, type Session } from "./draft";

export function useWizardSession(props: Props, published: boolean) {
  const [context] = useState(props);
  const active = context.options.find(o => o.planId === context.season);
  const planKey = context.replacement ? "new:" + context.replacement.id : active?.planId;
  const key = "annual-configuration-v1-" + context.coachId + (planKey ? ":" + planKey : "");
  const [session, setSession] = useState<Session>();
  const [saved, setSaved] = useState<boolean>();
  const [dirty, setDirty] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [problem, setProblem] = useState(false);
  const save = useCallback((value: Session) => {
    try {
      const serialized = JSON.stringify(value);
      sessionStorage.setItem(key, serialized);
      if (sessionStorage.getItem(key) !== serialized) throw new Error("Sauvegarde non confirmée");
      setSaved(true);
      return true;
    } catch { setSaved(false); return false; }
  }, [key]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let entry;
      try {
        const raw = sessionStorage.getItem(key);
        if (raw) {
          entry = restore(raw, context);
          setProblem(!entry);
        }
      } catch { setSaved(false); }
      setRecovered(!!entry);
      setDirty(!!entry);
      setSession(entry ?? newSession(context, active));
    }, 0);
    return () => clearTimeout(timer);
  }, [active, context, key]);

  useEffect(() => {
    if (!session || published || problem) return;
    const flush = () => { save(session); };
    const saveOnLeave = () => { if (document.visibilityState === "hidden") flush(); };
    function warn(event: BeforeUnloadEvent) {
      if (dirty && saved !== true) event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    const timer = window.setTimeout(flush, 400);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", saveOnLeave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", saveOnLeave);
      window.removeEventListener("beforeunload", warn);
    };
  }, [session, published, save, problem, dirty, saved]);

  function view(values: Pick<Partial<Session>, "expanded" | "edit">) {
    setSession(current => current && { ...current, ...values });
    if ("edit" in values) setDirty(true);
    setSaved(undefined);
  }

  function update(value: Session) {
    setSession(value);
    setDirty(true);
    if (session?.step !== value.step) save(value);
    else setSaved(undefined);
  }

  function clear() {
    try { sessionStorage.removeItem(key); } catch { return false; }
    return true;
  }

  return { session, view, update, clear, dirty, saved, recovered, problem, restart: () => setProblem(false),
    retry: () => session && save(session) };
}
