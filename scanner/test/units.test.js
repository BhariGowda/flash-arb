import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { Budget, chooseDrops } from '../budget.js';
import { applyEvent, decode, TOPICS } from '../events.js';
import { bucket, byTx, GapTracker, histogram, LogBuffer, median, mergeGaps, reachable, topGaps, unsized } from '../gaps.js';
import { rates, stableOut } from '../math.js';
import { nyseSession } from '../session.js';

// One real log of each kind, taken from Base.
const real = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url)));
const word = (log, i) => BigInt(`0x${log.data.slice(2 + 64 * i, 66 + 64 * i)}`);

test('topics are the ones seen on chain', () => {
  assert.equal(TOPICS.v2, '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1');
  assert.equal(TOPICS.aero, '0xcf2aa50876cdfbb541206f89af0ee78d44a2abf8d328e37fa4917f982149848a');
  assert.equal(TOPICS.v3, '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67');
  assert.equal(TOPICS.cake, '0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83');
  assert.equal(TOPICS.v4, '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f');
});

for (const kind of ['v2', 'aero']) test(`decodes a real ${kind} Sync`, () => {
  const ev = decode(real[kind]);
  assert.deepEqual(ev, { kind, pool: real[kind].address, reserves: [word(real[kind], 0), word(real[kind], 1)] });
});
for (const kind of ['v3', 'cake', 'v4']) test(`decodes a real ${kind} Swap`, () => {
  const ev = decode(real[kind]);
  assert.equal(ev.kind, kind);
  assert.equal(ev.sqrt, word(real[kind], 2));
  assert.equal(ev.pool, kind === 'v4' ? real.v4.topics[1] : real[kind].address);
});
test('other events are ignored', () => assert.equal(decode({ ...real.v2, topics: ['0x1234'] }), null));

test('an event sets the pool rate in both token orders', () => {
  const ev = { reserves: [1000n, 4000n] };
  const pool = { venue: { type: 'v2' }, feePpm: 3000, loanIs0: true };
  applyEvent(pool, {}, ev);
  assert.deepEqual(pool.rate, rates(4, 3000));
  pool.loanIs0 = false;
  applyEvent(pool, {}, ev);
  assert.deepEqual(pool.rate, rates(0.25, 3000));
  const v4 = { venue: { type: 'v4' }, protocolFee: 0, lpFee: 500, loanIs0: true };
  applyEvent(v4, {}, { sqrt: 2n ** 97n });
  assert.deepEqual(v4.rate, rates(4, 500));
});

test('stableOut equals getAmountOut of real Aerodrome pools', () => {
  for (const [a, ri, ro, di, dout, fee, out] of [
    ['26466', '2646622832', '2344990510265793709019', 6, 18, 500, '26441325611586038'],
    ['264662283', '2646622832', '2344990510265793709019', 6, 18, 500, '263594015576617726430'],
    ['82761', '8276111067', '1755769932491758590', 6, 18, 500, '52645874477325'],
    ['2474', '247474226', '220523589609041381395', 6, 18, 500, '2472055360109410'],
  ]) assert.equal(stableOut(BigInt(a), BigInt(ri), BigInt(ro), di, dout, fee), BigInt(out));
});

const log = (block, logIndex, tx = `t${block}`, extra = {}) => ({ blockNumber: `0x${block.toString(16)}`, blockHash: `h${block}`, logIndex: `0x${logIndex.toString(16)}`, transactionHash: tx, ...extra });

