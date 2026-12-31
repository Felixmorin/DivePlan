import assert from "node:assert/strict";
import test from "node:test";
import { preparation, typicalWeek, emptyPreparation, trainingRows, trainingSlots, schedulePreview, totals, checkSelection } from "./preparation";
import { configuration } from "./contracts";
import { initial, newSession, participant, restore, conflict, type Props } from "../../app/coach/planification/configuration/draft";
import { copyBlocks, days, gaps, months, structureError } from "../../app/coach/planification/configuration/periods";

const props: Props = { coachId: "coach", options: [], today: "2024-02-29",
  roster: [{ groupId: "team", name: "Groupe", athleteId: "a", label: "Élodie Roy", level: "A" }] };
const start = "2023-12-30";
const end = "2024-03-01";
const phase = { id: "p", name: "Phase", start, end: "2024-01-04" };
const block = { id: "b", name: "Bloc", start, end: "2024-01-06", phases: [phase] };
const structure = { ...initial("team").draft.structure, name: "Saison", start, end, blocks: [block] };

test("civil months and uncovered days include leap day and partial years", () => {
  assert.deepEqual(months(start, end), ["2023-12-01", "2024-01-01", "2024-02-01", "2024-03-01"]);
  assert.equal(days("2024-02-29", "2024-02-29"), 1);
  assert.equal(days("2024-03-09", "2024-03-11"), 3);
  assert.deepEqual(gaps(structure, [block, { start: end, end }]), [{ start: "2024-01-07", end: "2024-02-29" }]);
});

test("copies shift the entire hierarchy with independent identifiers", () => {
  const [next] = copyBlocks(structure, "2024-02-28");
  assert.equal(next.end, "2024-03-06");
  assert.equal(next.phases[0].end, "2024-03-04");
  assert.notEqual(next.id, block.id);
  assert.notEqual(next.phases[0].id, phase.id);
  assert.equal(block.start, start);
});

test("one-day seasons, overlaps and phase containment follow the service contract", () => {
  assert.equal(structureError({ ...structure, end: start, blocks: [] }), undefined);
  assert.equal(structureError(structure), undefined);
  assert.ok(structureError({ ...structure, blocks: [block, { ...block, id: "b2", start: block.end, phases: [] }] }));
  assert.ok(structureError({ ...structure, blocks: [{ ...block, phases: [{ ...phase, end }] }] }));
  assert.ok(structureError({ ...structure, blocks: [{ ...block, phases: [phase, { ...phase, id: "p2" }] }] }));
});

test("session validation preserves unfinished work and checks context, participants and version", () => {
  const entry = initial("team");
  entry.step = 1;
  entry.draft.structure = { ...structure, blocks: [{ ...block, name: "" }] };
  entry.draft.participants = [participant("a", start)];
  entry.edit = { blockId: block.id, phase };
  const data = JSON.stringify(entry);
  assert.deepEqual(restore(data, props), entry);
  assert.equal(restore(data, { ...props, roster: [] }), undefined);
  assert.equal(restore(JSON.stringify({ ...entry, version: 99 }), props), undefined);
  assert.equal(restore("{", props), undefined);
  entry.draft.participants.push(participant("a", start));
  assert.equal(restore(JSON.stringify(entry), props), undefined);
});

test("standalone overlaps require explicit linkage and a linked plan cannot be replaced", () => {
  const { draft } = initial("team");
  draft.structure = structure;
  const plan = { ...structure, planId: crypto.randomUUID(), groupId: "team", athleteId: "a", label: "Athlète" };
  assert.ok(conflict([plan], draft, "a"));
  assert.equal(conflict([plan], draft, "b"), "");
  draft.source = "link";
  draft.origin = { planId: crypto.randomUUID(), revision: 1 };
  assert.equal(conflict([plan], draft, "a"), "");
  assert.ok(conflict([{ ...plan, templateId: draft.origin.planId }], draft, "a"));
})

