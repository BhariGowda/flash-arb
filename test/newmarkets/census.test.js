// node --test test/newmarkets/census.test.js
// The scan must never leave out a range without saying so, and the saved market list has to fit its own record. Reads files only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHAINS, OLD_BASE, oldBaseParts } from '../../engine/newmarkets/chains.js';
import { loadMarkets } from '../../engine/newmarkets/markets-file.js';
import { checked, chunks, holes } from '../../engine/newmarkets/scan.js';
import { idOf, loadMain } from '../../engine/unwind/inputs.js';

const census = JSON.parse(readFileSync(new URL('../../engine/newmarkets/census.json', import.meta.url), 'utf8'));
const inputs = JSON.parse(readFileSync(new URL('../../engine/newmarkets/inputs.json', import.meta.url), 'utf8'));
const markets = loadMarkets();

test('chunks cover a range once, also when it does not divide evenly', () => {
  assert.deepEqual(chunks(5, 24, 10), [[5, 14], [15, 24]]);
  assert.deepEqual(chunks(5, 25, 10), [[5, 14], [15, 24], [25, 25]]);
  assert.deepEqual(holes(chunks(5, 25, 10), 5, 25), []);
});

test('a missing chunk and one that was read twice are both reported', () => {
  assert.deepEqual(holes([[0, 9], [20, 29]], 0, 39), [[10, 19, 'missing'], [30, 39, 'missing']]);
  assert.deepEqual(holes([[0, 9], [5, 14]], 0, 14), [[5, 9, 'twice']]);
  assert.deepEqual(holes([], 3, 4), [[3, 4, 'missing']]);
});

test('an answer that is not a list, or has a log from elsewhere, is an error and not an empty range', () => {
  const log = { blockNumber: '0x5', topics: ['0xaa'] };
  assert.deepEqual(checked([log], [0, 9], ['0xaa']), [log]);
  assert.throws(() => checked(null, [0, 9], ['0xaa']));
  assert.throws(() => checked([log], [6, 9], ['0xaa']));
  assert.throws(() => checked([log], [0, 9], ['0xbb']));
  assert.throws(() => checked([{ ...log, removed: true }], [0, 9], ['0xaa']));
});

test('the plan for old Base blocks is the same in every run and stays in its range', () => {
  const parts = oldBaseParts(census.base.deploymentBlock);
  assert.deepEqual(parts, oldBaseParts(census.base.deploymentBlock));
  assert.equal(parts.length, OLD_BASE.newest + OLD_BASE.random);
  assert.ok(parts.every(([a, b], i) => b - a < 10_000 && b <= OLD_BASE.last && (!i || a > parts[i - 1][1])));
});

test('everything from 30 days before the window was read, on every chain', () => {
  for (const [chain, c] of Object.entries(census)) {
    assert.deepEqual(c.holesBetweenScans, []);
    const unread = c.notRead.reduce((s, [a, b]) => s + b - a + 1, 0);
    assert.equal(c.blocksRead + unread, c.blocksAll);
    if (chain === 'base') assert.ok(c.notRead.every(([, b]) => b <= OLD_BASE.last)); else assert.equal(unread, 0);
  }
});

test('the market list has every market once, with a hash exactly where the log was read', () => {
  assert.equal(new Set(markets.map((m) => `${m.chain}|${m.market_id}`)).size, markets.length);
  for (const [chain, c] of Object.entries(census)) {
    const mine = markets.filter((m) => m.chain === CHAINS[chain].name);
    assert.equal(mine.length, c.markets);
    for (const m of mine) {
      const unread = c.notRead.some(([a, b]) => m.created_block >= a && m.created_block <= b);
      assert.equal(m.source, unread ? 'morpho api' : 'log');
      assert.equal(/^0x[0-9a-f]{64}$/.test(m.created_block_hash), !unread);
    }
    assert.deepEqual(c.secondSource.onlyInApiWhereLogsWereRead, []);
    assert.deepEqual(c.secondSource.notInApi, []);
  }
});

test('every liquidation of the input has a market that was created before it', () => {
  const by = new Map(markets.map((m) => [`${m.chain}|${m.market_id}`, m]));
  const rows = loadMain();
  for (const r of rows) { const m = by.get(`${r.chain}|${r.market_id}`); assert.ok(m && m.created_block <= Number(r.block) && m.ts <= Date.parse(r.time_utc) / 1000, idOf(r)); }
  for (const c of Object.values(census)) assert.deepEqual(c.liquidatedWithoutCreation, []);
});

test('the published events and what the studies left out add up to the logs', () => {
  for (const c of Object.values(inputs.chains)) assert.equal(c.onChain, c.inTheFile + c.selfLiquidations + c.inMarketsLeftOut);
  assert.deepEqual(inputs.problems, []);
});
