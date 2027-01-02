import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregate, byChain, sensitivity, verdict } from '../../engine/newpools/report.js';
import { oldLeg, takes } from '../../engine/newpools/results.js';
import { second } from '../../engine/newpools/bounds.js';
import { firstOf, waitingList } from '../../engine/newpools/swaps.js';

const nov = Date.parse('2026-11-10T00:00:00Z') / 1000, dec = Date.parse('2026-12-10T00:00:00Z') / 1000, crash = Date.parse('2026-12-04T00:00:00Z') / 1000;
const win = (id, ts, net) => ({ id, chain: 'base', ts, calm: ts !== crash, cls: 'PROFITABLE', net, gross: net + 1, gasUsd: 1, bound: 1e6, trades: [{ inUsd: 100 }] });

test('the totals hold the crash days, the calm numbers do not, and the largest is taken out once', () => {
  const a = aggregate([win('a', nov, 10), win('b', dec, 30), win('c', crash, 500), { id: 'd', chain: 'base', ts: nov, cls: 'UNKNOWN', net: 0, bound: null }, { id: 'e', chain: 'base', ts: nov, cls: 'NOT SELLABLE', net: 0, bound: 9 }]);
  assert.deepEqual([a.events, a.net, a.largest, a.rest, a.november, a.december], [3, 540, 500, 40, 10, 530]);
  assert.deepEqual([a.calm.events, a.calm.net, a.calm.largest, a.calm.rest], [2, 40, 30, 10]);
  assert.deepEqual([a.open, a.openWithoutBound, a.classes['NOT SELLABLE']], [1, 1, 1]);
});
test('only the results with the rule on shared liquidity decide, the others are shown next to them', () => {
  const p = { ...win('a', nov, 10), cls: 'NOT PROFITABLE', net: 0, alone: { cls: 'PROFITABLE', net: 10 } };
  assert.equal(verdict([{ chain: 'base', pools: [p] }]).both.net, 0);
  assert.equal(verdict([{ chain: 'base', pools: [p] }], { alone: true }).both.net, 10);
  assert.equal(verdict([{ chain: 'base', pools: [p] }]).gate.verdict, 'NO-GO');
});
test('a pool without a bound that is open prevents a NO-GO', () => {
  const open = ['x', 'y', 'z'].map((id, i) => ({ id, chain: 'base', ts: i ? dec : nov, cls: 'UNKNOWN', net: 0, bound: null }));
  assert.equal(verdict([{ chain: 'base', pools: [...open, { ...open[0], id: 'w' }] }]).gate.verdict, 'INCONCLUSIVE');
});
test('more gas, a fee on the loan and a payment to somebody else make the profit smaller', () => {
  const l = [win('a', nov, 10), win('b', nov, 30), win('c', dec, 20)];
  assert.equal(sensitivity(l, {}).rest, 30);
  assert.equal(sensitivity(l, { gas: 2 }).rest, 28);
  assert.equal(sensitivity(l, { share: 0.5 }).rest, 15);
  assert.equal(sensitivity(l, { fee: 0.0005 }).rest, 29.9);
});
test('the first swap of a pool is the first in chain order, and a pool without one stays on the list until 990 newer ones came', () => {
  const m = firstOf([{ p: 'a', b: 2, l: 1 }, { p: 'a', b: 1, l: 9 }, { p: 'b', b: 1, l: 3 }]);
  assert.deepEqual([m.get('a').l, m.get('b').l], [9, 3]);
  assert.deepEqual(waitingList(['a', 'b'], ['c'], 2), ['b', 'c']);
  assert.deepEqual(waitingList(['a'], ['c', 'd', 'e'], 2), ['c', 'd', 'e']);
});
test('a trade takes the paid token out of the older pool when it sells there, and the other token when it buys there', () => {
  const legs = [{ kind: 0 }, { kind: 1, target: 'v3' }, { kind: 1, target: 'link' }];
  assert.deepEqual(takes({ way: 'buyNew', inUsd: 10, usd: 2 }), { side: 'paid', amount: 12 });
  assert.deepEqual(takes({ way: 'buyOld', inUsd: 10, usd: 2 }), { side: 'other', amount: 10 });
  assert.equal(oldLeg({ way: 'buyNew', old: 'v3', legs }).target, 'v3');
  assert.equal(oldLeg({ way: 'buyNew', old: '0xid', legs: [{ kind: 0 }, { kind: 0, n: 1 }, { kind: 1, target: 'link' }] }).n, 1);
});
test('the tighter bound only replaces the bound of an open pool, and never makes it larger', () => {
  const open = (id, ts, bound) => ({ id, chain: 'base', ts, calm: true, cls: 'UNKNOWN', net: 0, bound });
  const pools = [open('a', nov, 1e9), open('b', nov, 1e9), open('c', dec, 1e9), open('d', dec, null)];
  assert.equal(verdict([{ chain: 'base', pools }]).gate.verdict, 'INCONCLUSIVE');
  const bounds = { a: { usd: 2 }, b: { usd: 3 }, c: { usd: 4 }, d: { usd: 1 } };
  assert.equal(verdict([{ chain: 'base', pools }], { bounds }).gate.verdict, 'NO-GO');
  assert.equal(verdict([{ chain: 'base', pools }], { bounds: { ...bounds, a: { usd: null }, b: { usd: null }, c: { usd: null } } }).gate.verdict, 'INCONCLUSIVE');
  assert.deepEqual([second({ bound: 5 }, { usd: 9 }), second({ bound: 5 }, undefined), second({ bound: null }, { usd: null })], [5, 5, null]);
});
test('each chain has its own gate, and the one over both chains stays the same', () => {
  const win2 = (id, chain, ts, net) => ({ ...win(id, ts, net), chain }), list = (c, l) => ({ chain: c, pools: l }), many = ['a', 'b', 'c'].flatMap((x) => [win2(x, 'base', nov, 900), win2(`${x}d`, 'base', dec, 900)]);
  const chains = [list('robinhood', [win2('z', 'robinhood', nov, 1)]), list('base', many)], got = byChain(chains, [['first', {}]]);
  assert.deepEqual(got.map((x) => [x.chain, x.verdict]), [['robinhood', 'NO-GO'], ['base', 'GO'], ['both', 'GO']]);
  assert.deepEqual(got[2].now, verdict(chains).gate.now);
  const same = { ...chains[0].pools[0], chain: 'one' }; // one pool ID on two chains is two pools, and twice on one chain is a mistake
  assert.equal(verdict([{ chain: 'one', pools: [same] }, { chain: 'two', pools: [{ ...same, chain: 'two' }] }]).both.pools, 2);
  assert.throws(() => verdict([{ chain: 'one', pools: [same, same] }]), /twice/);
  assert.deepEqual(byChain(chains.slice(0, 1), [['first', {}]]).map((x) => x.chain), ['robinhood']);
});