test('logs come out in block and index order, whatever order they arrive in', () => {
  const b = new LogBuffer(50);
  for (const l of [log(12, 0), log(11, 9), log(11, 10), log(11, 2)]) assert.equal(b.add(l, 0), 'ok');
  assert.deepEqual(b.take(10), [], 'still waiting');
  assert.deepEqual(b.take(50).map((x) => [x.block, x.logs.map((l) => Number(l.logIndex))]), [[11, [2, 9, 10]], [12, [0]]]);
  assert.equal(b.add(log(11, 3), 60), 'late');
});
test('a newer block waits for an older one that is still filling', () => {
  const b = new LogBuffer(50);
  b.add(log(12, 0), 0);
  b.add(log(11, 0), 40);
  assert.deepEqual(b.take(60), []);
  assert.equal(b.take(90).length, 2);
});
test('removed logs cancel out while buffered and are reported afterwards', () => {
  const b = new LogBuffer(0);
  b.add(log(5, 1), 0);
  b.add(log(5, 1), 0); // sent twice
  b.add(log(5, 1, 't5', { removed: true }), 0);
  assert.deepEqual(b.take(1), []);
  b.add(log(6, 0), 0);
  b.take(1);
  assert.equal(b.add(log(6, 0, 't6', { removed: true }), 2), 'removed');
});
test('logs the snapshot covers are skipped', () => {
  const b = new LogBuffer(0);
  for (const n of [7, 8, 9]) b.add(log(n, 0), 0);
  b.skipTo(8);
  assert.deepEqual(b.take(1).map((x) => x.block), [9]);
});
test('logs are grouped by transaction', () => {
  assert.deepEqual(byTx([log(1, 0, 'a'), log(1, 1, 'a'), log(1, 2, 'b')]).map((x) => [x.tx, x.logs.length]), [['a', 2], ['b', 1]]);
});

const pair = () => {
  const mk = (label, mid) => ({ label, rate: rates(mid, 0) });
  return { loan: { sym: 'L' }, token: { sym: 'T' }, pools: [mk('a', 1), mk('b', 1)] };
};
test('a gap lives from its opening block to its closing block', () => {
  const p = pair(), t = new GapTracker();
  t.seed([p]);
  p.pools[0].rate = rates(1.1, 0);
  const { opened: [g] } = t.update(p, 100, 'open');
  assert.equal(g.key, 'L>T|a>b');
  p.pools[1].rate = rates(1.05, 0);
  assert.deepEqual(t.update(p, 104, 'mid'), { opened: [], closed: [] });
  p.pools[1].rate = rates(1.1, 0);
  const { closed } = t.update(p, 107, 'close');
  assert.deepEqual([closed[0].lifetimeBlocks, closed[0].openTx, closed[0].closeTx], [7, 'open', 'close']);
});
test('a gap that was there before the snapshot is not measured', () => {
  const p = pair(), t = new GapTracker();
  p.pools[0].rate = rates(1.1, 0);
  t.seed([p]);
  assert.deepEqual(t.update(p, 5, 'x').opened, []);
  p.pools[0].rate = rates(1, 0);
  assert.deepEqual(t.update(p, 6, 'y').closed, []);
  p.pools[0].rate = rates(1.1, 0);
  assert.equal(t.update(p, 7, 'z').opened.length, 1);
  assert.equal(t.seed([p]).length, 1, 'a new snapshot throws the open gap away');
});
test('a fee change alone never counts as an opening or closing', () => {
  const p = pair(), t = new GapTracker();
  t.seed([p]);
  p.pools[0].rate = rates(1.1, 0);
  t.update(p, 5, 'x');
  p.pools[0].rate = rates(1.1, 900_000);
  assert.equal(t.reseed(p).length, 1);
  p.pools[0].rate = rates(1.1, 0);
  t.reseed(p);
  assert.equal(t.open().length, 0);
});

