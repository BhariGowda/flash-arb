import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { clSwap, nextStop, sqrtAtTick, swapLeg, v2Swap } from '../tools/reference.js';

const dir = new URL('../fork-records/', import.meta.url);
const names = readdirSync(dir).filter((f) => f.endsWith('.json'));
const read = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));

test('tick prices end where the pools say they end, and grow by 1.0001', () => {
  assert.equal(sqrtAtTick(-887272), 4295128739n);
  assert.equal(sqrtAtTick(887272), 1461446703485210103287273052203988822378723970342n);
  assert.equal(sqrtAtTick(0), 1n << 96n);
  for (const t of [-200000, -60, -1, 0, 1, 7, 200000]) {
    const r = Number((sqrtAtTick(t + 1) * 10n ** 18n) / sqrtAtTick(t)) / 1e18;
    assert.ok(Math.abs(r - Math.sqrt(1.0001)) < 1e-12);
  }
});

test('the walk stops at initialized ticks and at the ends of a word', () => {
  const bitmap = { 0: `0x${(1n << 5n).toString(16)}`, '-1': '0x0' };
  assert.deepEqual(nextStop(bitmap, 70, 10, true), { tick: 50, initialized: true });
  assert.deepEqual(nextStop(bitmap, 50, 10, true), { tick: 50, initialized: true });
  assert.deepEqual(nextStop(bitmap, 50, 10, false), { tick: 2550, initialized: false });
  assert.deepEqual(nextStop(bitmap, 49, 10, true), { tick: 0, initialized: false });
  assert.deepEqual(nextStop(bitmap, -1, 10, true), { tick: -2560, initialized: false });
  assert.deepEqual(nextStop(bitmap, -5, 10, false), { tick: 50, initialized: true });
  assert.throws(() => nextStop({}, 0, 10, true), /not recorded/);
});

test('a pool that lacks a word or a tick stops the calculation instead of guessing', () => {
  const pool = { sqrtPriceX96: 1n << 96n, tick: 0, liquidity: 1000n, tickSpacing: 1, swapFee: 100, bitmap: { 0: '0x1' }, ticks: {} };
  assert.throws(() => clSwap(pool, 10n ** 9n, true), /tick 0 is not recorded/);
});

test('V2 formula', () => assert.equal(v2Swap(1000n, 1000n, 100n, 30), 90n)); // 99.7 * 1000 / 1099.7

test('all eight records give their own expected amounts', () => {
  assert.equal(names.length, 8);
  for (const n of names) {
    const r = read(n);
    let amount = BigInt(r.loan);
    for (const leg of r.legs) {
      assert.equal(leg.expected.amountIn, String(amount), n);
      const x = swapLeg(leg, amount);
      assert.equal(String(x.out), leg.expected.amountOut, n);
      assert.deepEqual(x.crossed, leg.expected.crossed, n);
      amount = x.out;
    }
    assert.equal(String(amount), r.expected.out, n);
    assert.equal(String(amount - BigInt(r.loan)), r.expected.gross, n);
  }
});

test('the gross result is the one the watcher saw, to its four decimals', () => {
  for (const n of names.map(read)) if (n.watcherGrossUsd) assert.equal((Number(n.expected.gross) / 1e6).toFixed(4), n.watcherGrossUsd, n.name);
});

test('no URL and no key in a record', () => {
  for (const n of names) assert.doesNotMatch(readFileSync(new URL(n, dir), 'utf8'), /http|wss?:|alchemy|apikey/i);
});
