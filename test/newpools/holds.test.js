// node --test test/newpools/holds.test.js
import assert from 'node:assert/strict';
import test from 'node:test';
import { verdict, withoutHooks } from '../../engine/newpools/report.js';
import { paidIn, second, third } from '../../engine/newpools/bounds.js';
import { cap, inside, money, readable, rootAt } from '../../engine/newpools/holds.js';
import { held } from '../../engine/newpools/calc.js';

const Q96 = 2n ** 96n;
test('the root at a tick is the one of Uniswap', () => {
  assert.equal(rootAt(0), Q96);
  assert.equal(rootAt(-887272), 4295128739n);
  assert.equal(rootAt(887272), 1461446703485210103287273052203988822378723970342n);
  for (let i = 0; i < 20; i++) for (const t of [2 ** i, -(2 ** i)]) if (Math.abs(t) < 887272) assert.ok(Math.abs(Number(rootAt(t)) / 2 ** 96 / Math.pow(1.0001, t / 2) - 1) < 1e-9, `tick ${t}`);
});
test('what the positions of a pool hold is added up from its ticks', () => {
  const L = 10n ** 18n, s = { sqrtPriceX96: Q96, tick: 0, liquidity: 3n * L, ticks: [-600, -60, 60, 1200], nets: [L, 2n * L, -2n * L, -L] };
  const [a, b] = [held(1e18, -600, 1200, 1), held(2e18, -60, 60, 1)];
  for (const zero of [true, false]) { const want = a[zero ? 0 : 1] + b[zero ? 0 : 1]; assert.ok(Math.abs(Number(inside(s, zero)) / want - 1) < 1e-9); }
  assert.equal(inside({ ...s, liquidity: L }, true), null); // does not fit to what the pool says itself
  assert.equal(inside({ ...s, nets: [L, 2n * L, -2n * L, 0n] }, true), null);
  assert.equal(inside({ sqrtPriceX96: 0n, tick: 0, liquidity: 0n, ticks: [], nets: [] }, true), 0n);
});
test('a pool at the edge of a narrow range with a huge liquidity holds nothing of the side that is used up', () => {
  const huge = 10n ** 32n, s = { sqrtPriceX96: rootAt(60), tick: 60, liquidity: huge, ticks: [60, 120], nets: [huge, -huge] };
  assert.equal(inside(s, false), 0n);
  assert.ok(inside(s, true) > 10n ** 29n);
});
test('the limits are added when both kinds of trips can win, and the larger one counts when only one can', () => {
  assert.equal(cap(10, 4, { high: 2, low: 1, why: null }), 14);
  assert.equal(cap(10, 4, { high: 1, low: 1, why: null }), 10);
  assert.equal(cap(3, 4, { high: 1, low: 2, why: null }), 4);
  assert.equal(cap(10, 4, { high: 1, low: null, why: null }), 4); // no older pool gives the token, so nothing can be sold in the new pool
  assert.equal(cap(10, 0, { high: null, low: 1, why: null }), 10);
  assert.equal(cap(10, 4, { high: 1, low: 2, why: 'a price is not known' }), 14);
});
/// A pool with the formula of a constant product: n tokens and q money, with a fee. Every row of up to three trips is tried on a grid of sizes.
test('no row of three trips between small pools wins more than the limit', () => {
  const buy = (p, q) => { const x = q * (1 - p.fee), out = p.n * x / (p.q + x); return [{ ...p, q: p.q + q, n: p.n - out }, out]; };
  const sell = (p, n) => { const x = n * (1 - p.fee), out = p.q * x / (p.n + x); return [{ ...p, n: p.n + n, q: p.q - out }, out]; };
  const sizes = [0.1, 0.5, 2, 10, 50, 1000];
  let most = 0;
  const go = (fresh, olds, won, left, limit) => {
    assert.ok(won <= limit + 1e-9, `${won} over ${limit}`);
    most = Math.max(most, won / limit);
    if (left) for (const [i, o] of olds.entries()) for (const q of sizes) {
      const put = (x) => olds.map((y, k) => (k === i ? x : y));
      let [a, n] = buy(fresh, q), [b, back] = sell(o, n); go(a, put(b), won + back - q, left - 1, limit);
      [b, n] = buy(o, q); [a, back] = sell(fresh, n); go(a, put(b), won + back - q, left - 1, limit);
    }
  };
  for (const fee of [0, 0.01]) for (const fresh of [{ n: 1000, q: 1 }, { n: 1, q: 100 }, { n: 10, q: 10 }]) for (const olds of [[{ n: 10, q: 10 }], [{ n: 1, q: 30 }, { n: 100, q: 5 }], [{ n: 1000, q: 0.5 }, { n: 5, q: 5 }]]) {
    const prices = olds.map((o) => o.q / o.n);
    go({ ...fresh, fee }, olds.map((o) => ({ ...o, fee })), 0, 3, cap(fresh.q, olds.reduce((s, o) => s + o.q, 0), { high: Math.max(...prices), low: Math.min(...prices), why: null }));
  }
  assert.ok(most > 0.5); // the limit is not far away from what can be won
});
test('what earlier trades paid into an older pool counts, and with a third token in between it is not known', () => {
  assert.equal(paidIn([]), 0);
  assert.equal(paidIn([{ way: 'buyOld', legs: [1, 2], in_: '5' }, { way: 'buyNew', legs: [1, 2, 3], in_: '7' }]), 5);
  assert.equal(paidIn([{ way: 'buyOld', legs: [1, 2, 3], in_: '5' }]), null);
});
test('the third bound is never over the other two, and without an amount the bound from before stays', () => {
  assert.equal(third({ bound: 100 }, { usd: 50, holds: { usd: 7 } }), 7);
  assert.equal(third({ bound: 100 }, { usd: 50, holds: { usd: null } }), 50);
  assert.equal(third({ bound: 3 }, { usd: null, holds: { usd: 7 } }), 3);
  assert.equal(third({ bound: null }, { usd: null, holds: { usd: 7 } }), 7);
  assert.equal(third({ bound: null }, undefined), null);
  const ts = Date.parse('2026-11-10T00:00:00Z') / 1000, pools = ['a', 'b', 'c'].map((id) => ({ id, chain: 'base', ts, cls: 'UNKNOWN', net: 0, bound: 1e9 })), bounds = Object.fromEntries(pools.map((p) => [p.id, { usd: 1e8, holds: { usd: 9 } }]));
  assert.deepEqual([second, third].map((rule) => verdict([{ chain: 'base', pools }], { bounds, rule }).gate.best.b), [2e8, 18]);
});
test('a hook that changes the amounts of a swap can pay from anywhere, so the limit is not known', async () => {
  const pool = (flags) => ({ kind: 0, pool: '0xp', hooks: `0x${flags.toString(16).padStart(40, '0')}` });
  assert.deepEqual([0, 0x80, 0x40, 0x8, 0x4, 0xcc].map((f) => readable(pool(f))), [true, true, true, false, false, false]);
  assert.equal(readable({ kind: 1, pool: '0xv3' }), true);
  const m = await money({ weth: '0xw' }, 'x', [{ p: pool(0x88), token: '0xt', worth: 1 }], 1); // decided without a call
  assert.equal(m.sum, null);
  assert.match(m.why, /changes the amounts/);
});
test('pools with a hook that changes the amounts can be counted as zero, and the others keep their bound', () => {
  const b = { a: { usd: null, holds: { usd: null, why: 'the hook of 0x1 changes the amounts, so what it can pay cannot be read' } }, b: { usd: 9, holds: { usd: 7, why: null } } };
  assert.deepEqual(withoutHooks(b), { a: { usd: 0 }, b: b.b });
});
