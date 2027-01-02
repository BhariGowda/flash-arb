// node --test test/newpools/calc.test.js
// The sums and the gate with numbers that can be checked by hand. No file and no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bound, counted, DAY, earlyStop, gate, groups, held, holdings, isCalm, month, most, net, perMonth, sqrtAt, sqrtOf, three, usedUp } from '../../engine/newpools/calc.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const at = (s) => Date.parse(s) / 1000;
let k = 0;
const pool = (x = {}) => ({ id: `p${++k}`, ts: at('2026-11-10T00:00:00Z'), cls: 'PROFITABLE', net: 100, bound: 1000, ...x });
const nov = (net, x = {}) => pool({ net, ...x });
const dec = (net, x = {}) => pool({ net, ts: at('2026-12-10T00:00:00Z'), ...x });

test('what a position holds: one token above its range, the other below it, both inside', () => {
  const L = 1e18;
  const [a, b] = held(L, -100, 100, 1);
  near(a, b); // the range is symmetric around the price
  near(a, L * (1 - 1 / sqrtAt(100)));
  assert.equal(held(L, -100, 100, sqrtAt(200))[0], 0);
  assert.equal(held(L, -100, 100, sqrtAt(-200))[1], 0);
  near(held(L, -100, 100, sqrtAt(200))[1], L * (sqrtAt(100) - sqrtAt(-100)));
  near(sqrtOf(2n ** 96n), 1);
});

test('holdings count every position at the block, and one that was taken out counts nothing', () => {
  const one = holdings([{ lo: -100, up: 100, d: '1000000' }], 1);
  const more = holdings([{ lo: -100, up: 100, d: '1000000' }, { lo: -100, up: 100, d: '500000' }, { lo: -10, up: 10, d: '7' }, { lo: -10, up: 10, d: '-7' }], 1);
  near(more[0], one[0] * 1.5);
  near(more[1], one[1] * 1.5);
});

test('the bound is the larger of the two sides, and an unknown part gives no bound', () => {
  assert.equal(bound({ quote: 100, quoteUsd: 1, other: 10, price: 3 }), 100);
  assert.equal(bound({ quote: 100, quoteUsd: 1, other: 10, price: 30 }), 300);
  assert.equal(bound({ quote: 2, quoteUsd: 1500, other: 0, price: null }), 3000);
  assert.equal(bound({ quote: 100, quoteUsd: 1, other: 10, price: null }), null);
  assert.equal(bound({ quote: null, quoteUsd: 1, other: 10, price: 1 }), null);
});

test('the calm period leaves out December 3, 4 and 5 in UTC and nothing else', () => {
  assert.deepEqual(['2026-12-02T23:59:59Z', '2026-12-03T00:00:00Z', '2026-12-05T23:59:59Z', '2026-12-06T00:00:00Z'].map((s) => isCalm(at(s))), [true, false, false, true]);
  assert.deepEqual(['2026-10-31T23:59:59Z', '2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z', '2026-12-01T00:00:00Z'].map((s) => month(at(s))), ['2026-10', '2026-11', '2026-11', '2026-12']);
});

test('the largest event is taken out once, and the three numbers use the same rest', () => {
  const t = three([{ ts: at('2026-11-02T00:00:00Z'), usd: 1000 }, { ts: at('2026-11-03T00:00:00Z'), usd: 570 }, { ts: at('2026-12-10T00:00:00Z'), usd: 57 }, { ts: at('2026-10-31T20:00:00Z'), usd: 5.7 }, { ts: at('2026-12-11T00:00:00Z'), usd: -9 }]);
  assert.equal(t.largest, 1000);
  near(t.rest, 632.7);
  near(t.a, (632.7 / 57) * 30);
  assert.deepEqual([t.events, t.b, t.c], [4, 570, 57]); // the months are not scaled
  near(perMonth(570), 300);
  assert.equal(three([{ ts: 1, usd: 5 }, { ts: 2, usd: 5 }]).rest, 5); // two of the same size: only one goes
});

