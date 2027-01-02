// The comparison of the lists of Base with other nodes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, firstAnswer, firstsIn, inTurn } from '../../engine/newpools/check-lists.js';

test('a node that refuses is passed over, and the name of the one that answers is kept', async () => {
  const asked = [], ask = async (n) => { asked.push(n); if (n !== 'c') throw new Error('pruned history unavailable'); return [1]; };
  assert.deepEqual(await firstAnswer('a,c,d', ask), { node: 'c', got: [1] });
  assert.deepEqual(asked, ['a', 'c']);
});
test('when all nodes refuse there is no answer, and the limit of the meter stops at once', async () => {
  await assert.rejects(firstAnswer('a,b', async (n) => { throw new Error(`refused by ${n}`); }), /refused by b/);
  let n = 0;
  await assert.rejects(firstAnswer('a,b', async () => { n++; throw new Error('limit of 7800000 CU reached'); }));
  assert.equal(n, 1);
});
test('an empty answer is a difference when the list has events', () => {
  assert.deepEqual(compare(['x', 'y'], []), { first: 2, second: 0, onlyFirst: 2, onlySecond: 0 });
});
test('the newest parts come first, and parts without an answer are named', async () => {
  const t = (n, ok) => ({ part: [n, n + 9], run: async () => { if (!ok) throw new Error('refused'); return n; } });
  const r = await inTurn([t(10, true), t(30, true), t(20, false)]);
  assert.deepEqual([r.out, r.left, r.error.message], [[30], [[20, 29], [10, 19]], 'refused']);
  assert.deepEqual(await inTurn([t(10, true), t(20, true)]), { out: [20, 10], left: [] });
});
test('a piece finds a first swap that is not saved, and does not count a later swap', () => {
  const e = (p, b, l = 0) => ({ p, b, l }), kept = [e('a', 105), e('b', 112), e('c', 118)];
  assert.deepEqual(firstsIn(kept, [e('b', 112), e('a', 113), e('c', 118)], [110, 119]), { first: 2, lost: 0, missing: 0 });
  assert.deepEqual(firstsIn(kept, [e('b', 111), e('d', 115)], [110, 119]), { first: 2, lost: 2, missing: 2 });
});
