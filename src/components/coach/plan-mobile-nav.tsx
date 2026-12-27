"use client";

import { useRef } from "react";
import { CalendarDays, Users, Activity, Computer, Ellipsis, X } from "lucide-react";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { route } from "@/lib/annual-plan/navigation";

const primary = [
  { href: route, label: "Plan", icon: CalendarDays },
  { href: "/coach/athletes", label: "Athlètes", icon: Users },
  { href: "/coach/sessions", label: "Séances", icon: Activity },
  { href: "/coach/monitoring", label: "Monitoring", icon: Computer },
];

export function PlanMobileNav({ items, children }: {
  items: { href: string; label: string }[];
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const visible = primary.filter(link => items.some(item => item.href === link.href));
  const more = items.filter(item => !primary.some(link => link.href === item.href));
  const itemClass = "flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[clamp(10px,2.9vw,12px)] font-bold focus-visible:outline-2 focus-visible:-outline-offset-4";
  return (
    <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[var(--color-border)] bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {visible.map(({ href, label, icon: Icon }) => href === route ? (
        <span key={href} aria-current="page" className={itemClass + " bg-[var(--color-navy)] text-white"}>
          <Icon aria-hidden className="size-5 text-[var(--color-brand)]" />{label}
        </span>
      ) : (
        <Link key={href} href={href} className={itemClass}><Icon aria-hidden className="size-5" />{label}</Link>
      ))}
      <button type="button" className={itemClass} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <Ellipsis aria-hidden className="size-5" />Plus
      </button>
      <dialog ref={dialog} aria-labelledby="plan-more" className="fixed inset-x-0 top-auto bottom-0 mx-auto max-h-[85dvh] w-full max-w-lg rounded-t-3xl bg-white p-5 pb-[calc(1rem+env(safe-area-inset-bottom))] text-[var(--color-ink)] backdrop:bg-black/40">
        <div className="flex items-center justify-between">
          <h2 id="plan-more" className="text-lg font-black">Plus</h2>
          <Button size="icon" variant="ghost" aria-label="Fermer" onClick={() => dialog.current?.close()}><X /></Button>
        </div>
        {more.map(item => (
          <Link key={item.href} href={item.href} onClick={() => dialog.current?.close()}
            className="flex min-h-11 items-center border-b border-[var(--color-border)] text-sm font-bold">{item.label}</Link>
        ))}
        {children}
      </dialog>
    </nav>
  );
}
