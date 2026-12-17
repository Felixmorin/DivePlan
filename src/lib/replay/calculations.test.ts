import {test} from 'node:test';
import assert from 'node:assert/strict';
import {progression} from './calculations';
test('progression : six observations comparables, sources et hauteurs isolées',()=>{const rows=Array.from({length:6},(_,i)=>({code:'405C',height:'THREE_METER',date:`2026-01-0${i+1}`,rating:i<3?4.5:6.5}));assert.equal(progression(rows.slice(0,5),'halves'),null);assert.equal(progression(rows,'halves')?.delta,2);assert.equal(progression(rows,'first-last','405C','ONE_METER'),null);assert.equal(progression(rows.map(r=>({...r,date:'2026-01-01'})),'halves'),null);});
