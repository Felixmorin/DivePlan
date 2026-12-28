import assert from "node:assert/strict";
import test from "node:test";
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
