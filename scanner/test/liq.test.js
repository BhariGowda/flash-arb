import './support/liq-dir.js';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { test } from 'node:test';
import { exclusion, isSelf, readCode } from '../liq/filters.js';
import { bestSplit, bonusFactor, debt, delayBlocks, feed, impliedPrice, isLiquidatable, median, next, operators, startSearch, topShare, trigger, WAD, winnable } from '../liq/math.js';
import { BID, flows, funders, keptProfit, ownAddresses, swapPools, WITHDRAWAL } from '../liq/kept.js';
import { Scanner } from '../core.js';
import { Quoter } from '../liq/quoter.js';
import { TRANSFER } from '../liq/measure.js';
import { callsTo, newcomerRows, plan, quantile, shape } from '../liq/newcomers.js';
import { Cache } from '../liq/rpc.js';
import { candidates, firstPaying } from '../liq/profitable.js';
import { analyse, keptUsd, sales, unsold } from '../liq/report.js';

const { kept } = await import('../liq/study.js');
const pct = (x) => BigInt(Math.round(x * 1000)) * 10n ** 15n;

test('bonus factor follows min(1.15, 1 / (0.3 * LLTV + 0.7))', () => {
  for (const l of [0.385, 0.625, 0.77, 0.86, 0.915, 0.945, 0.965, 0.98]) {
    assert.ok(Math.abs(Number(bonusFactor(pct(l))) / 1e18 - Math.min(1.15, 1 / (0.3 * l + 0.7))) < 1e-15, `LLTV ${l}`);
  }
  assert.equal(bonusFactor(pct(0.385)), 1_150_000_000_000_000_000n, 'capped');
  assert.equal(bonusFactor(WAD), WAD);
});

test('bonus factor matches real liquidations', () => {
  // Repaid, seized, LLTV and the oracle's own price() at that block, all read from Robinhood Chain.
  for (const [repaid, seized, lltv, price] of [
    [249297715658n, 1812180658197325924682n, 0.625, 155005977617278653315935569n], // NVDA/USDG, block 112577832
    [22534453461n, 17268578356275006423n, 0.86, 1362150000000000000000000000n], // WETH/USDG, block 130187872
  ]) {
    assert.ok(Math.abs(Number(impliedPrice(repaid, seized, pct(lltv))) / Number(price) - 1) < 1e-9);
  }
  assert.equal(impliedPrice(3013502n, 6518n, pct(0.86)), null, 'too few digits to work out a price');
});

const market = { borrowAssets: 1_000_000n, borrowShares: 1_000_000_000_000n };
const at = (price) => ({ shares: 800_000_000n, collateral: 1000n, market, price, lltv: pct(0.8) });
test('debt is rounded up like Morpho', () => {
  assert.equal(debt(0n, market), 0n);
  assert.equal(debt(800_000_000n, market), 800n);
  assert.equal(debt(800_000_001n, market), 801n);
});
test('health check at the exact limit', () => {
  const one = 10n ** 36n;
  assert.equal(isLiquidatable(at(one)), false, 'borrowed equals the maximum: still healthy');
  assert.equal(isLiquidatable(at(one - 10n ** 33n)), true);
  assert.equal(isLiquidatable(at(null)), false, 'the oracle reverts, so nobody can liquidate');
  assert.equal(isLiquidatable({ ...at(1n), shares: 0n }), false);
});

const search = (block, bad) => { const s = startSearch(block); let n = 0; while (next(s) !== null) { n++; feed(s, bad(next(s))); } return [delayBlocks(s), n, s]; };
test('delay is found exactly for every length', () => {
  for (const d of [0, 1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 50, 999, 123_456]) {
    const [got, calls] = search(1_000_000, (b) => b >= 1_000_000 - d);
    assert.equal(got, d);
    assert.ok(calls <= 45);
  }
});
test('a short healthy gap close to the liquidation is not skipped', () => {
  assert.equal(search(1000, (b) => b === 999 || b === 998 || b < 996)[0], 2);
});
test('a position that was never healthy is marked', () => {
  const [, , s] = search(5000, () => true);
  assert.equal(s.capped, true);
});

