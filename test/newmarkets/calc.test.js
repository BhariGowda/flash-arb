// node --test test/newmarkets/calc.test.js
// The sums of the study with numbers that can be checked by hand. No file and no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageDays, ageGroup, AGES, ageRow, ceiling, classify, CLASSES, DAY, early, isNew, median, reconcile, SMALL, verdict, weekOf, winners } from '../../engine/newmarkets/calc.js';
import { encodedBytes, messageBytes, requestsFor } from '../../engine/newmarkets/listener.js';
import { weeks } from '../../engine/newmarkets/results.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
let k = 0;
/// A calm event in a new market that was open for L blocks. Every field can be replaced.
const event = (x = {}) => ({ id: `e${++k}`, chain: 'Base', time: '2026-11-10T00:00:00Z', ts: 1, block: k, txIndex: 0, logIndex: 0, tx: `t${k}`, market: 'm1', borrower: `b${k}`, liquidator: 'l1', collateral: 'c', seized: 1n, wait: 3, calm: true, age: 5, delay: 3, repaidUsd: 100, bonusUsd: 10, ...x });

test('age is liquidation time minus creation time, and a liquidation before the creation is an error', () => {
  assert.equal(ageDays(30 * DAY, 0), 30);
  assert.equal(ageDays(DAY / 2, 0), 0.5);
  assert.throws(() => ageDays(1, 2));
  assert.throws(() => ageDays(1, undefined));
});

test('exactly 30 days is still new, one second more is not', () => {
  assert.equal(isNew(ageDays(30 * DAY, 0)), true);
  assert.equal(isNew(ageDays(30 * DAY + 1, 0)), false);
  assert.deepEqual([0, 7, 7.001, 30, 30.001, 90, 90.001].map(ageGroup), [AGES[0], AGES[0], AGES[1], AGES[1], AGES[2], AGES[2], AGES[3]]);
});