test("recreation seeds only the owner and civil dates, with new IDs and a fresh schedule", () => {
  const replacement = { id: crypto.randomUUID(), start, end, groupId: "team", weekStartsOn: 0 as const };
  const group = newSession({ ...props, replacement });
  assert.equal(group.step, 0);
  assert.equal(group.draft.group, true);
  assert.equal(group.draft.groupId, "team");
  assert.notEqual(group.draft.planId, replacement.id);
  assert.deepEqual(group.draft.structure, { start, end, name: "", blocks: [], weekStartsOn: 0 });
  assert.equal(group.draft.origin, null);
  const individual = newSession({ ...props, replacement: { ...replacement, athleteId: "a" } });
  assert.equal(individual.draft.group, false);
  assert.equal(individual.draft.participants[0].athleteId, "a");
  assert.equal(individual.draft.participants[0].effectiveFrom, start);
  assert.notEqual(individual.draft.requestId, group.draft.requestId);
});


test("six steps keep partial portraits, calendar and weekly time across reload", () => {

  const current = initial("team", "a");
  const prep = emptyPreparation();
  prep.week[0] = { dry: 45, water: 90 };
  prep.week[1] = { dry: 30, water: 0 };
  assert.deepEqual(totals(prep.week), { days: 2, minutes: 165, water: 90, dry: 75 });
  prep.breaks.push({ name:"Piscine fermée", start:"2024-01-01", end:"2024-01-01", reduced:{ dry: 30, water: 0 } });
  const schedule = trainingSlots(prep, structure);
  assert.deepEqual(schedule.filter(s => s.date === "2024-01-01").map(s => s.duration), [30]);
  assert.equal(schedule.find(s => s.content && s.date === "2024-01-08")?.volume, null);
  prep.meets.push({ name:"Coupe", start:end, end, priority:"A", entries:[{ athleteId:"a",priority:"B" }] });
  current.draft.structure = { ...structure, preparation: prep, blocks: [{ ...block, objective:"Précision" }] };
  current.draft.participants[0].effectiveFrom = start;
  current.draft.participants[0].portrait = {
    category: "A", technical:"Rotation", physical:"", dives:"", strengths:"", needs:"", limits:"", objectives:""
  };
  const data = configuration.parse(current.draft);
  checkSelection(data);
  for (let step = 0; step < 6; step++) {
    current.step = step;
    const saved = restore(JSON.stringify(current), { coachId:"coach", today:start, options:[], roster:[
      { groupId:"team", name:"Groupe", athleteId:"a", label:"Test", level:null }
    ] });
    assert.equal(saved?.step, step);
    assert.deepEqual(saved?.draft, current.draft);
  }
  assert.throws(() => checkSelection({ ...data, participants: [] }));
});

test("proposed blocks use available days and competition dates, tolerate unfinished structure and are reproducible", async () => {
  const { propose, warnings } = await import("../../app/coach/planification/configuration/planning");
  const draft = initial("team").draft;
  draft.structure = { ...structure, blocks: [] };
  const prep = emptyPreparation();
  prep.week[1].water = 120;
  prep.meets.push({ name: "Finale", priority:"A", entries:[], start:"2024-02-01", end:"2024-02-02" });
  assert.equal(warnings(draft,prep).some(t => t.includes(start)),true);
  const blocks = propose(draft,prep);
  const next = propose(draft,prep);
  assert.deepEqual(blocks.map(b => [b.start,b.end,b.name]), next.map(b => [b.start,b.end,b.name]));
  assert.equal(structureError({ ...structure, blocks }), undefined);
  assert.ok(blocks.some(b => b.start === "2024-02-01" && b.end === "2024-02-02"));
  assert.equal(days(start,"2024-02-01")-1,33);
  assert.equal(days(start,end),63);
  assert.deepEqual(gaps(structure, blocks), []);
  prep.breaks.push({ name:"Fermeture", start, end });
  assert.equal(trainingSlots(prep,structure).length,0);
  assert.ok(warnings({ ...draft, structure:{ ...structure,blocks } }, prep).some(m => m.includes("Fermeture")));
});