test('trigger names the change that broke the position', () => {
  const one = 10n ** 36n;
  const ok = at(one);
  const l = pct(0.8);
  assert.equal(trigger(ok, { ...ok, price: one / 2n }, l), 'oracle');
  assert.equal(trigger(ok, { ...ok, market: { ...market, borrowAssets: 1_010_000n } }, l), 'interest');
  assert.equal(trigger(ok, { ...ok, collateral: 900n }, l), 'user');
  assert.equal(trigger({ ...ok, price: null }, { ...ok, price: one / 2n }, l), 'oracle came back');
  assert.equal(trigger(ok, ok, l), 'unknown');
});

test('winnable needs profit and the chain\'s minimum delay', () => {
  assert.equal(winnable('base', 1, 3), true);
  assert.equal(winnable('base', 1, 2), false);
  assert.equal(winnable('robinhood', 1, 4), false);
  assert.equal(winnable('robinhood', 1, 5), true);
  assert.equal(winnable('base', 0, 9), false);
  assert.equal(winnable('base', null, 9), false, 'unknown profit never counts');
});

test('best split over pools', () => {
  assert.equal(bestSplit([[30n, 50n, 60n, 65n], [28n, 54n, 70n, 80n]]), 104n); // half each. One pool alone gives 80
  assert.equal(bestSplit([[null, null, null, null], [1n, 2n, 3n, 4n]]), 4n);
  assert.equal(bestSplit([[null, null, null, null]]), null);
  assert.equal(bestSplit([]), null);
  assert.equal(bestSplit([[7n], [9n]]), 9n);
});

test('median and top share', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  assert.equal(topShare([50, 30, 20, -40], 1), 0.5);
  assert.equal(topShare([50, 30, 20, -40], 3), 1);
  assert.equal(topShare([-1], 3), null);
});

const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
const part = (address, x = {}) => ({ address, setters: [], spot: [], average: [], rate: false, isPool: false, isToken: false, ...x });
const judge = (self, reads, loan = USDG, reviewed) => exclusion({ loan, genuineLoans: new Set([USDG]), oracle: { address: '0xo', self: part('0xo', self), reads }, reviewed })?.why ?? null;
const feedPart = part('0xf', { feedOwnerOk: true });
test('filters', () => {
  assert.equal(judge({}, [feedPart]), null);
  assert.equal(judge({}, [feedPart], '0x8C864e587D054CBA3fC8d79054A700DC93988796'), 'fake or unverified loan token');
  assert.equal(judge({}, [feedPart], USDG.toUpperCase().replace('0X', '0x')), null, 'address case does not matter');
  assert.equal(judge({ setters: ['setPrice(uint256)'] }, [feedPart]), 'owner-settable price');
  assert.equal(judge({}, [part('0xf', { feedOwnerOk: false })]), 'owner-settable price');
  assert.equal(judge({}, []), 'owner-settable price', 'a stored price');
  assert.equal(judge({}, [part('0xt', { isToken: true })]), 'owner-settable price');
  assert.equal(judge({}, [part('0xv', { isToken: true, rate: true })]), null, 'a vault share rate is an outside source');
  assert.equal(judge({ spot: ['slot0'] }, [part('0xp', { isPool: true })]), 'DEX spot price');
  assert.equal(judge({}, [part('0xa', { average: ['observe'] }), part('0xp', { isPool: true, spot: ['slot0'] })]), null, 'a time-weighted pool price stays');
  assert.equal(judge({ setters: ['setPrice(uint256)'] }, [], USDG, { '0xo': { keep: true } }), null, 'read by hand');
});
test('selectors are read from bytecode', () => {
  const f = readCode('0x6391b7f5ed14633850c7bd1463883bdbfd14');
  assert.deepEqual([f.setters, f.spot, f.average], [['setPrice(uint256)'], ['slot0'], ['observe']]);
});
test('self-liquidation', () => {
  assert.equal(isSelf({ borrower: '0xAb', liquidator: '0xaB', from: '0x1' }), true);
  assert.equal(isSelf({ borrower: '0xAb', liquidator: '0x2', from: '0xab' }), true);
  assert.equal(isSelf({ borrower: '0xAb', liquidator: '0x2', from: '0x1' }), false);
});

const addr = (n) => `0x${n.toString(16).padStart(40, '0')}`.replace('0x00', '0xaa');
const topic = (a) => `0x${a.slice(2).padStart(64, '0')}`;
const num = (v) => `0x${v.toString(16).padStart(64, '0')}`;
const [lender, bot, amm, purse, dollar, coin, weth, sender] = [1, 2, 3, 4, 5, 6, 7, 9].map(addr);
const send = (token, from, to, v) => [token, [TRANSFER, topic(from), topic(to)], num(v)];
const swapLog = [amm, ['0x01'], '0x'];
const ownOf = (logs, users = 1) => {
  const f = flows({ logs }, weth);
  const all = new Map([...f.net.keys()].map((k) => [k, { size: users }]));
  return ownAddresses({ liquidator: bot, receipt: { from: sender } }, f, all, new Set([lender, weth]));
};

