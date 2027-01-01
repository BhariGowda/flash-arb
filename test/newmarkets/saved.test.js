// node --test test/newmarkets/saved.test.js
// The saved results and the study have to fit each other and the published files. Reads files only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ceiling, isNew } from '../../engine/newmarkets/calc.js';
import { CHAINS } from '../../engine/newmarkets/chains.js';
import { eulerRows, morphoRows } from '../../engine/newmarkets/results.js';
import { GATE } from '../../engine/unwind/gate.js';

const text = (f) => readFileSync(new URL(`../../engine/newmarkets/${f}`, import.meta.url), 'utf8');
const here = (f) => JSON.parse(text(f));
const [results, saved, listener, cu, second] = ['results.json', 'verdict.json', 'listener.json', 'cu.json', 'second.json'].map(here);
const study = text('STUDY.md');
const sum = (o) => Object.values(o).reduce((s, by) => s + Object.values(by).reduce((t, v) => t + v, 0), 0);

test('the gate is the one of the published study', () => {
  assert.deepEqual(saved.gate, GATE);
  assert.deepEqual(GATE, { usdAMonth: 300, waitBlocks: { Ethereum: 1, Base: 3, 'Robinhood Chain': 5 } });
  for (const c of Object.values(CHAINS)) assert.equal(c.wait, GATE.waitBlocks[c.name]);
});

test('every event of both inputs is in one class', () => {
  assert.equal(morphoRows({ borrowers: false }).length, 43_592);
  assert.equal(sum(results.morpho.reconciliation.count), 43_592);
  const other = here('euler-ethereum.json').notEuler.length + here('euler-base.json').notEuler.length;
  assert.equal(sum(results.euler.reconciliation.count), eulerRows().length + other);
  assert.equal(new Set(eulerRows().map((e) => e.id)).size, eulerRows().length);
});

test('the ceilings follow from the rows again', () => {
  const c = ceiling(morphoRows({ borrowers: false }));
  assert.deepEqual([c.events, c.monthUsd, c.removed], [results.morpho.all.ceiling.events, results.morpho.all.ceiling.monthUsd, results.morpho.all.ceiling.removed]);
  assert.equal(ceiling(eulerRows().filter((e) => !e.excluded).map((e) => ({ ...e, seized: BigInt(e.seized) }))).events, 0);
  assert.equal(eulerRows().filter((e) => isNew(e.age)).length, 0);
});

test('the discount of Euler explains the bonus: no winner got more than the highest discount allows', () => {
  const vaults = new Map(['euler-ethereum.json', 'euler-base.json'].flatMap((f) => { const x = here(f); return x.vaults.map((v) => [`${x.chain}|${v.address}`, v]); }));
  let compared = 0;
  for (const e of eulerRows()) {
    // Under a cent the whole units of the tokens decide and not the discount.
    if (e.bonusShare === null || !(e.repaidUsd > 0.01)) continue;
    const d = Number(vaults.get(`${e.chain.toLowerCase()}|${e.market}`).maxDiscount) / 10_000;
    assert.ok(e.bonusShare <= 1 / (1 - d) - 1 + 1e-3, `${e.id} ${e.bonusShare} with ${d}`);
    compared++;
  }
  assert.ok(compared > 100);
});

test('what was not read is not shown as zero', () => {
  for (const c of Object.values(results.euler.created)) for (const w of Object.values(c.weeks)) assert.equal(w.borrowedOver10k, null);
  assert.ok(study.includes('NOT CHECKED'));
});

test('the study shows both verdicts and comes from the saved ones', () => {
  for (const [name, g] of Object.entries(saved.groups)) {
    assert.equal(g.verdict, 'NO-GO');
    assert.ok(study.includes(`| ${name} | **${g.verdict}** |`));
    assert.ok(g.ceilingMonthUsd <= GATE.usdAMonth && g.a === 0 && g.b === 0 && g.c === 0 && g.simulated === false);
  }
  const order = ['Input integrity', 'Morpho census', 'Morpho age', 'Morpho winners', 'Euler census', 'Euler age and discount', 'Simulations', 'Listener cost', 'Verdicts', 'Limits'];
  assert.deepEqual([...study.matchAll(/^## (.+)$/gm)].map((m) => m[1]), order);
  assert.doesNotMatch(study, /undefined|NaN|\u2014|\u2013/);
});

test('the listener sums add up', () => {
  const all = Object.values(listener.chains);
  const bytes = all.reduce((s, c) => s + c.morpho.messageBytes + (c.euler?.messageBytes ?? 0), 0);
  assert.ok(Math.abs((bytes / listener.days) * 0.04 - listener.total.deliveredCuPerDay) < 1e-6);
  for (const c of all) assert.equal(c.morpho.encodedEach, 2 * 32 + 5 * 32);
  assert.ok(listener.total.deliveredCuBusiestDays < listener.budgetPerDay);
});

test('the CU counter stayed under its limit, and the stages add up to it', () => {
  const last = Math.max(...cu.map((x) => x.end));
  assert.ok(last <= 500_000);
  assert.equal(saved.cu.stage0 + saved.cu.stage1 + saved.cu.stage2 + saved.cu.stage3, last);
});

test('the explorer and the node agree on everything about Euler on Ethereum', () => {
  for (const k of ['ProxyCreated of the Euler factory', 'Liquidate of Euler, any contract']) { const c = second.checks[k]; assert.ok(c.same === c.node && c.same === c.explorer && !c.onlyNode.length && !c.onlyExplorer.length); }
});