test("a B meet structures the season only when no meet or entry has priority A", async () => {
  const { propose } = await import("../../app/coach/planification/configuration/planning");
  const draft = initial("team").draft;
  draft.structure = { ...structure, start: "2026-09-01", end: "2027-08-31", blocks: [] };
  const prep = emptyPreparation();
  prep.meets.push({ name: "Invitation", priority: "B", entries: [], start: "2026-12-04", end: "2026-12-06" });
  const blocks = propose(draft, prep);
  assert.deepEqual(blocks.map(b => b.name), [
    "Préparation générale", "Préparation spécifique", "Précompétition", "Compétition", "Transition"
  ]);
  assert.equal(blocks[3].start, "2026-12-04");
  assert.equal(blocks[3].end, "2026-12-06");
  assert.deepEqual(gaps(draft.structure, blocks), []);
  assert.equal(structureError({ ...draft.structure, blocks }), undefined);

  prep.meets.push({ name: "Finale", priority: "B", entries: [{ athleteId: "a", priority: "A" }],
    start: "2027-06-01", end: "2027-06-02" });
  const competitions = propose(draft, prep).filter(b => b.name === "Compétition");
  assert.deepEqual(competitions.map(b => b.start), ["2027-06-01"]);
});

test("invalid times and double entries are rejected", () => {
  const p = emptyPreparation();
  p.week[0] = { dry: 90, water: 60 };
  p.waterStart = "06:45";
  assert.throws(() => trainingSlots(p,structure), /conflit/);
  const entry = { athleteId:"a", priority:"C" as const };
  p.meets.push({ name:"Finale", start, end, priority:"A", entries:[entry,entry] });
  const draft = initial("team","a").draft;
  assert.throws(() => checkSelection({ ...draft, structure:{ ...structure, preparation:p } }));
});

test("horaires et matériel par séance, jours réduits et anciens réglages", () => {
  const p = emptyPreparation();
  p.waterStart = "07:30";
  p.week[0] = { dry: 40, water: 60, dryStart: "17:00", waterStart: "15:30",
    dryEquipment: "Un trampoline", waterEquipment: "1 m, 3 m fermé" };
  p.week[1] = { dry: 0, water: 90, waterStart: "18:15", waterEquipment: "Plateforme" };
  p.week[2].water = 45;
  p.breaks.push({ name: "Camp", start: "2024-01-01", end: "2024-01-01", reduced: { dry: 0, water: 30 } });
  const slots = trainingSlots(preparation.parse(JSON.parse(JSON.stringify(p))), structure);
  assert.deepEqual(slots.slice(0,5).map(s => [s.date,s.position,s.time,s.duration,s.equipment]), [
    ["2024-01-01","P1","15:30",30,["1 m","3 m fermé"]],
    ["2024-01-02","P1","18:15",90,["Plateforme"]],
    ["2024-01-03","P1","07:30",45,undefined],
    ["2024-01-08","P1","15:30",60,["1 m","3 m fermé"]],
    ["2024-01-08","P2","17:00",40,["Un trampoline"]]
  ]);
  p.week[0].dryStart = "16:00";
  assert.throws(() => trainingSlots(p, structure), /conflit le 2024-01-08/);
  p.week[0].dryStart = "23:45";
  assert.throws(() => trainingSlots(p, structure), /conflit/);
  p.week[0].dryStart = "25:00";
  assert.equal(preparation.safeParse(p).success, false);
});

test("l’import distingue les heures de début et privilégie le motif récurrent", () => {
  const session = { title: "Piscine", duration: 60, time: "17:30" };
  const best = typicalWeek([
    { ...session, date: "2024-01-01" }, { ...session, date: "2024-01-08" },
    { ...session, date: "2024-01-15", time: "08:30" }
  ])!;
  assert.equal(best.monday, "2024-01-08");
  assert.equal(best.week[0].start, "17:30");
});