test('own addresses are the winner and its wallets, not pools or shared market makers', () => {
  const logs = [send(coin, lender, bot, 10), send(coin, bot, amm, 10), send(dollar, amm, bot, 120), swapLog, send(dollar, bot, lender, 100), send(dollar, bot, purse, 20)];
  assert.deepEqual([...ownOf(logs)], [bot, sender, purse]);
  const stock = [send(dollar, purse, bot, 100), send(coin, bot, purse, 10)];
  assert.ok(ownOf(stock, 1).has(purse), 'an inventory wallet only this winner uses');
  assert.ok(!ownOf(stock, 3).has(purse), 'one that several liquidators trade with');
});

test('unwrapping ETH and the auction bid leave the winner with less', () => {
  const f = flows({ logs: [[weth, [WITHDRAWAL, topic(bot)], num(30)], [amm, [BID, topic(sender), topic(purse)], num(28)]] }, weth);
  assert.equal(f.net.get(bot).get(weth), -30n);
  assert.equal(f.wrapped.get(bot), 30n);
  assert.equal(f.bid, 28n);
  assert.ok(!ownAddresses({ liquidator: bot, receipt: { from: sender } }, f, new Map([[bot, { size: 1 }]]), new Set()).has(sender), 'the relay is not the winner');
});

test('the first paying block is found with every block priced near the end and a grid further back', async () => {
  assert.deepEqual(candidates(100, 4), [96, 97, 98, 99]);
  const far = candidates(10_000, 5000);
  assert.equal(far[0], 5000);
  assert.ok(far.length < 60 && far.includes(9999) && far.includes(9976));
  assert.equal(await firstPaying([10, 20, 40], async (b) => b >= 33), 33);
  assert.equal(await firstPaying([10, 20], async (b) => b === 10), 10, 'it pays at once, later blocks do not matter');
  assert.equal(await firstPaying([10, 20], async () => false), null);
});

test('bytecode that differs only in embedded addresses and metadata is the same', () => {
  const a = (x, meta) => `0x73${x.repeat(20)}5b00a1${meta}0002`;
  assert.equal(shape(a('11', 'aa')), shape(a('22', 'bb')));
  assert.notEqual(shape(a('11', 'aa')), shape('0x73' + '11'.repeat(20) + '5b01a1aa0002'));
});

test('quartile and days since the start', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.75), 4);
  assert.equal(quantile([], 0.5), null);
});

test('contracts called by the same sender are one operator', () => {
  const op = operators([{ liquidator: '0xA', from: '0x1' }, { liquidator: '0xB', from: '0x2' }, { liquidator: '0xB', from: '0x1' }, { liquidator: '0xC', from: '0x3' }]);
  assert.equal(op.get('0xa'), op.get('0xb'));
  assert.notEqual(op.get('0xa'), op.get('0xc'));
});

test('kept profit that cannot come from the liquidation is unknown', () => {
  const x = { bonusUsd: 100, gasUsd: 1 };
  assert.equal(keptUsd({ ...x, seenUsd: 50 }), 50);
  assert.equal(keptUsd({ ...x, seenUsd: -1 }), -1, 'nothing left but the gas bill');
  assert.equal(keptUsd({ ...x, seenUsd: -500 }), null);
  assert.equal(keptUsd({ ...x, seenUsd: 5000 }), null);
});

test('the verdict needs all three conditions', () => {
  const ev = (liquidator, netUsd, delay) => ({ liquidator, from: liquidator, netUsd, delay, win: netUsd > 0 && delay >= 3, ts: 1000, repaidUsd: 1, bonusUsd: 1, gasUsd: 0, seenUsd: 0, trigger: 'oracle' });
  const run = (events, first = 500) => analyse({ chain: 'base', start: 100, end: 2000, events, firstSeen: Object.fromEntries(events.map((x) => [x.liquidator, first])) });
  const four = ['0x1', '0x2', '0x3', '0x4'].map((a) => ev(a, 1000, 5));
  assert.equal(run(four).go, true);
  assert.equal(run(four, 50).go, false, 'no newcomer');
  assert.equal(run(four.slice(0, 3)).go, false, 'three share everything');
  assert.equal(run([ev('0x1', 9000, 5), ...four.slice(1).map((x) => ({ ...x, win: false }))]).go, false, 'one event is all of it');
});

