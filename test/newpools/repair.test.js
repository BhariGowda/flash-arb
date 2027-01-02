import assert from 'node:assert/strict';
import test from 'node:test';
import { asker, merged, proofs, proven, suspicious } from '../../engine/newpools/repair.js';

test('an empty part, an empty half and an empty quarter of a full part are read again', () => {
  assert.deepEqual(suspicious([0, 99], []), [[0, 99]]);
  assert.deepEqual(suspicious([0, 99], [10, 20]), [[50, 99]]);
  assert.deepEqual(suspicious([0, 99], [10, 60]), []); // too few events to expect one in every quarter
  assert.deepEqual(suspicious([0, 99], [1, 2, 3, 4, 5, 6, 30, 31, 32, 33, 60, 61]), [[75, 99]]);
});
test('an answer only counts when the first and the last known creation in these blocks are in it', () => {
  const made = [{ id: 'z', block: 9, log: 1 }, { id: 'b', block: 90, log: 2 }, { id: 'a', block: 10, log: 5 }, { id: 'm', block: 50, log: 0 }], want = proofs([10, 99], made);
  assert.deepEqual(want.map((r) => r.id), ['a', 'b']);
  const log = (r) => ({ blockNumber: `0x${r.block.toString(16)}`, logIndex: `0x${r.log.toString(16)}`, topics: ['t', r.id] });
  assert.equal(proven(want.map(log), want), true);
  assert.equal(proven([log(want[0])], want), false);
  assert.equal(proven([], want), false);
  assert.equal(proven([], proofs([200, 300], made)), false); // nothing known there proves nothing
});
test('a pool that was found too late is no longer asked for, and the other way round', () => {
  const born = [['a', 'b'], [], ['x']], was = asker('swaps', born), is = asker('swaps', born);
  assert.deepEqual(was.ask(0), ['a', 'b']); was.take(0, []);
  assert.deepEqual(is.ask(0), ['a', 'b']); is.take(0, [{ p: 'a' }]);
  assert.deepEqual(was.ask(1), ['a', 'b']);
  assert.deepEqual(is.ask(1), ['b']);
});
test('liquidity: a pool is asked for until the part after its first deposit, a withdrawal does not count', () => {
  const a = asker('events', [['a'], [], [], []]);
  assert.deepEqual(a.ask(0), ['a']); a.take(0, [{ p: 'a', d: '-5' }]);
  assert.deepEqual(a.ask(1), ['a']); a.take(1, [{ p: 'a', d: '5' }]);
  assert.deepEqual(a.ask(2), ['a']); a.take(2, []);
  assert.deepEqual(a.ask(3), []);
});
test('merged lists are in chain order and have each event once', () => {
  assert.deepEqual(merged([{ b: 2, l: 1 }, { b: 3, l: 0 }], [{ b: 2, l: 1 }, { b: 1, l: 9 }]).map((e) => `${e.b}.${e.l}`), ['1.9', '2.1', '3.0']);
});
