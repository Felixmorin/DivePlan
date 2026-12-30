import assert from "node:assert/strict";
import test from "node:test";
import { structureError, type Structure } from "@/app/coach/planification/configuration/periods";
import { sections, validate, type Sections } from "./contracts";
import { adjust, copy, distribute, divide, freeRanges, merge, move, periodsOf, relocate, replace } from "./timeline";

const season:Structure = {name:"Saison",start:"2026-12-28",end:"2027-03-28",weekStartsOn:1,blocks:[]};
const [left,right,free] = distribute(season.start,42,3);
const a = {id:"a",name:"A",...left,type:"Préparation",phases:[{id:"phase",name:"Départ",...left}]};
const b = {id:"b",name:"B",...right,type:"Préparation",phases:[]};
const model = {...season,blocks:[a,b]};
const blocks = {level:"block"} as const;
const phases = {level:"phase",parent:a.id} as const;

test("frise · création par plage et lot, parents et semaines partielles",()=>{
  const period = {id:"p",name:"Préparation",...left,end:right.end};
  const first = replace(season,{level:"period"},[period]);
  const batch = replace(first,blocks,[b,{...a,phases:[]}]);
  const result = replace(batch,phases,a.phases);
  assert.equal(structureError(result),undefined);
  assert.deepEqual(result.blocks,model.blocks);
  assert.deepEqual(freeRanges(first,blocks,first),[{start:season.start,end:right.end},{start:free.start,end:season.end}]);
  assert.throws(()=>distribute(season.start,1,2));
  assert.deepEqual(distribute(season.start,15,2).map(p=>p.end),["2027-01-04","2027-01-11"]);
  assert.match(structureError(replace(result,blocks,[...result.blocks,{...b,id:"c"}]))!,/chevauchement/);
  assert.match(structureError(replace(result,phases,[{...a.phases[0],end:right.start}]))!,/limites/);
  assert.equal(season.blocks.length,0);
});

test("frise · division explicite, fusion et copie limitée à la configuration",()=>{
  const cut = "2027-01-04";
  assert.throws(()=>divide(a,cut,"G","D"),/traverse/);
  const [first,second] = divide(a,cut,"G","D",true);
  assert.equal(first.phases![0].end,"2027-01-03");
  assert.equal(second.phases![0].start,cut);
  assert.notEqual(first.phases![0].id,second.phases![0].id);
  assert.deepEqual(merge(first,second,"Réuni").phases?.map(p=>p.start),[left.start,cut]);
  assert.throws(()=>merge(second,first,"Inverse"));
  assert.throws(()=>merge(a,{...b,type:"Autre"},"Conflit"));
  assert.equal(merge(a,{...b,type:"Autre"},"Résolu","Mixte").type,"Mixte");
  const halves = divide(b,"2027-01-18","G","D");
  assert.equal(halves[0].end,"2027-01-17");
  const {duplicate} = copy(model,"block",a,free.start,true);
  assert.notEqual(duplicate.id,a.id);
  assert.notEqual(duplicate.phases![0].id,a.phases[0].id);
  assert.equal(duplicate.phases![0].start,free.start);
  assert.deepEqual(copy(model,"block",a,free.start,false).duplicate.phases,[]);
  assert.equal(periodsOf(model).length,1);
  assert.equal(copy(model,"period",periodsOf(model)[0],free.start,true).structure.blocks.length,4);
});

test("frise · poignée partagée, bord libre et redistribution sans dérive",()=>{
  const rows = [a,b,{...b,...free,id:"c"}];
  const target = {...a,end:"2027-01-16"};
  assert.deepEqual(adjust(rows,a,target,"neighbor").map(p=>p.start),[a.start,"2027-01-17",free.start]);
  assert.deepEqual(adjust(rows,a,target,"shift").map(p=>p.end),[target.end,"2027-01-30","2027-02-13"]);
  assert.deepEqual(adjust(rows,a,target,"spread").map(p=>p.end),[target.end,"2027-01-27",free.end]);
  assert.equal(adjust([b],b,{...b,end:free.end},"neighbor")[0].end,free.end);
  assert.equal(move(a,7).phases[0].start,"2027-01-04");
  assert.equal(b.start,right.start);
});

test("frise · validation serveur des limites et des identifiants",()=>{
  const data:Sections = {structure:model,slots:[],commonGoals:[],competitions:[],volumes:[],strength:[]};
  const period = periodsOf(model)[0];
  const check = (structure:Structure) => validate(sections.parse({...data,structure}),[],season.start);
  check({...model,periods:[period]});
  assert.throws(()=>check({...model,periods:[{...period,end:"2027-01-12"}]}),/traverse/);
  assert.throws(()=>check({...model,periods:[{...period,id:a.id}]}),/Doublon/);
  assert.throws(()=>check({...model,periods:[{...period,start:season.end}]}),/limites/);
});

test("frise · bornes des suggestions et déplacement de toute la structure",()=>{
  const period = {...left,id:"p",name:"Préparation"};
  const explicit = {...season,periods:[period]};
  assert.deepEqual(freeRanges(explicit,blocks,season),[left,{start:right.start,end:season.end}]);
  const plan = {...explicit,blocks:[a]};
  const changed = relocate(plan,{level:"period"},period,14);
  assert.equal(changed.periods?.[0].start,right.start);
  assert.equal(changed.blocks[0].start,right.start);
  assert.equal(changed.blocks[0].phases[0].start,right.start);
  assert.equal(changed.blocks[0].phases[0].id,a.phases[0].id);
  assert.equal(plan.blocks[0].start,left.start);
  assert.equal(structureError(changed),undefined);
  const withPhase = replace(plan,phases,[...a.phases,{id:"bad",name:"Non valide",...left}]);
  assert.ok(structureError(withPhase));
  assert.equal(plan.blocks[0].phases.length,1);
});