test('sample slices stand for the whole range', () => {
  const p = plan(1000, 1000 + 4500 * 100 - 1, 10);
  assert.equal(p.length, 10);
  assert.equal(p.reduce((s, x) => s + x.weight * (x.to - x.from + 1), 0), 450_000);
  assert.ok(p[0].from >= 1000 && p.at(-1).to < 451_000);
  assert.deepEqual(plan(0, 5000, 10).map((x) => [x.from, x.to, x.weight]), [[0, 4499, 1], [4500, 5000, 1]]);
});

test('newcomers: gas of failed calls is charged, crash days drop out, old addresses are no newcomers', () => {
  const day = (d) => Date.UTC(2026, 11, d) / 1000;
  const res = { start: day(1) - 86_400 * 30, end: day(30), firstSeen: { '0xa': day(1), '0xb': 1 }, ethUsd: { '2026-12-02': 1000, '2026-12-04': 1000 }, events: [
    { liquidator: '0xA', tx: 't1', ts: day(2), k: 50 }, { liquidator: '0xA', tx: 't2', ts: day(4), k: 900 }, { liquidator: '0xB', tx: 't3', ts: day(2), k: 9 }] };
  const [row, ...more] = newcomerRows(res, [['0xa'], ['0xb']], [['0xa', day(2), 0, 0.01, 'f1', 2], ['0xa', day(4), 0, 0.1, 'f2'], ['0xa', day(2), 1, 1, 't1']], (x) => x.k);
  assert.equal(more.length, 0);
  assert.equal(row.quiet, 30);
  assert.equal(row.all, 830);
});

test('an address that carries a liquidator is part of it, a market maker many use is not', () => {
  const t = (L, logs) => ({ liquidator: L, f: flows({ logs }, weth) });
  const shell = Array.from({ length: 9 }, () => t(bot, [send(dollar, purse, lender, 100), send(coin, lender, purse, 10)]));
  const other = t(sender, [send(dollar, purse, sender, 100), send(coin, sender, purse, 10)]);
  assert.deepEqual([...funders([...shell, other], new Set([lender]))], [[bot, [purse]]]);
  assert.equal(funders([shell[0], other], new Set([lender])).size, 0);
});

test('the cache survives a line that was cut off and pieces that end inside a line', () => {
  const c = new Cache('cut');
  c.set('a', { ok: 'é'.repeat(100) });
  appendFileSync(c.file, '{"k":"b","v":');
  const again = new Cache('cut');
  assert.equal(again.get('a').ok.length, 100);
  assert.equal(again.has('b'), false);
});

test('a sample slice is weighted by the blocks the archive really covered', async () => {
  const real = globalThis.fetch;
  const line = (number, transactions) => JSON.stringify({ header: { number, timestamp: 5 }, transactions });
  const tx = { hash: 'h', from: '0xE', to: '0xC', status: 0, gasUsed: '0x5208', effectiveGasPrice: '0x3b9aca00', l1Fee: '0x0' };
  let asked = 0;
  globalThis.fetch = async () => { asked++; return new Response([line(100, [tx]), line(1099)].join('\n')); };
  try {
    const rows = await callsTo(['0xc'], [], [{ from: 100, to: 2099, weight: 3 }]);
    assert.equal(asked, 1);
    assert.deepEqual(rows, [['0xc', 5, 0, 0.000021, 'h', 6]]); // 1,000 of 2,000 blocks covered: twice the weight
  } finally { globalThis.fetch = real; }
});

