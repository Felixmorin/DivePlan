"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmCompetition } from "@/app/coach/planification/competition-actions";
import type { readAnnualCompetitions } from "@/lib/annual-plan/service";
import { planHref, type Navigation, type PlanOption } from "@/lib/annual-plan/navigation";
import {
  awarded, competitionCommand, stages, states, sheet, parseSheet, reached, roundTotal, sameList, targetPoints, sumPoints,
  type Round, type CompetitionCommand
} from "@/lib/annual-plan/competition";
import styles from "./annual-competitions.module.css";

export type Competitions = Awaited<ReturnType<typeof readAnnualCompetitions>>["competition"];
type Detail = NonNullable<Competitions["detail"]>;
type Entry = Detail["entries"][number];
type Props = { plan: PlanOption; data: Competitions };
const fmt = (value?: number | null) => value == null ? "—" : value.toLocaleString("fr-CA", { maximumFractionDigits: 9 });
const verdict = (value?: boolean | null) => value == null ? "À établir" : value ? "Oui" : "Non";
const kinds = { goal: "Objectif", result: "Résultat", review: "Bilan" };
const entryKey = (e: Pick<Entry, "discipline" | "apparatus" | "height">) =>
  JSON.stringify([e.discipline,e.apparatus,e.height]);
const entryName = (e: Entry) => e.discipline + " · " + e.apparatus + " " + fmt(e.height) + " m";

export function AnnualCompetitions({ plan, data, state }: Props & { state: Navigation }) {
  const { blocks, block, week, weeks } = state;
  const { events, selected, detail } = data;
  const href = planHref(plan,"competitions",week.number,block?.id);
  return <div className={styles.split}>
    <Card className="min-w-0 space-y-4 p-4">
      <h2 className="text-xl font-black">Calendrier</h2>
      <nav className="flex flex-wrap gap-2" aria-label="Blocs de compétition">
        {blocks.map(b => <Link key={b.id} className={styles.tab} aria-current={b.id === block?.id ? "page" : undefined}
          href={planHref(plan,"competitions",weeks.find(w => w.end >= b.start)?.number,b.id)}>{b.name}</Link>)}
        {!block && <strong>Hors bloc</strong>}
      </nav>
      {!events.length && <p>Aucun événement dans cette période.</p>}
      {events.map(e => <Link key={e.id} href={href + "&meet=" + encodeURIComponent(e.id)}
        aria-current={selected?.id === e.id ? "true" : undefined} className={styles.meet}>
        <span>{e.type === "CAMP" ? "Camp" : "Compétition"}{e.planned && " · Planifiée"}{e.cancelled && " · Annulée"}</span>
        <strong>{e.title}</strong>
        <span>{e.date}{e.end !== e.date && " au " + e.end}</span>
        <span>{e.duration != null ? e.duration + " min" : e.date !== e.end
          ? 1 + (Date.parse(e.end)-Date.parse(e.date))/86400000 + " jours" : "Durée inconnue"} · {e.location || "Lieu inconnu"}</span>
      </Link>)}
      <p className="text-xs">Planning · {data.checkedAt.slice(0,16).replace("T"," ")} UTC</p>
    </Card>
    <Card className="min-w-0 space-y-4 p-4 sm:p-6">
      <h2 className="text-xl font-black">{selected?.title ?? "Compétitions"}</h2>
      {selected?.type === "CAMP" ? <p>Camp · {selected.location || "Lieu inconnu"} · Aucune ronde applicable.</p>
        : !plan.athleteId ? <p>Sélectionnez un athlète pour voir ses épreuves et valider son bilan.</p>
        : detail && selected ? <EntryView key={plan.planId + selected.id} plan={plan} data={data} detail={detail} />
        : <p>Les épreuves s’afficheront à la sélection d’une compétition.</p>}
    </Card>
  </div>;
}

