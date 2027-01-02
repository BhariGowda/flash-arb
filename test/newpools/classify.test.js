import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gate } from '../../engine/newpools/calc.js';
import { bestPrefix, classify, gasOf, TX_BYTES } from '../../engine/newpools/classify.js';
import { depth, impossible } from '../../engine/newpools/links.js';
import { hit } from '../../engine/newpools/base-older.js';
import { viem } from '../../engine/newpools/rpc.js';
import { expected, small } from '../../engine/newpools/trial.js';
import { index, inner, nearest, notYet, partsOf } from '../../engine/newpools/refused.js';
import { latest } from '../../engine/newpools/run.js';
import { linksAt, pack, paying, smaller, summary, together } from '../../engine/newpools/screen.js';
import { CHAINS } from '../../engine/newpools/chains.js';

const c = CHAINS.robinhood;
const gas = ['0', '0', '0', '0', '0', String(1e8)]; // 0.1 gwei, no fee for data
const line = { looked: 2, notLooked: 0, passBuy: 1, passSell: 1, wentThrough: 1, outOfGas: 0, noLink: 0, bound: 1000, bought: true, soldBack: true, failed: false, trades: [], gas, gasUnits: 0, ethUsd: 2000 };
const won = { trades: [{ usd: 20, gas: 1e6 }], gasUnits: 1e6 };
const cls = (x) => classify('robinhood', { ...line, ...x }).cls;

