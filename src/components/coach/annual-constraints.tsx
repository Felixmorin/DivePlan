"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { reviewConstraint } from "@/app/coach/planification/constraint-actions";
import type { readAnnualConstraints } from "@/lib/annual-plan/service";
import { types, statuses } from "@/lib/annual-plan/constraints";
import type { Decision, Rule, Restriction, Impact } from "@/lib/annual-plan/constraints";
import { inside, overlap, type Period } from "@/lib/annual-plan/season";

type Data = Awaited<ReturnType<typeof readAnnualConstraints>>;
type Props = {
  owner: Pick<Decision, "groupId" | "athleteId" | "planId">;
  data: Data; today: string; back: string; name: string; block?: string;
};
type Preview = { input: Decision; confirmation: string; weeks: Impact[] };
const field = "grid min-w-0 gap-1 font-semibold";
const control = "min-h-11 w-full min-w-0 rounded-xl border border-[var(--color-border-strong)] bg-white p-2 font-normal";
const panel = "min-w-0 space-y-3 p-4 sm:p-5";
const date = (d: string) => d.split("-").reverse().join("/");
const range = (p: Period) => date(p.start) + (p.end === p.start ? "" : " – " + date(p.end));
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;
function load(x: Impact["before"]) {
  return x.sessions + " séance(s) · " + (x.volume === null ? "volume inconnu" : x.volume + " plongeons");
}

function Changes({ weeks }: { weeks: Impact[] }) {
  return <ul className="max-h-64 space-y-2 overflow-auto">
    {!weeks.length && <li>Aucune semaine concernée dans cette saison.</li>}
    {weeks.map(w => <li key={w.number}>
      <strong>S{w.number} · {range(w)}</strong>
      {w.overlaps > 0 && <span> · {w.overlaps} chevauchement(s)</span>}
      <p>{load(w.before)} → {load(w.after)}</p>
      <p>Écart de séances {w.after.sessions - w.before.sessions} · {w.before.volume === null || w.after.volume === null
        ? "Écart de volume inconnu" : "Écart de volume " + (w.after.volume - w.before.volume)}</p>
    </li>)}
  </ul>;
}

function Summary({ rule }: { rule: Rule }) {
  return <div className="min-w-0 [overflow-wrap:anywhere]">
    <strong>{rule.type} · {rule.status} · −{rule.reduction} %</strong>
    <p>{range(rule)} {rule.area && " · " + rule.area}</p>
    <p className="whitespace-pre-wrap">{rule.instruction}</p>
    {rule.review && <p>Réévaluation le {date(rule.review)}</p>}
  </div>;
}

