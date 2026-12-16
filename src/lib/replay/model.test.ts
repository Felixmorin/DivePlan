import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStories, regenerate, storiesSchema } from "./model";
test('Replay: une donnée manquante reste null, un zéro connu reste zéro', () => { const s = makeStories('A', '2026', { golden: '0' }); assert.equal(s.find(s => s.type === 'time')?.value, null); assert.equal(s.find(s => s.type === 'time')?.visible, false); assert.equal(s.find(s => s.type === 'golden')?.value, '0'); });
test('Replay: indépendance des brouillons et stabilité du snapshot', () => { const a = makeStories('A', '2026', { dives: '12' }); const b = makeStories('B', '2026', { dives: '12' }); const snapshot = structuredClone(a); a[0].title = 'Changement'; assert.notEqual(a[0].title, b[0].title); assert.notEqual(snapshot[0].title, a[0].title); });
test('Replay: régénération préserve les personnalisations', () => { const s = makeStories('A', '2026', { dives: '12' }); const d = s.find(s => s.type === 'dives')!; d.value = '15'; d.source = 'manual'; d.justification = 'Validation coach'; const updated = regenerate(s, { dives: '20' }).find(s => s.type === 'dives')!; assert.equal(updated.value, '15'); assert.equal(updated.automatic, '20'); assert.equal(updated.justification, 'Validation coach'); });
test('Replay: validation versionnée et bornée', () => { assert.equal(storiesSchema.safeParse(makeStories('A', '2026', {})).success, true); assert.equal(storiesSchema.safeParse([{ ...makeStories('A', '2026', {})[0], version: 2 }]).success, false); assert.equal(storiesSchema.safeParse([]).success, false); });

test('Direction après le classement, paramètres conservés au recalcul', () => {
    const stories = makeStories('A', '2026', { top:'101A', direction:'21,3,1,2' });
    const direction = stories[stories.findIndex(s => s.type === 'top') + 1];
    assert.equal(direction.type, 'direction');
    assert.equal(direction.config.directionFamily, 'auto');
    direction.config.directionFamily = '3';
    direction.config.directionJoke = '{nombre} essais';
    const [updated] = regenerate(storiesSchema.parse([direction]), { direction:'4,5,12,1' });
    assert.equal(updated.automatic,'4,5,12,1');
    assert.equal(updated.config.directionFamily,'3');
    assert.equal(updated.config.directionJoke,'{nombre} essais');
});