const rich = () => [nov(5000), nov(400), dec(400)];
test('GO needs all three numbers over the bar and nothing open', () => {
  assert.equal(gate(rich()).verdict, 'GO');
  assert.equal(gate([...rich(), nov(0, { cls: 'UNKNOWN', bound: 5 })]).verdict, 'INCONCLUSIVE');
  assert.equal(gate([...rich(), nov(0, { cls: 'NOT CHECKED', bound: null })]).verdict, 'INCONCLUSIVE');
  assert.equal(gate([...rich(), nov(0, { cls: 'UNKNOWN', bound: 4.99 })]).verdict, 'GO'); // a small one does not matter
  assert.equal(gate([...rich(), nov(0, { cls: 'UNKNOWN', bound: null, ts: at('2026-12-04T00:00:00Z') })]).verdict, 'GO'); // not calm
});

test('exactly $300 is not enough', () => {
  assert.equal(gate([nov(5000), nov(400), dec(300)]).verdict, 'NO-GO');
  assert.equal(gate([nov(5000), nov(400), dec(300.01)]).verdict, 'GO');
  assert.equal(gate([nov(5000), nov(300), dec(400)]).verdict, 'NO-GO');
  const a = [nov(5000), nov(301), dec(301)]; // 602 / 57 * 30 is 316.8
  assert.equal(gate(a).verdict, 'GO');
  near(gate([nov(5000), nov(285), dec(285)]).now.a, 300);
  assert.equal(gate([nov(5000), nov(285), dec(285)]).verdict, 'NO-GO');
});

test('NO-GO only when the open and the dropped pools could not change it', () => {
  assert.equal(gate([nov(10), dec(10)]).verdict, 'NO-GO');
  assert.equal(gate([]).verdict, 'NO-GO');
  // Open bounds in both months that could lift all three numbers over the bar.
  const open = [nov(0, { cls: 'UNKNOWN', bound: 9000 }), nov(0, { cls: 'UNKNOWN', bound: 400 }), dec(0, { cls: 'NOT CHECKED', bound: 400 })];
  assert.equal(gate(open).verdict, 'INCONCLUSIVE');
  assert.equal(gate(open.slice(0, 2)).verdict, 'NO-GO'); // December stays at zero whatever they earned
  // One pool without a bound is the largest one and is taken out. Two in different months are not.
  assert.equal(gate([nov(0, { cls: 'UNKNOWN', bound: null })]).verdict, 'NO-GO');
  const two = [nov(0, { cls: 'UNKNOWN', bound: null }), nov(0, { cls: 'UNKNOWN', bound: null }), dec(0, { cls: 'NOT CHECKED', bound: null })];
  const g = gate(two);
  assert.equal(g.verdict, 'INCONCLUSIVE');
  assert.deepEqual(g.unbounded, two.map((p) => p.id));
  // Many dropped pools count with their bounds too.
  const small = [...Array.from({ length: 200 }, () => nov(0, { cls: 'DROPPED', bound: 4.9 })), ...Array.from({ length: 200 }, () => dec(0, { cls: 'DROPPED', bound: 4.9 }))];
  assert.equal(gate(small).verdict, 'INCONCLUSIVE');
  assert.equal(gate(small.slice(0, 250)).verdict, 'NO-GO');
});

test('UNKNOWN, NOT CHECKED and dropped pools add no dollar, and impossible rows are refused', () => {
  for (const cls of ['UNKNOWN', 'NOT CHECKED', 'DROPPED', 'NOT PROFITABLE']) assert.equal(counted(pool({ cls, net: 50 })), 0);
  assert.throws(() => gate([pool({ cls: 'MAYBE' })]));
  assert.throws(() => gate([pool({ net: 0 })]));
  assert.throws(() => gate([pool({ cls: 'DROPPED', bound: 5 })]));
  assert.throws(() => gate([pool({ cls: 'DROPPED', bound: null })]));
  const p = pool();
  assert.throws(() => gate([p, p])); // a pool counts once
});

