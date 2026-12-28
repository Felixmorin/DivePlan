import assert from "node:assert/strict";
import test from "node:test";
import { seasonWeeks, type Sections } from "./contracts";
import { checkStructure, shift, split } from "./structure";
import type { Season } from "./season";

const structure: Sections["structure"] = {
  name:"Saison", start:"2026-12-30", end:"2027-02-02", weekStartsOn:1,
  blocks:[
    { id:"a", name:"A", start:"2026-12-30", end:"2027-01-10", phases:[] },
    { id:"b", name:"B", start:"2027-01-11", end:"2027-01-24", phases:[] },
    { id:"c", name:"C", start:"2027-01-25", end:"2027-02-02", phases:[] }
  ]
};
const weeks = seasonWeeks(structure);
const [a,b,c] = structure.blocks;
const season = { structure, planned:structure, goals:[], plannedWeeks:["2027-01-11"] } as unknown as Season;

test("frise · limites partielles et frontière commune dans les deux sens", () => {
  assert.throws(() => shift(structure,a,"start",-1,weeks));
  assert.throws(() => shift(structure,c,"end",1,weeks));
  const early = shift(structure,a,"start",1,weeks);
  assert.equal(early.blocks[0].start,"2027-01-04");
  const late = shift(structure,c,"end",-1,weeks);
  assert.equal(late.blocks[2].end,"2027-01-31");
  const next = shift(structure,b,"start",1,weeks);
  assert.equal(next.blocks[0].end,"2027-01-17");
  assert.equal(next.blocks[1].start,"2027-01-18");
  assert.deepEqual(checkStructure(season,next,weeks),[3]);
  const back = shift(structure,b,"end",-1,weeks);
  assert.equal(back.blocks[2].start,"2027-01-18");
  assert.equal(back.blocks[1].end,"2027-01-17");
  assert.throws(() => checkStructure(season,shift(structure,b,"end",-2,weeks),weeks));
  assert.equal(b.start,"2027-01-11");
});

test("frise · déplacement, chevauchement et sous-phases", () => {
  const phase = { id:"p", name:"Essai", start:b.start, end:"2027-01-14" };
  const item = { ...b, phases:[phase] };
  const model = { ...structure, blocks:[item] };
  const shifted = shift(model,item,"move",1,weeks);
  assert.equal(shifted.blocks[0].phases[0].end,"2027-01-21");
  assert.throws(() => checkStructure(season,shift(structure,b,"move",1,weeks),weeks));
  assert.throws(() => checkStructure({ ...season,structure:model },shift(model,item,"start",1,weeks),weeks),/phase/);
  assert.throws(() => split(model,item,"2027-01-12","second"),/phase/);
  const next = split(model,item,"2027-01-18","second");
  assert.deepEqual(next.blocks.map(row => row.phases.length),[1,0]);
  assert.equal(next.blocks[0].end,"2027-01-17");
  assert.throws(() => checkStructure({ ...season,goals:[{ blockId:b.id,week:"2027-01-18",title:"Cible" } as Season["goals"][number]] },
    next,weeks),/objectif/);
});
