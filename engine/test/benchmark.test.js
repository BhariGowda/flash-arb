import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { parse, row, tables, targets } from '../tools/benchmark.js';
import { make, variants } from '../tools/variants.js';

const url = (p) => new URL(p, import.meta.url);
const file = JSON.parse(readFileSync(url('../benchmarks.json'), 'utf8'));

test('the test-only copies are what the script makes of the engine today', () => {
  const source = readFileSync(url('../../src/engine/FlashEngine.sol'), 'utf8');
  const dir = url('../../test/engine/bench/variants/');
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(variants).map((n) => `${n}.sol`).sort());
  for (const n of Object.keys(variants)) assert.equal(readFileSync(new URL(`${n}.sol`, dir), 'utf8'), make(source, n), n);
});

test('a copy is refused when the engine no longer has the line', () => {
  assert.throws(() => make('contract FlashEngine is', 'NoSenderBalance'), /missing/);
});

test('reads the lines of the benchmark and refuses numbers that do not add up', () => {
  const r = parse(['BENCH gap-a direct 100 7 0 0x', 'something else', 'BENCH gap-a v4 FlashEngine 250 50 200 0x6146']);
  assert.deepEqual(r.direct['gap-a'], { gas: 100, refundOfItsTransaction: 7 });
  assert.equal(r.runs['gap-a v4 FlashEngine'].calldataBytes, 2);
  assert.throws(() => parse(['BENCH gap-a v4 FlashEngine 250 50 201 0x']), /add up/);
});

test('overhead is the total minus the swaps, on both sides of the refund', () => {
  const x = row({ beforeRefund: 250, refund: 50, afterRefund: 200, calldataBytes: 9 }, { gas: 100, refundOfItsTransaction: 7 });
  assert.equal(x.overhead, 150);
  assert.equal(x.overheadAfterRefund, 107);
});

test('a target is met at its exact value and missed just above', () => {
  const r = (v) => ({ overhead: v, overheadAfterRefund: v, beforeRefund: v, afterRefund: v, calldataBytes: v });
  assert.equal(targets(r(50), r(100)).overhead.met, true);
  assert.equal(targets(r(50.01), r(100)).overhead.met, false);
  assert.equal(targets(r(80), r(100)).total.met, true);
  assert.equal(targets(r(80.01), r(100)).total.met, false);
  assert.equal(targets(r(35), r(100)).calldata.met, true);
});

test('the numbers in the file fit each other', () => {
  const { rows, againstFlashArb, againstAbiExecutor } = file.threeExecutors;
  assert.deepEqual(targets(rows.FlashEngine, rows.FlashArb), againstFlashArb);
  assert.deepEqual(targets(rows.FlashEngine, rows.AbiExecutor), againstAbiExecutor);
  const all = [...Object.values(rows), ...Object.values(file.loanSources).flatMap(Object.values)];
  assert.equal(all.length, 11);
  for (const r of all) {
    assert.equal(r.beforeRefund - r.refund, r.afterRefund);
    assert.equal(r.beforeRefund - r.direct, r.overhead);
    assert.ok(r.refund <= Math.floor(r.beforeRefund / 5), 'a refund is at most a fifth');
  }
  assert.deepEqual(file.loanSources['gap-c'].morpho, rows.FlashEngine, 'the same trade in two tests gives the same gas');
  for (const [name, d] of Object.entries(file.dollars)) {
    const gross = (n) => Number(JSON.parse(readFileSync(url(`../fork-records/${n}.json`), 'utf8')).expected.gross) / 1e6;
    assert.equal(d.grossUsd, gross(name));
    assert.equal(d.grossNextBlockUsd, gross(`${name}-next`));
  }
});

test('every piece of Yul that is left saves at least 100 gas in every trade', () => {
  for (const v of Object.values(file.yulSaves)) for (const g of Object.values(v.gas)) assert.ok(g.beforeRefund >= 100 && g.afterRefund >= 100);
});

test('the README shows the tables of the file', () => {
  const readme = readFileSync(url('../README.md'), 'utf8');
  for (const t of tables(file).split('\n\n')) assert.ok(readme.includes(t), t.split('\n')[0]);
});