test('two transactions in one block share a balance change the same way whatever answers first', async () => {
  const [L, S, W] = ['0x' + '1'.repeat(40), '0x' + '2'.repeat(40), '0x' + '3'.repeat(40)];
  const run = async (slow) => {
    const rows = ['0xa', '0xb'].map((tx) => ({ tx, liquidator: tx === '0xb' ? '0x' + '4'.repeat(40) : L, block: 10, ts: 1, repaidUsd: 100, bonusUsd: 5, gasUsd: 0, m: { collateralAsset: { address: W } } }));
    const rpc = { request: async (_, [who, at]) => { await new Promise((r) => setTimeout(r, slow === who ? 20 : 1)); return at === '0xa' ? '0xde0b6b3a7640000' : '0x0'; } };
    const receipt = (tx) => ({ from: S, gasUsed: 0, price: 0, logs: [[W, [WITHDRAWAL, topic(rows.find((x) => x.tx === tx).liquidator)], num(1)]] });
    await keptProfit(rpc, rows, receipt, { morpho: '0x' + '9'.repeat(40), weth: W, price: () => 0, ethUsd: () => 1 });
    return rows.map((x) => x.seenUsd);
  };
  const first = await run(null);
  assert.ok(first.some((x) => x > 0));
  for (const slow of [L, S, '0x' + '4'.repeat(40)]) assert.deepEqual(await run(slow), first);
});

test('a quote does not depend on the quotes it was batched with', async () => {
  const real = Scanner.prototype.multi;
  let sent = 0;
  // "greedy" makes everything in the same call fail, "never" always reverts, the others answer.
  Scanner.prototype.multi = async (calls) => {
    sent++;
    const starved = calls.length > 1 && calls.some((c) => c.functionName === 'greedy');
    return calls.map((c) => (starved || c.functionName === 'never' ? null : [c.args[0] * 2n, '7n is text']));
  };
  const rpc = { cfg: { tokens: {}, publicRpc: 'http://localhost' }, request: async () => null };
  const ask = (functionName, n) => ({ target: '0x1', functionName, args: [n] });
  const own = (q, l) => q.multi(l, 5n, true).then((r) => r.map((x) => x?.[0] ?? null));
  try {
    const q = new Quoter('test', rpc, [], 1);
    assert.deepEqual(await own(q, [ask('greedy', 1n), ask('fine', 2n), ask('never', 3n)]), [2n, 4n, null]);
    const before = sent;
    const again = new Quoter('test', rpc, [], 1);
    assert.deepEqual(await own(again, [ask('never', 3n), ask('fine', 2n)]), [null, 4n]);
    assert.equal(sent, before, 'answers and failures are both cached');
    Scanner.prototype.multi = async () => { throw new Error('timeout'); };
    assert.deepEqual(await own(again, [ask('fine', 9n)]), [null]);
    assert.equal(again.missed, 1);
    Scanner.prototype.multi = async (calls) => calls.map(() => [1n]);
    assert.deepEqual(await own(again, [ask('fine', 9n)]), [1n], 'a quote nobody answered is asked again');
    // The scanner splits a call that is too heavy through this.multi. The study must not wait for itself there.
    Scanner.prototype.multi = async function (calls, block, split) {
      if (calls.length === 1) return [[calls[0].args[0]]];
      if (!split) throw new Error('out of gas');
      return (await Promise.all(calls.map((c) => this.multi([c], block, true)))).flat();
    };
    assert.deepEqual(await own(again, [ask('heavy', 1n), ask('heavy', 2n), ask('heavy', 3n)]), [1n, 2n, 3n]);
  } finally { Scanner.prototype.multi = real; }
});

test('pools come from Swap events, V4 pools by their id', () => {
  const v3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
  const v4 = '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f';
  const logs = [['0xAB', [v3], '0x'], ['0xab', [v3], '0x'], ['0xcd', [v4, '0xEE'], '0x'], ['0x12', [TRANSFER], '0x']];
  assert.deepEqual([...swapPools({ logs })], ['0xab', '0xee']);
});

test('a sale joins the events of one transaction and leaves out unknown quotes', () => {
  const e = (tx, netUsd, more) => ({ tx, collateral: '0xc', pair: 'A/USDC', repaidUsd: 100, bonusUsd: 10, gasUsd: 1, netUsd, seenUsd: 2, pools: 3, held: 1, swaps: [0, 0], ...more });
  const l = sales([e('0x1', 4), e('0x1', -6), e('0x2', 1), e('0x2', null), e('0x3', 5, { self: true })]);
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].value, l[0].net, l[0].quoted, l[0].paid, l[0].kept], [220, -2, 20, 6, 4]);
});

test('unsold is the share of the kept profit that was still collateral', () => {
  const e = (seenUsd, held) => ({ seenUsd, held, bonusUsd: 100, gasUsd: 0 });
  assert.equal(unsold([e(40, 1), e(20, 0.5), e(30, 0), e(10, null), e(null, 1)]), 50);
});
