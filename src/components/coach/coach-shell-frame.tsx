"use client";

import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity, Award, ChartNoAxesCombined, CalendarDays, CalendarRange, ChevronDown, CirclePlay, Computer,
  Ellipsis, Files, House, Layers3, LayoutDashboard, Library, PanelLeftClose,
  PanelLeftOpen, Settings, Trophy, UserRound, Users, UsersRound, Waves, X,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/ui/app-link";
import styles from "./coach-shell.module.css";

type Destination = {
  href: string;
  label: string;
  icon: LucideIcon;
  feature?: string;
  restricted?: boolean;
  mobile?: string;
};

const plan = "/coach/planification";
const competitions = plan + "?tab=competitions";
// Evaluations belong to a specific athlete. The directory has no global evaluations tab.
function navigation(athletePath?: string): { heading: string; items: Destination[] }[] {
  return [
    { heading: "", items: [
      { href: "/coach", label: "Tableau de bord", icon: LayoutDashboard, feature: "dashboard", mobile: "Accueil" },
    ] },
    { heading: "Entraînement", items: [
      { href: "/coach/planning", label: "Calendrier", icon: CalendarDays, feature: "calendar", mobile: "Calendrier" },
      { href: plan, label: "Planification", icon: CalendarRange, feature: "planning", restricted: true },
      { href: "/coach/sessions", label: "Séances", icon: Activity, feature: "sessions", mobile: "Séances" },
    ] },
    { heading: "Performance", items: [
      { href: competitions, label: "Compétitions", icon: Trophy, feature: "planning", restricted: true },
      { href: "/coach/simulations", label: "Simulations", icon: Layers3, feature: "simulations" },
      ...(athletePath ? [{
        href: athletePath + "?tab=evaluations", label: "Évaluations", icon: ChartNoAxesCombined, feature: "athletes",
      }] : []),
    ] },
    { heading: "Gestion sportive", items: [
      { href: "/coach/athletes", label: "Athlètes", icon: Users, feature: "athletes", mobile: "Athlètes" },
      { href: "/coach/groups", label: "Groupes", icon: UsersRound, feature: "groups" },
    ] },
    { heading: "Ressources", items: [
      { href: "/coach/library", label: "Bibliothèque", icon: Library, feature: "library", restricted: true },
      { href: "/coach/templates", label: "Modèles", icon: Files, feature: "templates", restricted: true },
      { href: "/coach/replay", label: "Replay", icon: CirclePlay },
    ] },
    { heading: "Outils", items: [
      { href: "/coach/milestones", label: "Milestones", icon: Award, feature: "simulations", restricted: true },
      { href: "/coach/monitoring", label: "Monitoring", icon: Computer, feature: "monitoring", restricted: true },
    ] },
  ];
}

const settings = { href: "/coach/settings", label: "Paramètres", icon: Settings, feature: "settings", restricted: true };

type Props = {
  children: ReactNode;
  signOut: ReactNode;
  name: string;
  club?: string;
  logo?: string;
  preference?: "compact" | "wide";
  blocked: string[];
  fullAccess: boolean;
};