test('an unknown delay is counted and is in no share', () => {
  const r = ageRow([event({ delay: 0 }), event({ delay: 2 }), event({ delay: 3 }), event({ delay: null, repaidUsd: null, bonusUsd: null })]);
  assert.deepEqual([r.events, r.known, r.unknownDelay, r.noValue, r.sameBlock, r.open, r.medianDelay, r.repaidUsd, r.bonusUsd], [4, 3, 1, 1, 1, 1, 2, 300, 30]);
  assert.equal(r.tooSmall, true);
  assert.equal(ageRow(Array.from({ length: SMALL }, () => event())).tooSmall, false);
  assert.equal(median([]), null);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('winners: an unknown operator stays apart, and the top 3 share is of the known ones', () => {
  const op = (a) => (a === '?' ? null : a[0]);
  const w = winners([event({ liquidator: 'a1' }), event({ liquidator: 'a2' }), event({ liquidator: 'b' }), event({ liquidator: 'c' }), event({ liquidator: 'd' }), event({ liquidator: '?' })], [event({ liquidator: 'a9' }), event({ liquidator: '?' })], op);
  assert.deepEqual([w.operators, w.unknown, w.alsoInOld], [4, 1, 1]);
  near(w.topByEvents, 4 / 5);
  assert.equal(winners([], [], op).topByEvents, null);
});

test('the first reason that applies is given', () => {
  assert.equal(early(event({ calm: false, age: 99 })), 'crash period');
  assert.equal(early(event({ age: 31, delay: 0 })), 'older than 30 days');
  assert.equal(early(event({ delay: null })), 'delay unknown');
  assert.equal(early(event({ delay: 2 })), 'delay under L');
  assert.equal(early(event()), null);
});

test('the ceiling takes the largest event away once, then divides by 57 and multiplies by 30', () => {
  const l = [event({ bonusUsd: 1000 }), event({ bonusUsd: 570 }), event({ bonusUsd: 57, time: '2026-12-10T00:00:00Z' }), event({ bonusUsd: 9999, delay: 2 }), event({ bonusUsd: 9999, calm: false }), event({ bonusUsd: 9999, age: 31 })];
  const c = ceiling(l);
  assert.deepEqual([c.events, c.bonusUsd, c.removedUsd, c.novemberUsd, c.decemberUsd], [3, 1627, 1000, 570, 57]);
  near(c.monthUsd, 330);
  assert.equal(c.left, true);
  near(ceiling(l, { crash: true }).monthUsd, 1627 / 2);
  assert.equal(ceiling(l, { extra: 1 }).events, 0);
  assert.equal(ceiling(l, { limitDays: 4 }).events, 0);
});

test('a ceiling of exactly 300 is not over it, and an unknown bonus never drops a group', () => {
  assert.equal(ceiling([event({ bonusUsd: 570 }), event({ bonusUsd: 570 })]).left, false);
  assert.equal(ceiling([event({ bonusUsd: 571 }), event({ bonusUsd: 571 })]).left, true);
  assert.equal(ceiling([event({ bonusUsd: null })]).left, true);
  assert.deepEqual([ceiling([]).monthUsd, ceiling([]).left], [0, false]);
});

test('without the best market the largest event of the rest is removed as well', () => {
  const c = ceiling([event({ market: 'x', bonusUsd: 60 }), event({ market: 'x', bonusUsd: 60 }), event({ market: 'y', bonusUsd: 100 }), event({ market: 'y', bonusUsd: 5.7 })], { withoutBest: true });
  assert.equal(c.leftOutMarket, 'x');
  assert.deepEqual([c.removedUsd, c.bonusUsd], [100, 105.7]);
  near(c.monthUsd, 3);
});

test('every event is in exactly one class and the sums match', () => {
  const l = [event(), event(), event({ calm: false }), event({ age: 31 }), event({ delay: 0 }), event({ excluded: { why: 'x' } }), event({ self: true })];
  const c = ceiling(l.filter((e) => !e.excluded && !e.self));
  const r = reconcile(l, CLASSES, (e) => classify(e, c));
  const count = Object.fromEntries(Object.entries(r.count).map(([x, by]) => [x, Object.values(by).reduce((s, v) => s + v, 0)]).filter(([, v]) => v));
  assert.deepEqual(count, { 'left out by the price rule': 1, 'self-liquidation': 1, 'crash period': 1, 'older than 30 days': 1, 'delay under L': 1, 'under the ceiling': 2 });
  assert.equal(r.total, 7);
  assert.throws(() => reconcile(l, CLASSES, () => 'something else'));
});

test('a group over the ceiling without a simulation is NOT CHECKED and cannot be a GO', () => {
  const l = Array.from({ length: 4 }, () => event({ bonusUsd: 5000 }));
  const c = ceiling(l);
  assert.equal(classify(l[0], c), 'NOT CHECKED');
  const v = verdict(c, l);
  assert.deepEqual([v.verdict, v.notChecked, v.a], ['NO-GO', 4, 0]);
});

test('GO needs a, b and c each over 300 after the largest event is gone, and nothing NOT CHECKED', () => {
  const l = [event({ bonusUsd: 5000 }), event({ bonusUsd: 5000 }), event({ bonusUsd: 5000, time: '2026-12-10T00:00:00Z' })];
  const c = ceiling(l);
  const sim = (usd) => (id) => ({ class: 'profitable', netUsd: usd[l.findIndex((e) => e.id === id)] });
  assert.equal(verdict(c, l, sim([900, 800, 700])).verdict, 'GO');
  assert.equal(verdict(c, l, sim([900, 800, 300])).verdict, 'NO-GO');
  // Here the largest one is the only event of December, so nothing is left for c.
  const december = verdict(c, l, sim([900, 800, 950]));
  assert.deepEqual([december.verdict, december.b, december.c], ['NO-GO', 1700, 0]);
  const one = sim([900, 800, 700]);
  assert.equal(verdict(c, l, (id) => (id === l[0].id ? { class: 'NOT CHECKED', netUsd: 0 } : one(id))).verdict, 'NO-GO');
});

test('weeks start on Monday, and borrows without a source are null and not zero', () => {
  const ts = Date.parse('2026-11-04T12:00:00Z') / 1000;
  assert.equal(weekOf(ts), '2026-11-02');
  assert.deepEqual(weeks([{ ts }, { ts }], null, () => false), { '2026-11-02': { created: 2, borrowedOver10k: null, liquidated: 0 } });
  assert.deepEqual(weeks([{ ts, x: 1 }, { ts }], (m) => m.x === 1, (m) => !m.x), { '2026-11-02': { created: 2, borrowedOver10k: 1, liquidated: 1 } });
});

test('the bytes of an event are its topics and its data, and a request on the Free plan covers 10 blocks', () => {
  const log = { topics: [`0x${'1'.repeat(64)}`, `0x${'2'.repeat(64)}`], data: `0x${'3'.repeat(320)}` };
  assert.equal(encodedBytes(log), 64 + 160);
  assert.ok(messageBytes(log) > 2 * encodedBytes(log));
  assert.deepEqual([10, 11, 7200].map(requestsFor), [1, 2, 720]);
});
