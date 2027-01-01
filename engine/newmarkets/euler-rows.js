// Stage 2. Puts together what was read about Euler: age, dollars, price rule, owner and operator of every liquidation. Asks no node.
// Prices are the hourly ones of the published studies, priceSeries() in scanner/liq/study.js, and the main stablecoin counts as one dollar like there.
//
//   node engine/newmarkets/euler-rows.js      # writes engine/newmarkets/euler-rows.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chains } from '../../scanner/core.js';
import { operators } from '../../scanner/liq/math.js';
import { ageDays } from './calc.js';
import { CHAINS, WINDOW } from './chains.js';
import { DIR } from './rpc.js';

process.env.LIQ_DIR = join(DIR, 'liq');
mkdirSync(process.env.LIQ_DIR, { recursive: true });
const { priceSeries } = await import('../../scanner/liq/study.js');
const here = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const trust = here('trust.json'), published = here('operators.json');

/// Euler gives every owner 256 accounts that differ only in the last byte. So accounts with the same first 19 bytes belong to one owner.
const sameOwner = (a, b) => !!a && !!b && a.slice(0, 40) === b.slice(0, 40);
const ownerOf = (x) => (sameOwner(x.liquidator, x.from) ? x.from : sameOwner(x.liquidator, x.to) ? x.to : x.liquidator);

const out = {};
for (const chain of ['ethereum', 'base']) {
  const c = CHAINS[chain];
  const e = here(`euler-${chain}.json`);
  const vaults = new Map(e.vaults.map((v) => [v.address, v]));
  const own = e.events.map((x) => ({ liquidator: ownerOf(x), from: x.from, to: x.to }));
  // First the published rule for senders, then whoever the published studies already knew as one operator.
  const first = operators(own);
  const up = new Map();
  const root = (a) => { while (up.has(a)) a = up.get(a); return a; };
  let joined = 0;
  for (const g of published[chain].groups) { const mine = g.filter((a) => first.has(a)).map((a) => first.get(a)); for (const b of mine.slice(1)) { const [p, q] = [root(mine[0]), root(b)]; if (p !== q) { up.set(q, p); joined++; } } }
  const knownBefore = new Set(published[chain].groups.flat());
  const usdOf = new Map();
  for (const a of new Set(e.events.map((x) => vaults.get(x.vault).asset))) usdOf.set(a, a === chains[chain].tokens[chains[chain].stable].toLowerCase() ? () => 1 : await priceSeries(`${chain}:${a}`));
  const rows = e.events.map((x, i) => {
    const v = vaults.get(x.vault);
    const price = usdOf.get(v.asset)(x.ts);
    const repaidUsd = price === null ? null : (Number(x.repay) / 10 ** e.token[v.asset].decimals) * price;
    const ratio = x.value && BigInt(x.value.repaid) > 0n ? Number(x.value.seized) / Number(x.value.repaid) : null;
    const coll = vaults.get(x.collateral);
    const time = new Date(x.ts * 1000).toISOString().replace('.000Z', 'Z');
    const opened = x.seen.find((s) => s.block === x.block - x.delay);
    return {
      id: x.id, chain: c.name, time, ts: x.ts, block: x.block, txIndex: x.txIndex, logIndex: x.logIndex, tx: x.tx, market: x.vault, symbol: v.symbol, borrower: x.violator, collateral: x.collateral, liquidator: own[i].liquidator, account: x.liquidator, from: x.from, to: x.to,
      operator: root(first.get(own[i].liquidator)), seized: x.yielded, wait: c.wait, calm: !WINDOW.crash.includes(time.slice(0, 10)),
      // For a vault whose creation was not read, the age is the one of the next younger vault in the factory's list. It is at least this old.
      age: +ageDays(x.ts, (v.created ?? v.createdBefore).ts).toFixed(3), ageIsMinimum: !v.created, collateralAge: coll?.created ? +ageDays(x.ts, coll.created.ts).toFixed(3) : null,
      delay: x.delay, delayIsMinimum: x.capped, healthWhenOpened: opened?.health ?? null, healthBefore: x.seen.find((s) => s.block === x.block - 1)?.health ?? null,
      repaidUsd, bonusUsd: repaidUsd === null || ratio === null ? null : repaidUsd * (ratio - 1), bonusShare: ratio === null ? null : ratio - 1,
      excluded: trust[chain].pairs[`${x.vault}|${x.collateral}`].excluded, self: sameOwner(x.violator, own[i].liquidator) || sameOwner(x.violator, x.from),
    };
  });
  const people = [...new Set(own.map((x) => x.liquidator))];
  out[chain] = { events: rows, owners: people.length, operators: new Set(rows.map((r) => r.operator)).size, joinedByPublishedGroups: joined, ownersInPublishedGroups: people.filter((a) => knownBefore.has(a)).length };
  const sum = (l, k) => l.reduce((s, r) => s + (r[k] ?? 0), 0);
  console.log(chain, JSON.stringify({ ...out[chain], events: rows.length, out: rows.filter((r) => r.excluded).length, self: rows.filter((r) => r.self).length, noUsd: rows.filter((r) => r.repaidUsd === null).length, repaid: sum(rows, 'repaidUsd').toFixed(0), bonus: sum(rows, 'bonusUsd').toFixed(0), minAge: Math.min(...rows.map((r) => r.age)), minimumOnly: rows.filter((r) => r.ageIsMinimum).length }));
}
writeFileSync(new URL('euler-rows.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
