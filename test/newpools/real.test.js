// node --test test/newpools/real.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge as pass, cause, settle, who } from '../../engine/newpools/passing.js';
import { judge, out } from '../../engine/newpools/real.js';
import { SWAP } from '../../engine/newpools/pool-events.js';
import { viem } from '../../engine/newpools/rpc.js';

const E = '0x0000000000000000000000000000000000000000', W = '0x0bd7d308f8e1639fab988df18a8011f41eacad73', T = '0x00000000000000000000000000000000000000aa', X = '0x00000000000000000000000000000000000000bb';
const P = { id: 'new', other: T, older: [{ pool: 'old' }] }, keys = { new: { c0: E, c1: T }, old: { c0: W, c1: T }, link: { c0: W, c1: X }, oldx: { c0: X, c1: T } };
const one = (x) => (x === E ? W : x), s = (pool, out0, out1) => ({ pool, out0, out1 }), run = (l, p = P) => judge(l, p, (k) => keys[k], one);

test('a round trip buys in one pool and sells in the other, and ETH counts as WETH', () => {
  const r = run([s('new', -100n, 50n), s('old', 130n, -50n)]);
  assert.equal(r.kind, 'round trip'); assert.equal(r.net[W], 30n); assert.equal(r.net[T], 0n); assert.equal(r.buysNew, true);
  assert.equal(run([s('old', -100n, 50n), s('new', 101n, -50n)]).buysNew, false);
});
test('what is not a round trip', () => {
  assert.equal(run([s('new', -100n, 50n)]).kind, 'one pool');
  assert.equal(run([s('new', -100n, 50n), s('link', 1n, -1n)]).kind, 'one pool');
  assert.equal(run([s('new', -100n, 50n), s('old', -100n, 50n)]).kind, 'same direction');
  assert.equal(run([s('new', -100n, 50n), s('old', 90n, -50n)]).kind, 'not closed'); // a loss is paid in
  assert.equal(run([s('new', -100n, 50n), s('old', 130n, -60n)]).kind, 'not closed'); // sold tokens that it already had
  assert.equal(run([s('new', -100n, 50n), s('old', 130n, -50n), s('nobody', 1n, 1n)]).kind, 'unknown pool');
});
test('a round trip over a third currency closes in every currency', () => {
  const p = { ...P, older: [{ pool: 'oldx' }] };
  const r = run([s('new', -100n, 50n), s('oldx', 7n, -50n), s('link', 105n, -7n)], p);
  assert.equal(r.kind, 'round trip'); assert.equal(r.net[W], 5n); assert.equal(r.net[X], 0n);
});
test('the four swap events all become what came out of the pool', () => {
  const w = (...l) => `0x${l.map((v) => BigInt.asUintN(256, v).toString(16).padStart(64, '0')).join('')}`, log = (t, data) => ({ transactionHash: '0x1', logIndex: '0x0', blockNumber: '0x1', address: '0xAB', topics: [t, '0xid'], data });
  const sel = (x) => viem.toEventSelector(x);
  const a = out(log(SWAP, w(-5n, 9n, 0n, 0n, 0n, 0n))); assert.deepEqual([a.pool, a.out0, a.out1], ['0xid', -5n, 9n]);
  const b = out(log(sel('Swap(address,address,int256,int256,uint160,uint128,int24)'), w(5n, -9n, 0n, 0n, 0n))); assert.deepEqual([b.pool, b.out0, b.out1], ['0xab', -5n, 9n]);
  for (const t of ['Swap(address,uint256,uint256,uint256,uint256,address)', 'Swap(address,address,uint256,uint256,uint256,uint256)']) { const d = out(log(sel(t), w(5n, 0n, 0n, 9n))); assert.deepEqual([d.out0, d.out1], [-5n, 9n]); }
});
test('the answer for a refused swap', () => {
  const t = (o) => ({ profit: null, failedAt: 1, code: '0x1', oldStep: 1, ...o });
  assert.equal(pass([t(), t()]).say, 'refused');
  assert.equal(pass([t(), t({ failedAt: 0 })]).say, 'unclear');
  assert.equal(pass([]).say, 'unclear');
  assert.equal(pass([t(), t({ profit: -5n })]).say, 'passes');
  assert.equal(pass([t({ profit: -5n }), t({ profit: 4n })]).say, 'pays');
  assert.equal(pass([t(), t({ code: '' })]).say, 'empty');
  assert.equal(cause('0x').code, '');
});
test('who can pass a hook that refuses every try', () => {
  const x = (code, more) => ({ say: 'refused', tries: [{ code }, { code }], ...more });
  assert.equal(who(x('0x6570f956'), false), 'allowed');
  assert.equal(who(x('0x'), true), 'allowed'); // a wallet that takes money from some senders only
  assert.equal(who(x('0x'), false), 'unclear');
  assert.equal(who(x('0xd5686784'), true), 'unclear');
  assert.equal(who({ say: 'refused', tries: [{ code: '0x6570f956' }, { code: '0x1' }] }, false), 'unclear');
  assert.equal(who(x('0x6570f956', { say: 'unclear' }), false), 'unclear');
});
test('the class of a pool after the tries', () => {
  const r = { ethUsd: 2000, quoteUsd: 1e-6 }, g = { price: 1e9, data: 0, base: 0 }, k = { cls: 'NO OLDER ROUTE', net: 0, bound: 9 }, pool = (say, ...swaps) => ({ say, swaps }), pays = (profit) => ({ say: 'pays', pool: 'o', way: 'buyNew', by: 'router 1', profit, amount: '1000000', gas: 500_000 }); // gas of $1
  assert.equal(settle(k, pool('allowed'), r, g).cls, 'UNKNOWN');
  assert.equal(settle(k, pool('unclear', pays('9000000')), r, g).cls, 'UNKNOWN');
  assert.equal(settle(k, pool('answered', { say: 'empty' }), r, g).cls, 'NO OLDER ROUTE');
  assert.equal(settle(k, pool('answered', { say: 'passes' }), r, g).cls, 'NOT PROFITABLE');
  assert.equal(settle({ ...k, cls: 'NOT SELLABLE' }, pool('answered', { say: 'passes' }), r, g).cls, 'NOT SELLABLE');
  assert.equal(settle(k, pool('answered', pays('900000')), r, g).cls, 'NOT PROFITABLE');
  const won = settle(k, pool('answered', pays('3000000'), pays('5000000')), r, g);
  assert.equal(won.cls, 'PROFITABLE'); assert.ok(Math.abs(won.net - 4) < 1e-9); assert.equal(won.trades.length, 1);
  assert.equal(settle(k, pool('answered', pays('3000000')), r, null).cls, 'UNKNOWN');
});
