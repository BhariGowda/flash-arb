import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exclusion, isSelf, readCode } from '../liq/filters.js';
import { bestSplit, bonusFactor, debt, delayBlocks, feed, impliedPrice, isLiquidatable, median, next, operators, startSearch, topShare, trigger, WAD, winnable } from '../liq/math.js';
import { analyse, keptUsd } from '../liq/report.js';

process.env.LIQ_DIR = mkdtempSync(join(tmpdir(), 'liq-')); // study.js opens the cache when it loads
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

test('kept profit counts the winner, its wallets and its inventory, not the pools', () => {
  const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const a = (n) => `0x${n.toString(16).padStart(40, '0')}`;
  const t = (token, from, to, v) => [token, [T, `0x${from.slice(2).padStart(64, '0')}`, `0x${to.slice(2).padStart(64, '0')}`], `0x${v.toString(16).padStart(64, '0')}`];
  const [morpho, bot, pool, owner, usd, coin] = [1, 2, 3, 4, 5, 6].map(a);
  const run = (logs) => Object.fromEntries(kept({ logs, from: a(9), to: bot }, bot, morpho));
  assert.deepEqual(run([t(coin, morpho, bot, 10), t(coin, bot, pool, 10), t(usd, pool, bot, 120), t(usd, bot, morpho, 100), t(usd, bot, owner, 20)]), { [usd]: 20n });
  assert.deepEqual(run([t(coin, morpho, bot, 10), t(usd, bot, morpho, 100)]), { [coin]: 10n, [usd]: -100n }, 'paid from its own balance');
  assert.deepEqual(run([t(usd, owner, bot, 100), t(coin, morpho, bot, 10), t(usd, bot, morpho, 100)]), { [coin]: 10n, [usd]: -100n }, 'paid from another wallet');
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
