// node --test test/unwind/gate.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, GATE, ceiling, counted, earlyClass, numbers, reconcile, verdict } from '../../engine/unwind/gate.js';
import { blocksToReplay, competing, merge, overdrawn } from '../../engine/unwind/merge.js';
import { classify, classifyAll } from '../../engine/unwind/classify.js';

let n = 0;
const ev = (time, netUsd, cls = 'profitable') => ({ id: `e${String(n++).padStart(4, '0')}`, time: `${time}T00:00:00Z`, class: cls, netUsd });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
/// The largest event, which is always removed, and events that bring a, b and c to the given values.
const month = (nov, dec) => [ev('2026-11-10', 1e6), ev('2026-11-11', nov), ev('2026-12-15', dec)];

test('the gate is the one of the task', () => {
  assert.deepEqual(GATE, { usdAMonth: 300, waitBlocks: { Ethereum: 1, Base: 3, 'Robinhood Chain': 5 } });
});

test('exactly 300 dollars is not over 300 dollars', () => {
  const at = verdict(month(300, 300));
  near(at.b, 300); near(at.c, 300);
  assert.equal(at.verdict, 'NO-GO');
  assert.deepEqual(at.over, { a: true, b: false, c: false }); // a is 600 / 57 x 30 = 315.79
  assert.equal(verdict(month(300.01, 300.01)).verdict, 'GO');
  const a = verdict([ev('2026-11-10', 1e6), ev('2026-11-11', 285), ev('2026-12-15', 285)]);
  near(a.a, 300);
  assert.equal(a.over.a, false);
});

test('a alone, or one month alone, is not enough', () => {
  const onlyA = verdict([ev('2026-11-10', 1e6), ev('2026-10-31', 2000), ev('2026-11-11', 100), ev('2026-12-15', 100)]);
  assert.deepEqual(onlyA.over, { a: true, b: false, c: false });
  assert.equal(onlyA.verdict, 'NO-GO');
  const onlyNovember = verdict(month(5000, 10));
  assert.deepEqual(onlyNovember.over, { a: true, b: true, c: false });
  assert.equal(onlyNovember.verdict, 'NO-GO');
  const onlyDecember = verdict(month(10, 5000));
  assert.deepEqual(onlyDecember.over, { a: true, b: false, c: true });
  assert.equal(onlyDecember.verdict, 'NO-GO');
  assert.deepEqual(verdict(month(301, 1)).over, { a: false, b: true, c: false });
});

test('one calm event that was not checked blocks GO', () => {
  const good = month(5000, 5000);
  assert.equal(verdict(good).verdict, 'GO');
  const v = verdict([...good, ev('2026-12-20', 0, 'NOT CHECKED')]);
  assert.equal(v.verdict, 'NO-GO');
  assert.deepEqual(v.why, ['1 calm events were not checked']);
  assert.equal(verdict([...good, ev('2026-12-20', 0, 'UNKNOWN')]).verdict, 'GO');
  assert.equal(verdict([...good, ev('2026-12-20', 0, 'something else')]).verdict, 'NO-GO');
});

test('the largest event is removed once, for all three numbers', () => {
  const r = numbers([ev('2026-11-10', 900), ev('2026-11-11', 400), ev('2026-12-15', 800)]);
  assert.equal(r.removedUsd, 900);
  near(r.a, (1200 / 57) * 30); near(r.b, 400); near(r.c, 800);
  assert.equal(numbers([ev('2026-11-10', 900)]).a, 0);
  assert.equal(numbers([]).removed, null);
});

test('without the best remaining minute', () => {
  const r = numbers([ev('2026-11-10', 900), ev('2026-11-11', 300), ev('2026-11-11', 300), ev('2026-12-15', 400)], { alsoBestMinute: true });
  assert.equal(r.removedMinute, '2026-11-11T00:00');
  near(r.b, 0); near(r.c, 400);
});