test("deux séances mixtes par jour, matériel individuel, totaux et plafonds quotidiens", () => {
  const p = emptyPreparation();
  p.week[0] = { dry: 30, water: 60, start: "06:30", equipment: "1 m, Fosse partagée", custom: ["Fosse partagée"],
    second: { dry: 20, water: 75, start: "16:15", equipment: "3 m" } };
  p.week[1] = { dry: 0, water: 0, start: "07:00", second: { dry: 0, water: 60, start: "18:00" } };
  p.breaks.push({ name: "Camp", start: "2024-01-08", end: "2024-01-08", reduced: { dry: 40, water: 80 } });
  const restored = preparation.parse(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(restored.week[0].custom, ["Fosse partagée"]);
  assert.deepEqual(totals(restored.week), { days: 2, dry: 50, water: 195, minutes: 245 });
  const slots = trainingSlots(restored, structure);
  assert.equal(new Set(slots.map(s => s.id)).size, slots.length);
  assert.deepEqual(slots.slice(0,5).map(s => [s.date, s.position, s.time, s.duration, s.equipment]), [
    ["2024-01-01", "P1", "06:30", 90, ["1 m", "Fosse partagée"]],
    ["2024-01-01", "P2", "16:15", 95, ["3 m"]],
    ["2024-01-02", "P1", "18:00", 60, undefined],
    ["2024-01-08", "P1", "06:30", 90, ["1 m", "Fosse partagée"]],
    ["2024-01-08", "P2", "16:15", 30, ["3 m"]]
  ]);
  assert.match(slots[0].content, /30 min.*60 min/);
  restored.week[0].second!.start = "07:59";
  assert.throws(() => trainingSlots(restored, structure), /conflit/);
  restored.week[0].second!.start = "08:00";
  assert.equal(trainingSlots(restored, structure)[1].time, "08:00");
});

test("deux entraînements de piscine importés restent distincts", () => {
  const one = { date: "2024-01-01", title: "Piscine", duration: 60, time: "17:00" };
  const two = { ...one, time: "07:30" };
  const pattern = typicalWeek([one, two])!;
  assert.equal(pattern.week[0].start, "07:30");
  assert.equal(pattern.week[0].second?.start, "17:00");
  assert.equal(totals(pattern.week).minutes, 120);
});

test("un jour de repos reste vide après relecture et seule la séance du lendemain est générée", () => {
  const p = emptyPreparation();
  p.week[0] = { rest: true, dry: 0, water: 0 };
  p.week[1] = { start: "16:00", dry: 30, water: 60 };
  const saved = preparation.parse(JSON.parse(JSON.stringify(p)));
  assert.equal(saved.week[0].rest, true);
  assert.deepEqual(trainingRows(saved, saved.week[0]), []);
  assert.deepEqual(totals(saved.week), { days: 1, dry: 30, water: 60, minutes: 90 });
  const slots = trainingSlots(saved, { ...structure, start: "2024-01-01", end: "2024-01-09" });
  assert.deepEqual(slots.map(s => s.date), ["2024-01-02", "2024-01-09"]);
  saved.week[0].water = 90;
  assert.equal(preparation.safeParse(saved).success, false);
});

test("Logistique · seules les dates futures non personnalisées suivent le nouvel horaire", () => {
  const prep=emptyPreparation();
  prep.week[0]={dry:60,water:0,start:"08:00"};
  const slots=trainingSlots(prep,structure);
  const local=slots.map((s,i)=>i===1 ? {...s,volume:42} : i===2 ? {...s,sessionId:"personal"} : s);
  const next=structuredClone(prep);
  next.week[0].start="09:00";
  const result=schedulePreview({structure:{...structure,preparation:prep},slots:local},next,"2024-01-02");
  assert.ok(result.changed.length>0);
  assert.deepEqual(result.slots.slice(0,3),local.slice(0,3));
  assert.deepEqual(result.preserved,local.slice(1,3).map(s=>s.date));
  assert.equal(result.slots.at(-1)?.time,"09:00");
  assert.equal(local.at(-1)?.time,"08:00");
});
