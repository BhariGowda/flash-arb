import assert from 'node:assert/strict';
import test from 'node:test';
import { asker, merged, nearest, reach, suspicious } from '../../engine/newpools/repair.js';

test('an empty part, an empty half and an empty quarter of a full part are read again', () => {
  assert.deepEqual(suspicious([0, 99], []), [[0, 99]]);
  assert.deepEqual(suspicious([0, 99], [10, 20]), [[50, 99]]);
  assert.deepEqual(suspicious([0, 99], [10, 60]), []); // too few events to expect one in every quarter
  assert.deepEqual(suspicious([0, 99], [1, 2, 3, 4, 5, 6, 30, 31, 32, 33, 60, 61]), [[75, 99]]);
});
test('a known event only helps when one request reaches it', () => {
  assert.deepEqual(reach([100, 199], { b: 40 }, 180), [40, 199]);
  assert.deepEqual(reach([100, 199], { b: 250 }, 180), [100, 250]);
  assert.equal(reach([100, 199], { b: 0 }, 180), undefined);
  assert.equal(reach([100, 199], undefined, 180), undefined);
  assert.equal(nearest([100, 199], [{ b: 10 }, { b: 90 }, { b: 260 }]).b, 90);
  assert.equal(nearest([100, 199], []), undefined);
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