test('only profitable events count, losses and UNKNOWN add nothing', () => {
  assert.equal(counted({ class: 'not profitable', netUsd: -50 }), 0);
  assert.equal(counted({ class: 'UNKNOWN', netUsd: 50 }), 0);
  assert.equal(counted({ class: 'merged', netUsd: 50 }), 0);
  assert.equal(counted({ class: 'profitable', netUsd: 50 }), 50);
});

const A = (netUsd) => ({ ok: true, netUsd });
const failed = { ok: false, why: 'the sale brought less than the repayment' };
const paid = { unknown: null };

test('a failed path A stays a failure, whatever path B did', () => {
  const r = classify({ payment: paid, gate: { A: failed, B: A(5000) } });
  assert.equal(r.class, 'not profitable');
  assert.equal(r.netUsd, 0);
  assert.equal(classify({ payment: { unknown: 'no list' }, gate: { A: A(10), B: A(5000) } }).class, 'UNKNOWN');
  assert.equal(classify({ payment: paid, gate: { B: A(5000) } }).class, 'NOT CHECKED');
});

test('classes of a single event', () => {
  assert.deepEqual(classify({ payment: paid, gate: { A: A(12) } }), { class: 'profitable', netUsd: 12, reason: null });
  assert.equal(classify({ payment: paid, gate: { A: A(0) } }).class, 'not profitable');
  assert.equal(classify({ payment: paid, gate: null }).class, 'NOT CHECKED');
  assert.equal(classify({ payment: undefined, gate: { A: A(12) } }).class, 'profitable');
  assert.equal(classify({ payment: paid, gate: { A: A(12) }, after: A(5) }).netUsd, 5);
  assert.equal(classify({ payment: paid, gate: { A: A(12) }, after: failed }).class, 'not profitable');
  assert.equal(classify({ payment: paid, gate: { A: A(12) }, after: { ok: false, why: 'position is healthy' } }).class, 'UNKNOWN');
  assert.equal(classify({ payment: paid, gate: { A: A(12) }, overdrawn: true }).class, 'UNKNOWN');
});

const raw = (id, block, seized, over = {}) => ({ id, block, txIndex: 0, logIndex: 0, market: 'm', borrower: '0xAa', seized: BigInt(seized), delay: 100, ...over });

test('a merge group counts once', () => {
  const list = [raw('a', 1000, 10), raw('b', 1005, 40), raw('c', 1010, 20, { borrower: '0xaA' }), raw('d', 1010, 20, { borrower: '0xbb' })];
  const groups = merge(list, () => 100n);
  assert.deepEqual(groups.map((g) => [g.canonical, g.members]), [['b', ['a', 'b', 'c']], ['d', ['d']]]);
  const events = list.map((e) => ({ id: e.id, seconds: e.block * 12, payment: paid, gate: { A: A(500) }, exit: { name: 'x', paid: 1, held: 100 } }));
  const c = classifyAll(events, groups, []);
  assert.deepEqual([...c].map(([id, x]) => [id, x.class, x.netUsd, x.canonical]), [['a', 'merged', 0, 'b'], ['b', 'profitable', 500, undefined], ['c', 'merged', 0, 'b'], ['d', 'profitable', 500, undefined]]);
  assert.equal([...c.values()].reduce((s, x) => s + counted(x), 0), 1000);
  assert.equal([...classifyAll(events, groups, [], { merging: false }).values()].reduce((s, x) => s + counted(x), 0), 2000);
});

test('no merge when the collateral was not there yet or the position was healthy in between', () => {
  assert.equal(merge([raw('a', 1000, 60), raw('b', 1005, 50)], () => 100n).length, 2);
  assert.equal(merge([raw('a', 1000, 10), raw('b', 1005, 10, { delay: 3 })], () => 100n).length, 2);
  assert.equal(merge([raw('a', 1000, 10), raw('b', 1000, 10, { market: 'other' })], () => 100n).length, 2);
});

