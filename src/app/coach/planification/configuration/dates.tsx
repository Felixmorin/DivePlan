import { useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { days, iso, months } from "./periods";

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-CA", { ...options, timeZone: "UTC" });
const full = format({ day: "numeric", month: "long", year: "numeric" });
const month = format({ month: "long", year: "numeric" });
const short = format({ month: "short" });

export function dateLabel(value: string) {
  return value ? full.format(new Date(value)).replace(/^1 /, "1er ") : "Choisir une date";
}

export function PlanDatePicker({ label, value, change, invalid, fallback }: {
  label: string; value: string; change: (date: string) => void; invalid?: boolean; fallback: string;
}) {
  const popup = useRef<HTMLDialogElement>(null);
  const [cursor, setCursor] = useState(value || fallback);
  const [open, setOpen] = useState(false);
  const first = cursor.slice(0, 8) + "01";
  const monday = iso(first, -(new Date(first).getUTCDay() + 6) % 7);

  function move(date: string) {
    if (date.length !== 10 || date < "0100-01-01") return;
    setCursor(date);
    requestAnimationFrame(() => popup.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true }));
  }
  function shift(n: number) {
    const next = new Date(first);
    next.setUTCMonth(next.getUTCMonth() + n);
    const last = new Date(next);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    next.setUTCDate(Math.min(last.getUTCDate(), new Date(cursor).getUTCDate()));
    move(next.toISOString().split("T")[0]);
  }

  return <div className="field">
    <span>{label}</span>
    <button type="button" className="date" aria-label={label + ", " + dateLabel(value) + (invalid ? ", date invalide" : "")}
      aria-expanded={open} aria-haspopup="dialog" data-invalid={invalid} onClick={e => {
        const box = e.currentTarget.getBoundingClientRect();
        const dialog = popup.current!;
        setOpen(true);
        dialog.showModal();
        const height = dialog.offsetHeight;
        dialog.style.left = Math.max(8, Math.min(box.left, window.innerWidth - dialog.offsetWidth - 10)) + "px";
        dialog.style.top = Math.max(8, Math.min(window.innerHeight - height - 10,
          box.bottom + height + 8 <= window.innerHeight ? box.bottom + 6 : box.top - height - 6)) + "px";
        move(value || fallback);
      }}>{dateLabel(value)}<CalendarDays size={20}/></button>
    <dialog className="calendar" ref={popup} aria-label={label} onClose={() => setOpen(false)}
      onClick={e => { if (e.target === popup.current) popup.current.close(); }}>
      <div>
        <div className="heading">
          <button type="button" disabled={first === "0100-01-01"} aria-label="Mois précédent" onClick={() => shift(-1)}><ChevronLeft/></button>
          <strong aria-live="polite">{month.format(new Date(first))}</strong>
          <button type="button" disabled={first === "9999-12-01"} aria-label="Mois suivant" onClick={() => shift(1)}><ChevronRight/></button>
        </div>
        <div className="days" onKeyDown={e => {
          const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
          if (e.key in delta) move(iso(cursor, delta[e.key]));
          else if (e.key === "PageUp" || e.key === "PageDown") shift(e.key === "PageUp" ? -1 : 1);
          else return;
          e.preventDefault();
        }}>
          {["Lu","Ma","Me","Je","Ve","Sa","Di"].map(d => <span key={d}>{d}</span>)}
          {Array.from({ length: 42 }, (_, i) => {
            const date = iso(monday, i);
            return <button type="button" key={date} tabIndex={date === cursor ? 0 : -1}
              disabled={date.length !== 10 || date < "0100-01-01"} aria-label={dateLabel(date)} aria-pressed={value === date}
              data-other={date.slice(0, 7) !== first.slice(0, 7)}
              onClick={() => { change(date); popup.current?.close(); }}>{Number(date.slice(-2))}</button>;
          })}
        </div>
      </div>
    </dialog>
  </div>;
}

export function SeasonPeriodPreview({ start, end }: { start: string; end: string }) {
  if (!start || !end || days(start, end) < 1 || days(start, end) > 6999) return null;
  const dates = months(start, end);
  const years = new Map<string, number>();
  for (const d of dates) {
    const year = d.slice(0, 4);
    years.set(year, (years.get(year) ?? 0) + 1);
  }
  return <div className="period">
    <div className="heading"><strong><CalendarDays/>Période couverte</strong>{dates.length} mois</div>
    <div className="scroll">
      <div className="months" style={{ gridTemplateColumns: "repeat(" + dates.length + ", minmax(52px, 1fr))" }}>
        {dates.map(d => <span key={d}>{short.format(new Date(d))}</span>)}
        {Array.from(years, ([year, count]) => <b key={year} style={{ gridColumn: "span " + count }}>{year}</b>)}
      </div>
    </div>
  </div>;
}