function EntryView({ plan, data, detail }: Props & { detail: Detail }) {
  const [choice, choose] = useState(detail.entries.length ? entryKey(detail.entries[0]) : "");
  const entry = detail.entries.find(e => entryKey(e) === choice);
  const rounds = detail.rounds.filter(r => r.entryId === entry?.id);
  const [stage, select] = useState<Round["stage"]>(rounds[0]?.stage ?? stages[0]);
  const available = stages.filter(s => s === stage || rounds.some(r => r.stage === s));
  const missing = stages.filter(s => !available.includes(s));
  const history = rounds.filter(r => r.stage === stage);
  const goal = history.find(r => r.kind === "goal");
  const result = history.find(r => r.kind === "result");
  const last = history.find(r => r.kind === "review");
  const review = last?.resultVersion === result?.version && last?.goalVersion === (goal?.version ?? 0) ? last : undefined;
  const target = roundTotal(goal);
  const actual = roundTotal(result);
  const meet = data.selected!;
  const [message, report] = useState("");
  const [pending, start] = useTransition();
  const [editor, edit] = useState<Round["kind"] | null>(null);
  function close() {
    edit(null);
    report("");
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "").trim();
    const numeric = (key: string) => field(key) ? Number(field(key).replace(",",".")) : null;
    const replay = field("replay");
    try {
      let change: CompetitionCommand["change"];
      if (editor === "review") {
        change = { kind: editor, mental: field("mental"), tactics: field("tactics"),
          resultVersion: result!.version, goalVersion: goal?.version ?? 0,
          dives: result!.dives.map(({ position }) => ({
            position, focus: field("focus"+position), achieved: field("ok"+position) ? field("ok"+position) === "yes" : null
          })) };
      } else if (editor === "goal") {
        change = { kind: editor, potential: numeric("potential"), total: numeric("total"), factor: numeric("factor"),
          reference: field("reference"), dives: parseSheet(field("sheet")).map(d => ({ ...d, focus: field("focus"+d.position) })) };
      } else if (replay) {
        change = { kind: "result", reference: "Replay", status: "OK", total: null, dives: [], replay };
      } else {
        change = { kind: "result", reference: field("reference"), status: field("status") as keyof typeof states,
          total: numeric("total"), dives: parseSheet(field("sheet")) };
      }
      const command = competitionCommand.parse({
        groupId: plan.groupId, planId: plan.planId, revision: data.revision, athleteId: plan.athleteId,
        eventId: meet.id, stage, expected: history.find(r => r.kind === editor)?.version ?? 0,
        discipline: entry?.discipline ?? field("discipline"), apparatus: entry?.apparatus ?? field("apparatus"),
        height: entry?.height ?? numeric("height"), confirmed: form.has("confirmed"), change
      });
      report("Enregistrement…");
      start(async () => {
        const value = await confirmCompetition(command);
        if (value.error || !value.receipt) return report(value.error ?? "Échec de la validation.");
        edit(null);
        report((value.receipt.duplicate ? "Déjà enregistré" : "Validation enregistrée") + " · v" + value.receipt.version);
        if (!entry) choose(entryKey(command));
      });
    } catch {
      report("Vérifiez les champs, l’ordre unique, les codes, les DD positifs, les notes sur 10 et le statut.");
    }
  }
  return <div className={styles.detail}>
    <label>Épreuve et agrès
      <select disabled={pending} value={choice} onChange={e => {
        close();
        choose(e.target.value);
        const id = detail.entries.find(row => entryKey(row) === e.target.value)?.id;
        select(detail.rounds.find(r => r.entryId === id)?.stage ?? stages[0]);
      }}>
        {detail.entries.map(e => <option key={e.id} value={entryKey(e)}>{entryName(e)}</option>)}
        <option value="">Nouvelle épreuve</option>
      </select>
    </label>
    <div className="flex flex-wrap gap-2">
      {available.map(s => {
        const r = rounds.find(row => row.stage === s && row.kind === "result");
        return <button type="button" disabled={pending} key={s} aria-pressed={stage === s} className={styles.tab}
          onClick={() => { close(); select(s); }}>{s} · {r?.status ? states[r.status] : "—"}</button>;
      })}
      {!!missing.length && <select className="max-w-48" aria-label="Choisir une ronde supplémentaire"
        value="" disabled={pending} onChange={e => { close(); select(e.target.value as Round["stage"]); }}>
        <option value="" disabled>Autre ronde…</option>
        {missing.map(s => <option key={s}>{s}</option>)}
      </select>}
    </div>
    {entry && <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Potentiel",fmt(goal?.potential)],["Cible",fmt(target)],["Résultat",fmt(actual)],["Objectif atteint",verdict(reached(actual,target))]]
          .map(([title,value]) => <div key={title}><dt className="text-xs">{title}</dt><dd className="text-lg font-black">{value}</dd></div>)}
      </dl>
      {goal && <p>Objectif v{goal.version} · {goal.reference} · Facteur {fmt(goal.factor)}</p>}
      {goal && goal.dives.length > 0 && <p>Cible des passages · {fmt(sumPoints(goal.dives.map(d => targetPoints(d,goal.factor))))} pts</p>}
      {!result ? <p>Ronde sans résultat.</p> : <p>{states[result.status!]} · {result.reference} · v{result.version}</p>}
      <Passages goal={goal} result={result} review={review} />
      {last && !review && <p>Résultat révisé. Bilan à revalider.</p>}
      {review && <p>Bilan validé · Mental : {review.mental || "—"} · Tactique : {review.tactics || "—"}</p>}
      {!!history.length && <details><summary>Historique et provenance ({history.length})</summary>
        {history.map(r => <details key={r.kind+r.version} className="mt-2 border-l-2 pl-3">
          <summary>{kinds[r.kind]} v{r.version} · {r.createdAt.slice(0,16).replace("T"," ")} UTC</summary>
          <p>{r.source} · {r.reference} · Coach {r.coachId}</p>
          {r.kind === "review" ? <p>Résultat v{r.resultVersion} · Objectif v{r.goalVersion} · {r.mental} · {r.tactics}</p>
            : <p>{r.status ? states[r.status] : "Potentiel " + fmt(r.potential) + " · Facteur " + fmt(r.factor)} · {fmt(roundTotal(r))} pts</p>}
          {r.dives.map(d => <p key={d.position}>{d.position}. {d.code} · DD {fmt(d.dd)} · Note {fmt(d.mark)} · {fmt(r.kind === "result" ? awarded(d) : targetPoints(d,r.factor))} pts · {d.focus} {d.achieved != null && verdict(d.achieved)}</p>)}
        </details>)}
      </details>}
    </>}
    {meet.cancelled ? <p>Compétition annulée.</p> : !editor ? <div className="flex flex-wrap gap-2">
      {meet.upcoming && !result ? <Button disabled={pending} onClick={() => edit("goal")}>Définir l’objectif</Button> :
        <Button disabled={pending} onClick={() => edit("result")}>{result ? "Réviser le résultat" : "Importer le résultat"}</Button>}
      {result && <Button disabled={pending} onClick={() => edit("review")}>Bilan technique</Button>}
    </div> : <form key={[entry?.id,stage,editor,history.length].join("-")} onSubmit={save} className="space-y-4">
      <h3 className="font-black">{kinds[editor]} · {stage}</h3>
      {!entry && <div className={styles.fields}>
        <label>Épreuve<input name="discipline" required maxLength={100} /></label>
        <label>Agrès<select name="apparatus"><option>Tremplin</option><option>Plateforme</option></select></label>
        <Amount label="Hauteur (m)" name="height" required />
      </div>}
      {editor === "review" ? <>
        {result!.dives.map((d,i) => {
          const past = review?.dives.find(p => p.position === d.position);
          const aim = goal && sameList(goal.dives,result!.dives) ? goal.dives[i]?.focus : "";
          return <div className={styles.fields} key={d.position}>
            <label>{d.position}. {d.code} · Focus technique<input name={"focus"+d.position} defaultValue={past?.focus || aim} /></label>
            <label>Atteinte technique<select name={"ok"+d.position} defaultValue={past?.achieved == null ? "" : past.achieved ? "yes" : "no"}>
              <option value="">À évaluer</option><option value="yes">Oui</option><option value="no">Non</option>
            </select></label>
          </div>;
        })}
        <label>Notes mentales<textarea name="mental" defaultValue={review?.mental ?? ""} /></label>
        <label>Notes tactiques<textarea name="tactics" defaultValue={review?.tactics ?? ""} /></label>
      </> : <SheetEditor data={data} entry={entry} detail={detail} current={editor === "goal" ? goal : result} planning={editor === "goal"} />}
      <label className="flex items-center gap-2"><input type="checkbox" name="confirmed" required />
        Je confirme l’épreuve, la ronde et les données de cette version.</label>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={pending}>Valider et historiser</Button>
        <Button type="button" disabled={pending} onClick={close}>Annuler</Button></div>
    </form>}
    <p role="status">{message}</p>
  </div>;
}