const gap = (o) => ({ chain: 'base', openBlock: 1, token: '0xAA', lifetimeBlocks: 10, reactionBlocks: 3, netUsd: 1, ...o });
test('gaps that share a block and a token count once', () => {
  const m = mergeGaps([gap(), gap({ netUsd: 5, lifetimeBlocks: 2 }), gap({ token: '0xaa', netUsd: 3 }), gap({ token: '0xBB' }), gap({ openBlock: 2 }), gap({ chain: 'robinhood' })]);
  assert.equal(m.length, 4);
  assert.deepEqual([m[0].routes, m[0].netUsd, m[0].reachableNet], [3, 5, 3]);
});
test('the route in a row is not called reachable because another route of the same gap was', () => {
  const [row] = topGaps(mergeGaps([gap({ route: 'best', netUsd: 22.543, lifetimeBlocks: 1, reactionBlocks: 5 }), gap({ route: 'other', netUsd: 0.551, lifetimeBlocks: 95, reactionBlocks: 4 })]));
  assert.deepEqual([row.route, row.reachable, row['reachable $, any route']], ['best', false, 0.551]);
  assert.equal(topGaps(mergeGaps([gap()]))[0].reachable, true);
  assert.equal(topGaps(mergeGaps([gap({ netUsd: -1 })])).length, 0);
});
test('reachable needs one more block than the reaction', () => {
  assert.equal(reachable(gap({ lifetimeBlocks: 4 })), false);
  assert.equal(reachable(gap({ lifetimeBlocks: 5 })), true);
  assert.equal(reachable(gap({ netUsd: -1 })), false);
  assert.equal(reachable(gap({ reactionBlocks: undefined })), false);
});
test('unsized gaps are counted by reason, before and after merging', () => {
  const no = (o) => gap({ netUsd: undefined, ...o });
  assert.deepEqual(unsized([
    gap(), no({ skipped: 'rpc error' }), // same gap, and one route has a quote
    no({ openBlock: 2, skipped: 'quoter failed on uni-v3-100' }), no({ openBlock: 2, skipped: 'quoter failed on aero-v' }),
  ]), { 'rpc error': { gaps: 0, routes: 1 }, 'quoter failed': { gaps: 1, routes: 2 } });
});
test('histogram buckets and median', () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 20, 21].map(bucket), ['same block', '1 block', '2 blocks', '3 to 5', '3 to 5', '6 to 20', '6 to 20', 'more than 20']);
  assert.equal(histogram([gap(), gap()])['6 to 20'], 2);
  assert.equal(median([5, undefined, 1, 2]), 2);
  assert.equal(median([]), null);
});

test('budget warns at 80 percent, stops at 100 and starts over the next day', () => {
  let now = Date.UTC(2027, 0, 5, 12), warned = 0, stopped = 0;
  const b = new Budget({ daily: 1000, now: () => now, onWarn: () => warned++, onStop: () => stopped++ });
  b.add('base', 'logs', 799);
  assert.deepEqual([warned, stopped], [0, 0]);
  b.add('base', 'calls', 1);
  b.add('base', 'calls', 199);
  assert.deepEqual([warned, stopped, b.spent], [1, 0, false]);
  b.add('base', 'calls', 26);
  b.add('base', 'calls', 26);
  assert.deepEqual([warned, stopped, b.spent], [1, 1, true]);
  now += 86_400_000;
  b.add('base', 'logs', 1);
  assert.equal(b.used, 1);
});
test('projection leaves the startup cost out', () => {
  let now = 0;
  const b = new Budget({ daily: 1e9, now: () => now });
  b.add('base', 'calls', 5000);
  b.start('base');
  now = 60_000;
  b.add('base', 'logs', 10);
  b.add('base', 'calls', 5);
  assert.deepEqual(b.projected('base'), { logs: 14_400, calls: 7_200, total: 21_600 });
});
test('the busiest pools are dropped, and a pool left alone goes too', () => {
  const x = (pool, p, cost) => ({ pool, pair: p, cost });
  const d = chooseDrops([x('a', 1, 100), x('b', 1, 5), x('c', 2, 10), x('d', 2, 10), x('e', 2, 50)], 30);
  assert.deepEqual(d.map((y) => y.pool), ['a', 'e', 'b']);
  assert.deepEqual(chooseDrops([x('a', 1, 1), x('b', 1, 1)], 30), []);
});

test('NYSE sessions follow New York time, holidays and early closes', () => {
  const at = (s) => nyseSession(Date.parse(s));
  assert.equal(at('2026-12-30T14:29:00Z'), 'extended');
  assert.equal(at('2026-12-30T14:30:00Z'), 'regular');
  assert.equal(at('2026-12-30T21:00:00Z'), 'extended');
  assert.equal(at('2026-12-31T01:00:00Z'), 'closed');
  assert.equal(at('2027-07-06T13:30:00Z'), 'regular', 'summer time');
  assert.equal(at('2027-01-01T16:00:00Z'), 'closed', 'holiday');
  assert.equal(at('2027-01-02T16:00:00Z'), 'closed', 'Saturday');
  assert.equal(at('2026-11-27T18:00:00Z'), 'extended', 'early close');
  assert.equal(at('2026-11-27T22:00:00Z'), 'closed', 'early close');
  assert.equal(at('2029-01-02T16:00:00Z'), 'unknown');
});