export function AnnualConstraints({ data, owner, name, today, back, block }: Props) {
  const router = useRouter();
  const [selected, select] = useState(block ?? "");
  const period = data.blocks.find(b => b.id === selected) ?? data;
  const current = data.rules.filter(r => inside(today, r));
  const status = statuses.findLast(s => current.some(r => r.status === s)) ?? "Normal";
  const start = inside(today, period) ? today : period.start;
  const [editing, edit] = useState<Restriction>();
  const [mode, setMode] = useState<Rule["status"]>("Normal");
  const [preview, setPreview] = useState<Preview>();
  const [message, notify] = useState("");
  const [busy, transition] = useTransition();
  function open(row?: Restriction) {
    edit(row);
    setMode(row?.status ?? "Normal");
    setPreview(undefined);
    notify("");
    document.getElementById("constraint-editor")?.focus();
  }
  function submit(input: Decision, token?: string) {
    notify("");
    transition(async () => {
      const result = await reviewConstraint(input, token);
      if (!result.value) {
        setPreview(undefined);
        notify(result.error);
      } else if (token) {
        setPreview(undefined);
        router.refresh();
      } else setPreview({ input, ...result.value });
    });
  }
  function propose(rule: Rule | null, id?: string) {
    const requestId = crypto.randomUUID();
    submit({ ...owner, requestId, id: id ?? requestId, sequence: data.sequence, revision: data.revision, rule });
  }
  const length = days(period.start, period.end) + 1;
  const visible = data.rules.filter(r => overlap(r, period));
  return <div className="annual-shell space-y-4 text-sm">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p>{name}</p><h1 className="text-2xl font-black">Contraintes &amp; Absences</h1></div>
      <Button asChild variant="outline"><Link href={back}>Retour à la saison</Link></Button>
    </header>
    <Card className={panel}>
      <h2 className="text-lg font-bold">{date(today)} · {inside(today, data) ? status : "Hors saison"}</h2>
      {current.map(r => <p key={r.id}>{r.instruction} {r.review && "· Réévaluation le " + date(r.review)}</p>)}
      {current.length === 0 && inside(today, data) && <p>Aucune restriction active aujourd’hui.</p>}
      <label className={field}>Frise
        <select className={control} value={selected} onChange={e => select(e.target.value)}>
          <option value="">Saison entière</option>
          {data.blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <div className="flex justify-between font-semibold"><span>{date(period.start)}</span><span>{date(period.end)}</span></div>
      {!visible.length && <p>Aucune contrainte sur cette période.</p>}
      {visible.map(r => <div key={r.id}>
        <p>{r.type} · {range(r)} · {r.status} · −{r.reduction} %</p>
        <div className="my-1 h-3 overflow-hidden rounded bg-slate-100">
          <div className="h-full rounded bg-[var(--color-navy)]" style={{
            marginLeft: Math.max(0, days(period.start, r.start)) / length * 100 + "%",
            marginRight: Math.max(0, days(r.end, period.end)) / length * 100 + "%"
          }} />
        </div>
      </div>)}
      <p>Absences consignées en séance · {data.absences.filter(d => inside(d, period)).map(date).join(", ") || "Aucune"}</p>
    </Card>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className={panel}>
        <h2 id="constraint-editor" tabIndex={-1} className="text-lg font-bold">{editing ? "Réévaluer" : "Nouvelle contrainte"}</h2>
        {editing && <p>{[editing.name, editing.equipment, editing.position].filter(Boolean).join(" · ")}</p>}
        <form key={editing?.id ?? "new"} onChange={() => setPreview(undefined)} onSubmit={e => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const get = (key: string) => String(fields.get(key) ?? "");
          propose({ name:editing?.name, equipment:editing?.equipment, position:editing?.position, type: get("type") as Rule["type"], start: get("start"), end: get("end"),
            status: mode, area: get("area"), instruction: get("instruction"), review: get("review") || null,
            reduction: mode === "Repos" ? 100 : mode === "Normal" ? 0 : Number(get("reduction")) }, editing?.id);
        }}>
          <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className={field}>Type<select className={control} name="type" defaultValue={editing?.type}>
              {types.map(t => <option key={t}>{t}</option>)}</select></label>
            <label className={field}>Statut<select className={control} value={mode} onChange={e => setMode(e.target.value as Rule["status"])}>
              {statuses.map(t => <option key={t}>{t}</option>)}</select></label>
            <label className={field}>Du<input required name="start" type="date" min={data.start} max={data.end}
              defaultValue={editing?.start ?? start} className={control} /></label>
            <label className={field}>Au inclus<input required name="end" type="date" min={data.start} max={data.end}
              defaultValue={editing?.end ?? start} className={control} /></label>
            <label className={field}>Agrès / zone<input name="area" maxLength={120} defaultValue={editing?.area} className={control} /></label>
            <label className={field}>Réévaluation<input name="review" type="date" min={data.start} max={data.end}
              defaultValue={editing?.review ?? ""} className={control} /></label>
            {mode === "Adaptation légère" && <label className={field}>Réduction du volume (%)
              <input type="number" min="0" max="99" required name="reduction" className={control}
                defaultValue={editing?.status === mode ? editing.reduction : undefined} /></label>}
            <label className={field + " sm:col-span-2"}>Consigne partagée avec l’athlète
              <textarea required name="instruction" maxLength={1000} defaultValue={editing?.instruction} className={control} /></label>
            <p className="sm:col-span-2">Repos retire les séances du plan ajusté. En cas de chevauchement, la plus forte réduction s’applique une fois par créneau.</p>
            <Button type="submit">Prévisualiser</Button>
            {editing && <Button type="button" variant="outline" onClick={() => open()}>Quitter la modification</Button>}
          </fieldset>
        </form>
        <div role="status">{busy ? "Calcul en cours…" : message}</div>
        {preview && <section className="space-y-3 rounded-xl bg-slate-50 p-3" aria-label="Proposition">
          <h3 className="font-bold">{preview.input.rule ? "Proposition" : "Annuler cette contrainte"}</h3>
          {preview.input.rule ? <Summary rule={preview.input.rule} /> : editing && <Summary rule={editing} />}
          <p>Plan ajusté avant et après validation · toutes les séances de la période</p>
          <Changes weeks={preview.weeks} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => submit(preview.input, preview.confirmation)}>Valider l’ajustement</Button>
            <Button variant="outline" disabled={busy} onClick={() => setPreview(undefined)}>Abandonner</Button>
          </div>
        </section>}
      </Card>
      <Card className={panel}>
        <h2 className="text-lg font-bold">Périodes validées</h2>
        {data.rules.length === 0 && <p>Aucune décision enregistrée.</p>}
        {data.rules.map(r => <article key={r.id} className="space-y-2 border-t pt-3">
          <Summary rule={r} />
          {r.review && r.review <= today && today <= r.end && <p className="font-bold">Réévaluation à faire</p>}
          {data.stale.includes(r.id) && <p>Créneaux modifiés depuis la validation. Réévaluez cette période.</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} variant="outline" onClick={() => open(r)}>Réévaluer</Button>
            <Button disabled={busy} variant="outline" onClick={() => { open(r); propose(null, r.id); }}>Annuler la contrainte</Button>
          </div>
        </article>)}
      </Card>
    </div>
    <Card className={panel}>
      <h2 className="text-lg font-bold">Charge hebdomadaire</h2>
      <p>Volumes par créneau · Présences des séances liées · Vérifié le {date(data.checkedAt.slice(0, 10))} à {data.checkedAt.slice(11, 16)} UTC.
        Une séance sans volume renseigné rend le total inconnu.</p>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-white"><tr>{["Semaine", "Initial", "Avant contraintes", "Ajusté", "Réalisé"].map(h =>
            <th className="p-2" key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.weeks.filter(w => overlap(w, period)).map(w => <tr key={w.number} className="border-t">
            <th className="p-2">S{w.number} · {range(w)}</th>
            <td className="p-2">{load(w.initial)}</td><td className="p-2">{load(w.base)}{w.target !== null && <p>Cible · {w.target}</p>}</td>
            <td className="p-2">{load(w.adjusted)}</td>
            <td className="p-2">{w.completed} terminée(s) · {w.absent} absence(s)
              {w.unknown > 0 && " · " + w.unknown + " à confirmer"}
              {w.unavailable > 0 && " · " + w.unavailable + " source(s) indisponible(s)"}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </Card>
    <Card className={panel}>
      <h2 className="text-lg font-bold">Historique · 50 dernières décisions</h2>
      {data.history.map(e => <details key={e.sequence} className="border-t py-2">
        <summary className="cursor-pointer font-semibold">#{e.sequence} · {date(e.date.slice(0, 10))} UTC · {e.rule?.type ?? "Annulation"} · {e.id.slice(0, 8)} · Plan v{e.revision}</summary>
        {e.rule && <Summary rule={e.rule} />}
        <Changes weeks={e.impact.weeks} />
      </details>)}
      {!data.sequence && <p>Aucun ajustement.</p>}
    </Card>
    {data.sequence > 0 && <p role="status">Dernière décision enregistrée · n° {data.sequence}</p>}
  </div>;
}