test('competing events share one state, in time order', () => {
  const l = [raw('b', 1009, 1, { borrower: '0xb' }), raw('a', 1000, 1), raw('c', 1019, 1, { borrower: '0xc' }), raw('d', 1030, 1, { borrower: '0xd' })];
  assert.deepEqual(competing(l, 10).map((g) => g.map((e) => e.id)), [['a', 'b', 'c']]);
  const events = l.map((e) => ({ id: e.id, seconds: e.block * 12, payment: paid, gate: { A: A(50) }, exit: { name: 'x', paid: 1, held: 100 } }));
  const c = classifyAll(events, l.map((e) => ({ canonical: e.id, members: [e.id] })), [{ order: [{ id: 'a', ...A(50) }, { id: 'b', ...A(20) }, { id: 'c', ...failed }] }]);
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => c.get(id).netUsd), [50, 20, 0, 50]);
});

test('sales beyond what an exit held within 24 hours are UNKNOWN', () => {
  const sale = (id, hours, paid_, exit = 'x') => ({ id, time: hours * 3600, exit, paid: paid_, held: 100 });
  assert.deepEqual([...overdrawn([sale('a', 0, 60), sale('b', 5, 30), sale('c', 10, 30), sale('d', 30, 60), sale('e', 10, 90, 'y')])], ['c']);
});

test('which blocks are replayed', () => {
  assert.deepEqual(blocksToReplay(1000, 100).map((b) => 1000 - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 40, 80, 100]);
  assert.deepEqual(blocksToReplay(1000, 10).map((b) => 1000 - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(blocksToReplay(1000, 20).map((b) => 1000 - b).slice(-2), [10, 20]);
});

const row = (o = {}) => ({ chain: 'Ethereum', tx: '0x1', log_index: '1', calm: 'yes', delay_blocks: '5', quote_profit_usd: '', collateral: 'X', collateral_address: '0xA', loan: 'USDC', bonus_usd: '10', ...o });

test('the early classes are tested in the fixed order', () => {
  assert.equal(earlyClass(row({ calm: 'no', delay_blocks: '0', quote_profit_usd: '1' })), 'crash period');
  assert.equal(earlyClass(row({ delay_blocks: '0', quote_profit_usd: '1' })), 'delay under 1 block');
  assert.equal(earlyClass(row({ delay_blocks: '', quote_profit_usd: '1' })), 'delay unknown');
  assert.equal(earlyClass(row({ quote_profit_usd: '-1' })), 'has a quote');
  assert.equal(earlyClass(row()), null);
});

test('every input event ends in exactly one class', () => {
  const rows = [row({ calm: 'no' }), row({ delay_blocks: '0' }), row({ tx: '0x2' }), row({ tx: '0x3', chain: 'Base' })];
  const r = reconcile(rows, (x) => (x.tx === '0x2' ? 'merged' : 'collateral dropped in Stage 1'));
  assert.equal(r.total, 4);
  assert.deepEqual(r.count.merged, { Ethereum: 1 });
  assert.deepEqual(r.count['collateral dropped in Stage 1'], { Base: 1 });
  assert.throws(() => reconcile(rows, () => 'no such class'));
  assert.equal(CLASSES.length, 11);
});

test('the ceiling takes the largest event out and never drops two unknown bonuses', () => {
  const rows = [row({ bonus_usd: '1000' }), row({ bonus_usd: '570' }), row({ collateral_address: '0xB', bonus_usd: '' }), row({ collateral_address: '0xB', bonus_usd: '' }), row({ collateral_address: '0xC', bonus_usd: '' })];
  const [b] = ceiling(rows).filter((c) => c.address === '0xB');
  const [a] = ceiling(rows).filter((c) => c.address === '0xA');
  const [c] = ceiling(rows).filter((x) => x.address === '0xC');
  near(a.monthWithoutLargestUsd, 300);
  assert.equal(a.kept, false);
  assert.equal(b.kept, true);
  assert.equal(c.kept, false);
});
