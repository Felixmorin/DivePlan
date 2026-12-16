import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directionTotals, getDirection } from './direction';

test('Toutes les hauteurs et tous les codes admissibles, sans limite de classement', () => {
    const snapshot = directionTotals([
        {code:'105B',total:'5'}, {code:'203C',total:10}, {code:'301C',total:6},
        {code:'405C',total:4}, {code:'5331D',total:999}, {code:'612B',total:99},
        {code:' 105b ',total:4}, {code:'103B',total:3}, {code:'invalid',total:90}
    ]);
    const d = getDirection(snapshot);
    assert.equal(d?.family,'Avant');
    assert.equal(d?.total,32);
    assert.equal(d?.share,12/32);
    assert.equal(getDirection(snapshot,'2')?.joke,'Tu as tourné le dos à tes problèmes 10 fois.');
    assert.equal(getDirection(snapshot,'3','{nombre} essais')?.joke,'6 essais');
    assert.equal(getDirection(snapshot,'4')?.share,4/32);
});
test('Absence de données, égalité et choix manuel à zéro', () => {
    assert.equal(directionTotals([{code:'5011A',total:16},{code:'101A',total:0}]),null);
    assert.equal(getDirection(null),null);
    assert.equal(getDirection('0,4,4,0')?.family,'Arrière');
    assert.equal(getDirection('0,4,4,0','4')?.share,0);
    for (let i=0;i<4;i++) assert.equal(getDirection([1,2,3,4].map(n=>n===i+1?10:0).join(','))?.index,i);
});
