import assert from "node:assert/strict";
import test from "node:test";
import { rebase } from "./publication-merge";
import { type Sections, validate } from "./contracts";

const block = { id:"b",name:"Force",start:"2027-02-01",end:"2027-02-07",phases:[] };
const structure:Sections["structure"] = { name:"Saison", start:block.start, end:block.end, weekStartsOn:1, blocks:[block] };
const base:Sections = { structure, slots:[], volumes:[], strength:[], competitions:[], commonGoals:[] };

test("personal overrides, identical edits and independent phase changes are compatible", () => {
  const local = { ...structure,blocks:[{ ...block,name:"Personnel",objective:"Technique" }] };
  const phases = [{ id:"pre",name:"Préparation",start:block.start,end:block.end }];
  const incoming = { ...base,structure:{ ...structure,blocks:[{ ...block,name:"Groupe",objective:"Technique",phases }] } };
  const result = rebase(base,{ structure:local },incoming,[],[],"draft",{ ...base,structure:local });
  assert.equal(result.issues.length,0);
  assert.deepEqual(result.data.structure.blocks,[{ ...local.blocks[0],phases }]);
});

test("a removed block requires a decision for each dependent personal goal", () => {
  const goals = [{ id:"g",title:"Rotation",category:"TECHNICAL" as const, baseline:null,target:1,unit:"point",
    status:"PLANNED" as const, due:block.end,blockId:"b" }];
  const next = { ...base,structure:{ ...structure,blocks:[] } };
  const preview = rebase(base,{},next,goals,[],"draft");
  assert.equal(preview.issues.length,1);
  assert.deepEqual(preview.data.structure.blocks,[block]);
  const choice = [preview.issues[0].id+":group"];
  const resolved = rebase(base,{},next,goals,choice,"draft");
  assert.equal(resolved.goals[0].blockId,undefined);
  assert.equal(resolved.goals[0].title,"Rotation");
  assert.equal(goals[0].blockId,"b");
  validate(resolved.data,resolved.goals,block.start);
});

test("a linked training session cannot be silently dropped", () => {
  const slot:Sections["slots"][number] = { id:"p",date:block.start,position:"P1",time:"09:00",duration:60,
    content:"Eau",volume:10,sessionId:"s" };
  const before = { ...base,slots:[slot] };
  const preview = rebase(before,{},base,[],[],"official");
  assert.equal(preview.issues.length,1);
  assert.equal(preview.issues[0].group,null);
  const kept = rebase(before,{},base,[],[preview.issues[0].id+":local"],"official");
  assert.equal(kept.issues[0].decision,"local");
  assert.equal(kept.data.slots[0].sessionId,"s");
});

test("different fields on a slot merge, an incompatible date needs a calendar decision", () => {
  const own:Sections["slots"][number] = { id:"training",date:block.end,position:"P2",time:"09:00",duration:60,
    content:"Eau",volume:12 };
  const incoming = { ...base,structure:{ ...structure,end:"2027-02-06",blocks:[{ ...block,end:"2027-02-06" }] } };
  const preview = rebase(base,{ slots:[own] },incoming,[],[],"draft");
  assert.equal(preview.issues.length,1);
  const resolved = rebase(base,{ slots:[own] },incoming,[],[preview.issues[0].id+":local"],"draft");
  assert.equal(resolved.issues[0].decision,"local");
  assert.equal(resolved.data.structure.end,block.end);
  assert.equal(resolved.data.slots[0].id,own.id);
  validate(resolved.data,[],block.start);
});

test("zero, personal additions, and an explicitly empty section survive concurrent group edits", () => {
  const previous = { ...base,volumes:[{ week:block.start,volume:20 }] };
  const next = { ...base,volumes:[{ week:block.start,volume:30 }] };
  const empty = rebase(previous,{ volumes:[] },next,[],[],"draft");
  assert.deepEqual(empty.data.volumes,[]);
  const zero = { ...base,volumes:[{ week:block.start,volume:0 }] };
  const saved = rebase(previous,{ volumes:zero.volumes },next,[],[],"official",zero);
  assert.equal(saved.issues.length,0);
  assert.equal(saved.data.volumes[0].volume,0);
  const draft = rebase(previous,{ volumes:zero.volumes },next,[],[],"draft",previous);
  assert.equal(draft.issues[0].current,"0");
  assert.equal(draft.issues[0].incoming,"30");
});