test('the early stop needs a bound for every pool', () => {
  const p = [nov(0, { bound: 9999 }), nov(0, { bound: 285 }), dec(0, { bound: 285 })];
  assert.deepEqual([earlyStop(p).stop, earlyStop(p).largest], [true, 9999]); // 570 / 57 * 30 is exactly 300
  assert.equal(earlyStop([...p, nov(0, { bound: 1 })]).stop, false);
  assert.equal(earlyStop([p[0], pool({ bound: null })]).stop, false);
});

test('gas, the fee for the data and the financing come off the profit', () => {
  const r = net({ profitUsd: 10, gasUnits: 200_000, gasPriceWei: 1e9, l1FeeWei: 1e14, financingUsd: 1, ethUsd: 1000 });
  near(r.gasUsd, 0.3); // 0.0002 ETH and 0.0001 ETH
  near(r.netUsd, 8.7);
  assert.ok(net({ profitUsd: 0.1, gasUnits: 200_000, gasPriceWei: 1e9, ethUsd: 1000 }).netUsd < 0);
});

test('pools share one state when they have an older pool in common and lie at most 10 blocks apart', () => {
  const p = (id, at_, older, chain = 'base', order = 0) => ({ id, at: at_, older, chain, order });
  const g = (l) => groups(l).map((x) => x.map((y) => y.id).join(''));
  assert.deepEqual(g([p('a', 100, ['x']), p('b', 110, ['x'])]), ['ab']);
  assert.deepEqual(g([p('a', 100, ['x']), p('b', 111, ['x'])]), ['a', 'b']);
  assert.deepEqual(g([p('a', 100, ['x']), p('b', 105, ['y'])]), ['a', 'b']);
  assert.deepEqual(g([p('a', 100, ['x']), p('b', 105, ['x'], 'robinhood')]), ['a', 'b']);
  assert.deepEqual(g([p('b', 100, ['x'], 'base', 2), p('a', 100, ['x', 'y'], 'base', 1), p('c', 109, ['y'])]), ['abc']); // in time order, and over a shared pool
});

test('trades that use up an older pool within 24 hours make the later ones unknown', () => {
  const t = (id, ts, amount, x = {}) => ({ id, ts, pool: 'x', token: 'q', amount, held: 100, ...x });
  assert.deepEqual([...usedUp([t('a', 0, 60), t('b', 10, 30), t('c', 20, 30)])], ['c']);
  assert.deepEqual([...usedUp([t('a', 0, 60), t('b', 10, 40)])], []); // exactly what it held
  assert.deepEqual([...usedUp([t('a', 0, 60), t('b', DAY + 1, 60)])], []);
  assert.deepEqual([...usedUp([t('a', 0, 60), t('b', 10, 60, { pool: 'y' })])], []);
  assert.deepEqual([...usedUp([t('a', 0, 60), t('b', 10, 60, { token: 'other' })])], []);
});
test('the most that a round trip can pay lies above every concave curve through the sizes that were tried', () => {
  const f = (x) => 10 * Math.sqrt(x) - x, tried = (l) => l.map((x) => [x, f(x)]); // its top is 25 at size 25
  assert.ok(most(tried([1, 10, 40, 100])) >= 25 && most(tried([1, 10, 40, 100])) < 60);
  assert.ok(most(tried([30, 60])) >= 25); // the top lies before the first size
  assert.ok(Math.abs(most([[1, 3], [2, 3], [3, 3]]) - 3) < 1e-9); // flat: nothing more to win
  assert.equal(most(tried([1, 10])), Infinity); // it still grows
  assert.equal(most([[1, -1]]), Infinity); // one size says too little
});