export function CoachShellFrame({ children, signOut, name, club, logo, preference, blocked, fullAccess }: Props) {
  const pathname = usePathname();
  const params = useSearchParams();
  const athletePath = /^\/coach\/athletes\/[^/]+$/.test(pathname) ? pathname : undefined;
  const tab = params.get("tab");
  const current = pathname === plan && tab === "competitions" ? competitions : pathname;
  const [width, setWidth] = useState(preference);
  const overlay = useRef<HTMLDialogElement>(null);
  const touchStart = useRef<number | null>(null);
  const tooltip = useRef<HTMLSpanElement>(null);

  function allowed(item: Destination) {
    return (!item.restricted || fullAccess) && (!item.feature || !blocked.includes(item.feature));
  }
  const sections = navigation(athletePath).map(group => ({ ...group, items: group.items.filter(allowed) }));
  const primary = sections.flatMap(group => group.items).filter(item => item.mobile);
  function matches(href: string) {
    if (athletePath && href === athletePath + "?tab=evaluations") return tab === "evaluations";
    return current === href || (href !== "/coach" && current.startsWith(href + "/"));
  }

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const tablet = window.matchMedia("(min-width: 768px)");
    const close = () => {
      document.querySelectorAll<HTMLDialogElement>("#coach-sidebar dialog[open], #coach-more dialog[open]").forEach(dialog => dialog.close());
      overlay.current?.close();
    };
    desktop.addEventListener("change", close);
    tablet.addEventListener("change", close);
    return () => {
      desktop.removeEventListener("change", close);
      tablet.removeEventListener("change", close);
    };
  }, []);

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      overlay.current?.showModal();
      return;
    }
    const next = event.currentTarget.getAttribute("aria-expanded") === "false" ? "wide" : "compact";
    setWidth(next);
    document.cookie = `coach-sidebar=${next}; Path=/coach; Max-Age=31536000; SameSite=Lax`;
  }

  function showHint(target: EventTarget) {
    const trigger = target instanceof Element && target.closest<HTMLElement>("[data-hint]");
    const hint = tooltip.current;
    if (!hint || !trigger || trigger.closest("aside")?.offsetWidth !== 72) return;
    const rect = trigger.getBoundingClientRect();
    hint.textContent = trigger.dataset.hint ?? "";
    hint.style.top = Math.max(20, Math.min(innerHeight - 20, rect.top + rect.height / 2)) + "px";
    hint.hidden = false;
  }

  function hideHint() {
    if (tooltip.current) tooltip.current.hidden = true;
  }

  function link({ href, label, icon: Icon, mobile }: Destination) {
    let target = href;
    if (pathname === plan && href === competitions) {
      const context = new URLSearchParams({ tab: "competitions" });
      for (const key of ["season", "group", "athlete"]) {
        const value = params.get(key);
        if (value) context.set(key, value);
      }
      target = plan + "?" + context;
    }
    const active = matches(href) && !(href === "/coach/athletes" && athletePath && tab === "evaluations");
    return (
      <Link key={href} href={target} aria-current={active ? "page" : undefined}
        data-hint={label} data-primary={!!mobile} aria-label={label} className={styles.row}>
        <Icon /><span>{label}</span>
      </Link>
    );
  }

  function menu(drawer: boolean) {
    return <>
      <div className={styles.header}
        onTouchStart={event => { touchStart.current = event.touches[0].clientY; }}
        onTouchEnd={event => {
          if (drawer && touchStart.current !== null && event.changedTouches[0].clientY - touchStart.current > 60) overlay.current?.close();
          touchStart.current = null;
        }}>
        {drawer && <span className={styles.handle} />}
        <div className={styles.brand}>
          <span className={styles.logo}>
            {logo ? <Image src={logo} alt={club || "Logo du club"} width={48} height={48} /> : <Waves />}
          </span>
          <strong>DivePlan</strong>
        </div>
        {drawer ? <>
          <h2>Plus</h2>
          <button aria-label="Fermer le menu" onClick={() => overlay.current?.close()}><X /></button>
        </> : <>
          <button className={styles.collapse} aria-label="Replier le menu" aria-controls="coach-sidebar"
            aria-expanded="true" onClick={toggle}><PanelLeftClose /></button>
          <button className={styles.expand} aria-label="Déployer le menu" data-hint="Déployer le menu"
            aria-expanded="false" onClick={toggle}><PanelLeftOpen /></button>
        </>}
      </div>
      <nav className={styles.list} aria-label="Navigation coach" onScroll={hideHint}>
        {sections.map(({ heading, items }) => items.length > 0 && (
          <div key={heading} className={styles.group}>
            {heading && <h2>{heading}</h2>}
            {items.map(link)}
          </div>
        ))}
      </nav>
      <footer className={styles.footer}>
        {allowed(settings) && link(settings)}
        <Profile name={name} club={club} settingsEnabled={allowed(settings)} signOut={signOut} />
      </footer>
    </>;
  }

  return (
    <div className={styles.shell} data-width={width}>
      <aside id="coach-sidebar" className={styles.panel}
        onMouseOver={event => showHint(event.target)} onMouseOut={hideHint}
        onFocus={event => showHint(event.target)} onBlur={hideHint} onClick={hideHint}
        onKeyDown={event => { if (event.key === "Escape") hideHint(); }}>
        {menu(false)}
        <span className={styles.tooltip} hidden aria-hidden ref={tooltip} />
      </aside>
      <nav aria-label="Navigation principale" className={styles.bottom}>
        {primary.map(({ href, mobile, icon }) => {
          const Icon = href === "/coach" ? House : icon;
          return <Link key={href} href={href} aria-current={matches(href) ? "page" : undefined}>
            <Icon />{mobile}
          </Link>;
        })}
        <button aria-haspopup="dialog" aria-controls="coach-more"
          data-active={!primary.some(item => matches(item.href))}
          onClick={() => overlay.current?.showModal()}>
          <Ellipsis />Plus
        </button>
      </nav>
      <dialog ref={overlay} id="coach-more" aria-label="Menu coach" className={styles.drawer}
        onClick={event => {
          if (event.target === event.currentTarget || (event.target as Element).closest("a")) event.currentTarget.close();
        }}>
        <div className={styles.panel}>{menu(true)}</div>
      </dialog>
      {children}
    </div>
  );
}

function Profile({ name, club, settingsEnabled, signOut }: Pick<Props, "name" | "club" | "signOut"> & { settingsEnabled: boolean }) {
  const account = useRef<HTMLDialogElement>(null);
  const parts = name.split(/\s+/);
  const initials = ((parts[0][0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();

  return <>
    <button className={styles.profile} aria-label={`Compte de ${name}`} data-hint={name}
      aria-haspopup="dialog" onClick={() => account.current?.showModal()}>
      <span className={styles.avatar}>{initials}</span>
      <span>{name}</span>
      <ChevronDown />
    </button>
    <dialog className={styles.account} aria-label="Mon compte" ref={account}
      onClick={event => {
        if (event.target === event.currentTarget || (event.target as Element).closest("a")) event.currentTarget.close();
      }}>
      <div>
        <div className={styles.identity}>
          <div><strong>{name}</strong>{club && <small>{club}</small>}</div>
          <button aria-label="Fermer le compte" onClick={() => account.current?.close()}><X /></button>
        </div>
        {settingsEnabled && <>
          <Link href="/coach/settings/account"><UserRound />Mon compte</Link>
          <Link href="/coach/settings#club"><Settings />Gestion du club</Link>
        </>}
        {signOut}
      </div>
    </dialog>
  </>;
}
