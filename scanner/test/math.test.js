import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crossings, geomSizes, midFromSqrt, rates, v2Out } from '../math.js';

test('v2Out matches the Uniswap V2 formula', () => {
  const [a, x, y] = [10n ** 18n, 1000n * 10n ** 18n, 3_000_000n * 10n ** 6n];
  assert.equal(v2Out(a, x, y, 3000), (a * 997n * y) / (x * 1000n + a * 997n));
  assert.equal(v2Out(0n, x, y, 3000), 0n);
});

test('sqrt price converts in both token orders', () => {
  const sqrt = 2n * 2n ** 96n; // token1/token0 = 4
  assert.equal(midFromSqrt(sqrt, true), 4);
  assert.equal(midFromSqrt(sqrt, false), 0.25);
});

test('a gap smaller than the fees is not a crossing', () => {
  const a = { rate: rates(1.004, 3000) };
  const b = { rate: rates(1.0, 3000) };
  assert.equal(crossings([a, b]).routes.length, 0);
  a.rate = rates(1.01, 3000);
  const { routes } = crossings([a, b]);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].buy, a);
});

test('geomSizes covers both ends', () => {
  const s = geomSizes(25, 100000, 12);
  assert.equal(s[0], 25);
  assert.ok(Math.abs(s[11] - 100000) < 1e-6);
});
