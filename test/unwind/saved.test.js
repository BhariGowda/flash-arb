// node --test test/unwind/saved.test.js
// The saved results have to agree with each other and with the gate. Reads files only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASSES, GATE, verdict } from '../../engine/unwind/gate.js';
import { blocksToReplay } from '../../engine/unwind/merge.js';
import { explainRepaid, health, incentive } from '../../engine/unwind/morpho.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../../engine/unwind/${f}`, import.meta.url), 'utf8'));
const [results, saved, ceiling, checks] = ['events.json', 'verdict.json', 'ceiling.json', 'checks.json'].map(read);
const all = Object.entries(results.collaterals);
const L = GATE.waitBlocks.Ethereum;

test('the saved verdicts follow from the saved classes', () => {
  for (const [s, c] of all) { const { notDeciding, ...v } = saved.collaterals[s]; assert.deepEqual(JSON.parse(JSON.stringify(verdict(c.events))), v); }
});

test('exactly the events that Stage 1 left open were examined, each once', () => {
  const ids = all.flatMap(([, c]) => c.events.map((e) => e.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), [...ceiling.openEvents].sort());
  for (const [, c] of all) for (const e of c.events) assert.ok(CLASSES.includes(e.class));
});

test('the classes add up to the input', () => {
  const r = saved.reconciliation;
  assert.equal(Object.values(r.count).flatMap((x) => Object.values(x)).reduce((a, b) => a + b, 0), r.total);
  assert.equal(r.total, 43_592);
});

test('a merged event points to one that carries the result and adds nothing', () => {
  for (const [, c] of all) {
    const by = new Map(c.events.map((e) => [e.id, e]));
    for (const e of c.events.filter((x) => x.class === 'merged')) { assert.equal(e.netUsd, 0); assert.notEqual(by.get(e.canonical).class, 'merged'); assert.equal(by.get(e.canonical).borrower, e.borrower); }
  }
});

test('every event was replayed at the block that decides and at all the others that were asked for', () => {
  for (const [, c] of all) for (const e of c.events) {
    const got = new Set(e.replays.map((b) => b.block));
    for (const b of blocksToReplay(e.winnerBlock, e.winnerBlock - e.firstLiquidatableBlock)) assert.ok(got.has(b), `${e.id} ${b}`);
    assert.ok(e.replays.every((b) => /^0x[0-9a-f]{64}$/.test(b.hash)));
  }
});

test('profit is counted after every cost, and path B never decides', () => {
  for (const [, c] of all) for (const e of c.events) {
    const { A, B } = e.replays.find((b) => b.block === e.winnerBlock - L);
    for (const x of [A, B]) if (x.ok) assert.ok(Math.abs(x.leftUsd - x.gasUsd - e.payment.builderUsd - e.payment.priorityFeeUsd - x.netUsd) < 1e-6);
    if (B.ok) assert.ok(BigInt(B.flashLoanRepaid) > 0n && BigInt(B.liquidationRepaid) > 0n);
    if (!A.ok || A.netUsd <= 0) assert.notEqual(e.class, 'profitable');
  }
});

test('five events are explained to the last unit', () => {
  assert.equal(checks.length, 5);
  for (const c of checks) assert.deepEqual([c.seizedDifference, c.repaidDifference], ['0', '0']);
});

test('the sums of Morpho', () => {
  const wad = 10n ** 18n;
  assert.equal(incentive((86n * wad) / 100n), 1043841336116910229n);
  assert.equal(incentive((915n * wad) / 1000n), 1026167265264238070n);
  assert.equal(incentive(wad / 10n), (115n * wad) / 100n);
  const state = { totalBorrowAssets: 1000n * wad, totalBorrowShares: 1000n * wad * 1_000_000n, lltv: (86n * wad) / 100n, price: 10n ** 36n };
  const [bySize] = explainRepaid({ ...state, seized: wad, repaidShares: 0n });
  assert.ok(bySize.repaid > 957_999_999_999_999_999n && bySize.repaid < 958_000_000_000_000_010n);
  assert.ok(health({ ...state, collateral: wad, borrowShares: (87n * wad * 1_000_000n) / 100n }).used > 1);
  assert.ok(health({ ...state, collateral: wad, borrowShares: (85n * wad * 1_000_000n) / 100n }).used < 1);
});