function Amount({ label,name,value,required }: { label: string; name: string; value?: number | null; required?: boolean }) {
  return <label>{label}<input type="number" min={0} step="any" name={name} required={required} defaultValue={value ?? ""} /></label>;
}

function SheetEditor({ data, detail, current, planning, entry }: {
  data:Props["data"]; detail: Detail; current?: Round; planning: boolean; entry?: Entry;
}) {
  const [text, setText] = useState(sheet(current?.dives ?? []));
  const [replay, setReplay] = useState("");
  const scores = detail.scores.filter(s => !entry || s.height === entry.height);
  let rows;
  try { rows = parseSheet(text); } catch { rows = null; }
  return <>
    {!planning && !!scores.length && <label>Rapprocher un total Replay par date et hauteur
      <select name="replay" value={replay} onChange={e => setReplay(e.target.value)}>
        <option value="">Feuille de résultats</option>
        {scores.map(s => <option key={s.key} value={s.key}>{s.reference} · {s.height} m · {s.points} pts</option>)}
      </select>
    </label>}
    {replay ? <p>Confirmez l’épreuve et la ronde. Replay fournit le total seul.</p> : <>
      <label>{planning ? "Référence du barème ou de l’objectif" : "Source · feuille, date et version"}
        <input name="reference" required maxLength={100} defaultValue={current?.source === "Replay" ? "" : current?.reference} /></label>
      <div className={styles.fields}>
        {planning ? <>
          <Amount label="Potentiel" name="potential" value={current?.potential} />
          <Amount label="Facteur du barème" name="factor" value={current?.factor} />
        </> : <label>Statut<select name="status" defaultValue={current?.status ?? "OK"}>
          {Object.entries(states).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
        </select></label>}
        <Amount label={planning ? "Cible totale" : "Total de la feuille"} name="total" value={current?.total} />
      </div>
      {planning && <p>Points cibles = DD × note moyenne cible × facteur documenté. Sans facteur, saisir les points cibles ou laisser vide.</p>}
      {planning && !!data.targets?.length && <details open>
        <summary>Plongeons du plan et remplaçants possibles</summary>
        {data.targets.map(({ dive, planned, stage, gap }) => <p key={dive.code+dive.height+dive.platform}>
          {dive.code} · {dive.platform ?? (dive.height === "ONE_METER" ? 1 : 3)} m · {planned ? "Ciblé" : "Remplaçant"}
          {" · "}{stage === 4 ? "Prêt" : "Validation requise"} · {gap}</p>)}
      </details>}
      {planning && !!detail.lists.length && <label>Reprendre une liste de l’athlète
        <select value="" onChange={e => {
          const list = detail.lists[Number(e.target.value)];
          if (list && (!text || window.confirm("Remplacer les lignes du brouillon par cette liste ?"))) setText(sheet(list.dives));
        }}>
          <option value="" disabled>Choisir une liste</option>
          {detail.lists.map((l,i) => <option key={i} value={i}>{l.name} · {l.height} · {l.dives.length} passages</option>)}
        </select>
      </label>}
      <label>Ordre ; code ; DD ; note brute ; points{!planning && " ; somme retenue (facultative)"}
        <textarea name="sheet" rows={5} className="font-mono" maxLength={16000} value={text} onChange={e => setText(e.target.value)} />
      </label>
      <p>Une ligne par plongeon. Séparer les colonnes par des points-virgules. Garder les séparateurs pour les valeurs inconnues. Le total fourni prime sur la somme des points. Pour une ronde sans départ, vider le total et les lignes.</p>
      {!planning && <p>Les points fournis priment. À défaut, DD × somme pondérée retenue par les juges, si elle figure sur la feuille. La note brute seule ne suffit pas.</p>}
      {rows === null && <p role="alert">Vérifiez les colonnes, les valeurs et les numéros de passage uniques.</p>}
      {planning && rows?.map(d => <label key={d.position + d.code}>{d.position}. {d.code} · Objectif technique
        <input name={"focus"+d.position} defaultValue={current?.dives.find(p => p.position === d.position && p.code === d.code)?.focus} /></label>)}
    </>}
  </>;
}

function Passages({ goal,result,review }: { goal?: Round; result?: Round; review?: Round }) {
  const planned = goal?.dives ?? [];
  const actual = result?.dives ?? [];
  const matches = sameList(planned,actual);
  const comparable = result?.status === "OK";
  const target = (i: number) => targetPoints(planned[i],goal?.factor ?? null);
  const passageSum = sumPoints(actual.map(awarded));
  return <>
    {!matches && planned.length > 0 && <details open><summary>Liste cible · passages distincts</summary>
      {planned.map((d,i) => <p key={d.position}>{d.position}. {d.code} · DD {fmt(d.dd)} · Note {fmt(d.mark)} · {fmt(target(i))} pts · {d.focus}</p>)}
    </details>}
    {result?.total != null && passageSum != null && result.total !== passageSum &&
      <p role="status">Le total de la feuille diffère de la somme des passages. Vérifier les pénalités et les arrondis à la source.</p>}
    {!!actual.length && <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left">
        <caption className="text-left font-bold">Ordre de passage · {result!.stage}</caption>
        <thead><tr>{["N°","Code","DD","Note cible","Note","Pts cible","Points","Atteint","Technique","Validé"].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{actual.map((d,i) => {
          const aim = matches ? planned[i] : undefined;
          const assessment = review?.dives.find(p => p.position === d.position);
          return <tr key={d.position}><td>{d.position}</td><td>{d.code}</td><td>{fmt(d.dd)}</td>
            <td>{fmt(aim?.mark)}</td><td>{fmt(d.mark)}{d.retained != null && <small className="block">Σ {fmt(d.retained)}</small>}</td><td>{fmt(aim && target(i))}</td><td>{fmt(awarded(d))}</td>
            <td>{aim && comparable ? verdict(reached(awarded(d),target(i))) : "—"}</td>
            <td className="max-w-52 whitespace-normal">{assessment?.focus || aim?.focus || "—"}</td><td>{verdict(assessment?.achieved)}</td></tr>;
        })}</tbody>
        <tfoot><tr><th colSpan={5}>Somme des passages</th><td>{fmt(matches ? sumPoints(planned.map((_,i) => target(i))) : null)}</td>
          <td>{fmt(passageSum)}</td><td colSpan={3} /></tr></tfoot>
      </table>
    </div>}
    <p className="text-xs">— Donnée absente ou non applicable. Les listes différentes sont affichées séparément. Les points de la feuille font foi.</p>
  </>;
}
