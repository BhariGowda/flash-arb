// node --test test/newpools/tight.test.js
import assert from 'node:assert/strict';
import test from 'node:test';
import { better, ladder, limit, tight, trade } from '../../engine/newpools/tight.js';

const one = (lo, up, d) => ({ lo, up, d: String(d), b: 1 });
const wide = ladder([one(-60000, 60000, 1e12)], false);
test('positions become ranges, and what was taken out is gone', () => {
  const l = ladder([one(-10, 10, 5), one(0, 20, 3), one(-10, 10, -5)], false);
  assert.deepEqual(l.map((x) => x[2]), [3, 3]);
  assert.deepEqual(ladder([one(-10, 20, 7)], true).map(([a, b]) => [Math.round(2 * Math.log(a) / Math.log(1.0001)), Math.round(2 * Math.log(b) / Math.log(1.0001))]), [[-20, 10]]);
});
test('the win is the one of the constant product formula, and no other size wins more', () => {
  const t = trade(wide, 1, 1.21, 0, true); // buys from root 1 to 1.1: 1e12 (1 - 1/1.1) tokens for 1e12 * 0.1
  assert.ok(Math.abs(t.won - 1e12 * ((1 - 1 / 1.1) * 1.21 - 0.1)) < 10);
  for (const fee of [0, 0.01, 0.5]) for (const price of [0.3, 1.21, 4]) for (const up of [true, false]) {
    const best = trade(wide, 1, price, fee, up).won;
    for (let end = 0.3; end < 3; end += 0.01) {
      if (up ? end <= 1 : end >= 1) continue;
      const [a, b] = up ? [1, end] : [end, 1], other = 1e12 * (1 / a - 1 / b), quote = 1e12 * (b - a);
      assert.ok((up ? other * price - quote / (1 - fee) : quote - (other / (1 - fee)) * price) <= best + 1);
    }
  }
});
test('both orders of the tokens give the same', () => {
  const a = limit(ladder([one(-600, 1200, 1e15)], false), 1, { high: 1.05, low: null }, 0.003), b = limit(ladder([one(-1200, 600, 1e15)], true), 1, { high: 1.05, low: null }, 0.003);
  assert.ok(a > 0 && Math.abs(a - b) < 1e-6 * a);
});
test('two older pools that disagree can be used again and again through the new pool, and the limit counts all three trips', () => {
  const both = limit(wide, 1, { high: 1.21, low: 0.81 }, 0), up = trade(wide, 1, 1.21, 0, true), down = trade(wide, up.root, 0.81, 0, false), again = trade(wide, down.root, 1.21, 0, true);
  assert.ok(Math.abs(both - (up.won + down.won + again.won)) < 1);
  assert.equal(limit(wide, 1, { high: 1, low: 1 }, 0), 0);
  assert.equal(limit(wide, 1, { high: null, low: null }, 0), 0);
});
test('of two older prices the better one for us counts in each direction', () => {
  assert.deepEqual(better({ high: 2, low: 1 }, { high: 3, low: 1.5 }), { high: 3, low: 1 });
  assert.deepEqual(better({ high: null, low: null }, { high: 3, low: null }), { high: 3, low: null });
});
test('a price that cannot be read gives no bound', () => {
  assert.equal(tight({ changes: [], zeroIsQuote: false, fee: 0 }, 1, String(2n ** 96n), { why: 'x' }, 1).usd, null);
  assert.equal(tight({ changes: [one(-10, 10, 5)], zeroIsQuote: false, fee: 0 }, 1, '0', { high: 1, low: 1, why: null }, 1).usd, null);
});