test('each outcome has its class', () => {
  assert.equal(classify('robinhood', undefined).cls, 'NOT CHECKED');
  assert.equal(cls({}), 'NOT PROFITABLE');
  assert.equal(cls(won), 'PROFITABLE');
  assert.equal(cls({ trades: [{ usd: 0.01, gas: 1e6 }], gasUnits: 1e6 }), 'NOT PROFITABLE');
  assert.equal(cls({ failed: true }), 'UNKNOWN');
  assert.equal(cls({ notLooked: 3 }), 'UNKNOWN');
  assert.equal(cls({ ...won, ethUsd: null }), 'UNKNOWN');
  assert.equal(classify('robinhood', { calls: 3, notLooked: 9, error: 'x' }).cls, 'UNKNOWN');
});
test('no older pool that passes is NO OLDER ROUTE, unless something could not be tested', () => {
  const none = { passBuy: 0, passSell: 0, wentThrough: 0, bound: null };
  assert.equal(cls(none), 'NO OLDER ROUTE');
  assert.equal(cls({ ...none, outOfGas: 1 }), 'UNKNOWN');
  assert.equal(cls({ ...none, noLink: 1 }), 'UNKNOWN');
  assert.equal(classify('robinhood', { calls: 1, noWay: 3, notLooked: 0 }).cls, 'NO OLDER ROUTE');
});
test('a token that is bought but not sold back is NOT SELLABLE, unless a whole round trip went through', () => {
  assert.equal(cls({ soldBack: false, wentThrough: 0 }), 'NOT SELLABLE');
  assert.equal(cls({ soldBack: false, wentThrough: 1 }), 'NOT PROFITABLE');
  assert.equal(cls({ bought: false, soldBack: false, wentThrough: 0 }), 'NOT PROFITABLE');
});
test('only a finite bound under $5 without an answer is DROPPED, and a trade that does not cover its gas is NOT PROFITABLE', () => {
  const loses = { trades: [{ usd: 0.01, gas: 1e6 }], gasUnits: 1e6 };
  assert.equal(cls({ ...loses, bound: 4.99 }), 'NOT PROFITABLE');
  assert.equal(cls({ ...loses, bound: 1000 }), 'NOT PROFITABLE');
  assert.equal(cls({ ...won, bound: 30 }), 'PROFITABLE');
  assert.equal(cls({ failed: true, bound: 4.99 }), 'DROPPED');
  assert.equal(cls({ failed: true, bound: 5 }), 'UNKNOWN');
  assert.equal(cls({ failed: true, bound: null }), 'UNKNOWN');
});
test('a trade that does not cover its gas adds nothing to the NO-GO rule, a dropped pool adds its full bound', () => {
  const ts = Date.parse('2026-11-10T00:00:00Z') / 1000, many = (x) => Array.from({ length: 1000 }, (_, i) => ({ id: `${i}`, ts: i % 2 ? ts : ts + 30 * 86_400, ...classify('robinhood', { ...line, bound: 4, ...x }) }));
  assert.equal(gate(many({ trades: [{ usd: 0.01, gas: 1e6 }], gasUnits: 1e6 })).verdict, 'NO-GO');
  assert.equal(gate(many({ failed: true })).verdict, 'INCONCLUSIVE');
});
test('gas and the fee for the data come off, and a later round trip that costs more than it pays is left out', () => {
  const g = gasOf('robinhood', ['100', '2', '0', '0', '0', '7']);
  assert.deepEqual(g, { price: 7, data: 100 + 2 * TX_BYTES });
  assert.equal(gasOf('base', ['5'], undefined), null);
  const p = { price: 1e9, data: 0 }; // 1 gwei and ETH at $2,000: a million gas cost $2
  const two = bestPrefix({ ethUsd: 2000, gasUnits: 2e6, trades: [{ usd: 10, gas: 1e6 }, { usd: 1, gas: 1e6 }] }, p);
  assert.equal(two.count, 1);
  assert.equal(two.gross, 10);
  assert.ok(two.net < 8 && two.net > 7.9);
});
test('the depth of a pool is what it really pays, so a pool with a huge liquidity and no money is not deep', () => {
  assert.ok(Math.abs(depth([14956728425472n * 10n ** 18n, 5n * 10n ** 14n], 1.56e-15) - 0.78) < 1e-9); // the numbers of the wrong entry of the first list
  assert.equal(impossible({ depthUsd: 1495708737723371, heldUsd: 35_000_000 }), 'deeper than what is there');
  assert.equal(impossible({ depthUsd: 2, heldUsd: 100 }), 'too shallow');
});
test('no pool in links.json is deeper than what is there, and every one was created before it was measured', () => {
  for (const list of Object.values(JSON.parse(readFileSync(new URL('../../engine/newpools/links.json', import.meta.url), 'utf8')))) {
    assert.ok(list.length > 0);
    for (const l of list) { assert.equal(impossible(l), undefined, l.pool); assert.ok(l.block < l.at, l.pool); }
  }
});
test('the pool for changing tokens is the one that was measured nearest, and never one from a later block', () => {
  const l = (pool, block, at) => ({ pool, block, at, c0: c.weth, c1: '0x5fc5360d0400a0fd4f2af552add042d716f1d168' });
  const list = [l('a', 10, 100), l('b', 20, 200), l('late', 190, 200)];
  assert.deepEqual(linksAt(list, 120, c).map((x) => x.pool), ['a']);
  assert.deepEqual(linksAt(list, 180, c).map((x) => x.pool), ['b']);
  assert.deepEqual(linksAt(list, 5, c), []);
});
test('the best of several calls counts, and nothing of the others is lost', () => {
  const a = { ...line, grossUsd: 1, bestOlderPrice: 5, bound: 7, trades: ['a'] }, b = { ...line, grossUsd: 3, bestOlderPrice: null, bound: null, trades: ['b'], outOfGas: 2, failed: true };
  const t = together([a, b]);
  assert.deepEqual([t.trades, t.looked, t.bestOlderPrice, t.bound, t.outOfGas, t.failed], [['b'], 4, 5, 7, 2, true]);
});
test('an older pool fits in one word', () => {
  const w = pack({ kind: 0, fee: 3000, spacing: 60, hooks: '0x00000000000000000000000000000000000000ff' }, 1, 513);
  assert.equal(w & (2n ** 160n - 1n), 0xffn);
  assert.deepEqual([w >> 160n & 0xffffffn, w >> 184n & 0xffffffn, w >> 208n & 0xffffn, w >> 224n & 0xffn, w >> 232n], [60n, 3000n, 513n, 1n, 0n]);
});
test('the expected work counts few pools with long lists on their own, and small bounds are scaled to all candidates', () => {
  const seen = [{ older: 1, calls: 1 }, { older: 3, calls: 1 }, { older: 2000, calls: 20 }];
  assert.equal(expected(seen, [1, 2, 3, 4, 1000, 4000]), 4 + 40 + (1 / 2) * 1000);
  const ts = Date.parse('2026-11-10T00:00:00Z') / 1000;
  const s = small([{ ts, bound: 2 }, { ts, bound: 3 }, { ts, bound: 5 }, { ts, bound: null }], 10);
  assert.deepEqual([s.pools, s.sum, s.all.sum, s.all.november, s.all.december], [2, 5, 50, 50, 0]);
});
test('a search without enough gas runs again with the older pools that paid most', () => {
  const s = (a, b) => ({ buyNew: a, buyOld: b });
  assert.deepEqual(paying(['a', 'b', 'c', 'd'], [s(-5n, 0n), s(1n, 9n), s(20n, -1n)]), ['c', 'b']);
});
test('a word of the finder becomes a pool with its tokens in order', () => {
  const [x, y] = ['0x00000000000000000000000000000000000000ff', '0x0000000000000000000000000000000000000001'];
  const p = hit(0n << 208n | 0n << 192n | 1n << 176n | 1n << 160n | 0xabn, [x], [y], [{}, { name: 'n', kind: 1, by: 'spacing', values: [1, 50] }]);
  assert.deepEqual(p, { kind: 1, name: 'n', c0: y, c1: x, spacing: 50, pool: '0x00000000000000000000000000000000000000ab', block: 0, log: 0 });
});
test('a token that can be bought but not sold ends as NOT SELLABLE, from the answer of the contract to the class', () => {
  const f = JSON.parse(readFileSync(new URL('cannot-be-sold.json', import.meta.url), 'utf8')); // written by test_scoutSeesATokenThatCannotBeSold
  assert.equal(viem.keccak256(f.told), f.keccak256);
  const abi = JSON.parse(readFileSync(new URL('../../out/NewPools.sol/Scout.json', import.meta.url), 'utf8')).abi;
  const t = viem.decodeFunctionResult({ abi, functionName: 'scout', data: f.told });
  const usdg = '0x5fc5360d0400a0fd4f2af552add042d716f1d168', x = '0xffffffffffffffffffffffffffffffffffffffff';
  const pool = { c0: usdg, c1: x, quote: usdg, other: x, zeroIsQuote: true, changes: [{ b: 1, lo: -60, up: 12000, d: '1000000000000' }] };
  const q = { used: [{ kind: 2, pool: '0x01', c0: usdg, c1: x, fee: 3000, y: 0 }], ys: [usdg], ask: { there: [[]], back: [[]] } };
  const r = { looked: 0, notLooked: 0, ...summary('robinhood', c, pool, q, t, gas, 1) };
  assert.deepEqual([r.bought, r.soldBack, r.wentThrough], [true, false, 0]);
  assert.equal(classify('robinhood', r).cls, 'NOT SELLABLE');
  for (const more of [{ passBuy: 0, passSell: 0 }, { bound: 1 }, { bound: null }]) assert.equal(classify('robinhood', { ...r, ...more }).cls, 'NOT SELLABLE'); // never NO OLDER ROUTE or DROPPED
});
test('a pool that was saved twice counts once, with its later line', () => {
  const l = latest('{"id":"a","failed":true}\n{"id":"b","failed":false}\n{"id":"a","failed":false}\n');
  assert.deepEqual(l, [{ id: 'a', failed: false }, { id: 'b', failed: false }]);
});
test('a search with too little gas is repeated with less work, and never passes when one part has no answer', async () => {
  const asked = [], look = (ok) => async (olds, rounds) => { asked.push(`${olds.join('')}${rounds}`); return ok(olds, rounds) ? { grossUsd: olds[0], trades: olds } : null; };
  assert.equal((await smaller([1, 2], look(() => true))).alone, undefined);
  assert.deepEqual(await smaller([1, 2], look((o, r) => r === 1n || o[0] === 1 && o.length === 1)), { grossUsd: 2, trades: [2], alone: 2 });
  assert.deepEqual(asked, ['123', '123', '13', '23', '21']);
  assert.equal(await smaller([1, 2], look((o) => o[0] === 1 && o.length === 1)), null);
  assert.equal(await smaller([], look(() => true)), null);
});
test('a pool whose older pools ran out of gas is only closed when every one of them was tried again and loses', () => {
  const none = { passBuy: 0, passSell: 0, wentThrough: 0, outOfGas: 1, bound: null };
  assert.equal(cls({ ...none, closer: { tried: 2, lost: 1, tooLarge: 1 } }), 'NO OLDER ROUTE');
  assert.equal(cls({ ...none, closer: { tried: 2, lost: 1, tooLarge: 0, other: ['0x90bfb865'] } }), 'UNKNOWN');
});
test('the error of a hook is read out of the error of the pool manager', () => {
  const word = (x) => x.toString(16).padStart(64, '0'), hook = 'ab'.repeat(20);
  const wrapped = `0x90bfb865${hook.padStart(64, '0')}${'575e24b4'.padEnd(64, '0')}${word(128)}${word(192)}${word(4)}${'9e87fac8'.padEnd(64, '0')}${word(4)}${'a9e35b2f'.padEnd(64, '0')}`;
  assert.deepEqual(inner(wrapped), { by: `0x${hook}`, code: '0x9e87fac8', data: '0x9e87fac8' });
  assert.equal(inner('0x'), null);
  assert.equal(inner('0x7c9c6e8f').by, null);
});
test('a real swap only counts in its own direction and within the time', () => {
  const m = index([{ p: 'a', b: 100, i: 0, a0: '-5', a1: '4' }, { p: 'a', b: 300, i: 0, a0: '-5', a1: '4' }]);
  assert.equal(nearest(m, 'a', 0, 120, 50).b, 100);
  assert.equal(nearest(m, 'a', 0, 290, 50).b, 300);
  assert.equal(nearest(m, 'a', 0, 200, 50), null);
  assert.equal(nearest(m, 'a', 1, 120, 50), null);
  assert.equal(nearest(m, 'b', 0, 120, 50), null);
});
test('the swaps are read only for pools that are in no complete list', () => {
  assert.deepEqual(notYet(['a', 'b', 'c'], { one: ['a'], two: ['c', 'd'] }), ['b']);
  assert.deepEqual(notYet(['a'], {}), ['a']);
});
test('a part asks for the older pools of every new pool that is near enough, and for no others', () => {
  const parts = [[100, 109], [110, 119], [120, 129], [130, 135]];
  assert.deepEqual(partsOf([{ block: 115, olds: ['b', 'a'] }, { block: 134, olds: ['a', 'c'] }], parts, 5), [[], ['a', 'b'], ['a', 'b', 'c'], ['a', 'c']]);
  assert.deepEqual(partsOf([{ block: 100, olds: ['a'] }], parts, 500), [['a'], ['a'], ['a'], ['a']]);
});
