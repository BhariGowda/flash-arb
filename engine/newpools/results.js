// Stage 4. Gives every pool its class, applies the rule on shared liquidity and writes the verdict.
//
//   node engine/newpools/results.js robinhood      # needs the meter only for groups and base fees that were not read yet. Writes results-<chain>.json
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { groups, isCalm, month, usedUp } from './calc.js';
import { CHAINS } from './chains.js';
import { classify } from './classify.js';
import { ask, DIR, hex, spent } from './rpc.js';
import { results } from './run.js';
import { screen } from './screen.js';

const revive = (l) => l.map((t) => ({ legs: t.legs, amountIn: BigInt(t.amountIn) }));

/// Trades against older pools, for the rule on what they held. Only the quote tokens that a pool pays out are counted, they are what a sale wins.
async function main(chain) {
  const c = CHAINS[chain], { pools, links, count } = candidates(chain);
  const by = new Map(results(chain, 'L').map((r) => [r.id, r]));
  const baseFee = async (r) => (chain === 'base' && r?.trades?.length ? BigInt((await ask('eth_getBlockByNumber', [hex(r.block), false], chain)).baseFeePerGas) : undefined);
  const rows = [];
  for (const p of pools) { const r = by.get(p.id); rows.push({ p, r, k: classify(chain, r, { baseFee: await baseFee(r) }) }); }
  // Pools that share an older pool and lie close together run in time order on the same changing state.
  const paid = rows.filter((x) => x.k.cls === 'PROFITABLE').map((x) => ({ ...x, id: x.p.id, chain, at: x.r.block, order: x.p.first.l, older: [...new Set(x.r.trades.map((t) => t.old))] }));
  const FILE = join(DIR, 'screen', `${chain}-shared.jsonl`);
  const kept = new Map(existsSync(FILE) ? readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => { const x = JSON.parse(l); return [x.key, x.r]; }) : []);
  for (const g of groups(paid)) {
    const done = [];
    for (const x of g) {
      if (done.length) {
        const key = `${x.id}|${done.map((d) => d.id).join()}`;
        if (!kept.has(key)) {
          const olds = x.p.older.filter((o) => x.r.olds.some((y) => y.pool === o.pool));
          const r = await screen(chain, c, chain, x.p, olds, links.filter((l) => l.block < x.r.block), x.r.block, { before: done.flatMap((d) => revive(d.now.trades)) });
          kept.set(key, r);
          appendFileSync(FILE, `${JSON.stringify({ key, r })}\n`);
        }
        x.now = { ...x.r, ...kept.get(key) };
      } else x.now = x.r;
      const k = classify(chain, x.now, { baseFee: await baseFee(x.now) });
      const row = rows.find((y) => y.p.id === x.id);
      row.shared = k;
      if (k.cls === 'PROFITABLE') done.push(x);
    }
  }
  const trades = paid.filter((x) => rows.find((y) => y.p.id === x.id).shared.cls === 'PROFITABLE').flatMap((x) => x.now.trades.map((t) => ({ id: x.id, ts: x.p.first.t, pool: t.old, token: 'quote', amount: t.inUsd + t.usd, held: x.now.olds.find((o) => o.pool === t.old)?.heldUsd ?? Infinity })));
  const over = usedUp(trades);
  const out = rows.map(({ p, r, k, shared }) => {
    let s = shared ?? k;
    if (over.has(p.id)) s = { eligible: true, cls: 'UNKNOWN', net: 0, bound: k.bound, why: 'our own trades used up an older pool within 24 hours' };
    return { id: p.id, chain, ts: p.first.t, block: p.first.b, tx: p.first.x, fee: p.fee, quote: p.quote, other: p.other, depositUsd: p.deposit.quoteUsd, calm: isCalm(p.first.t), month: month(p.first.t), alone: k, ...s, trades: (r?.trades ?? []).map((t) => ({ old: t.old, way: t.way, inUsd: t.inUsd, usd: t.usd })) };
  });
  const text = JSON.stringify({ chain, notCandidates: count, sha256OfCalls: createHash('sha256').update(JSON.stringify([...by.values()].sort((x, y) => (x.id < y.id ? -1 : 1)))).digest('hex'), pools: out });
  writeFileSync(new URL(`results-${chain}.json`, import.meta.url), `${text}\n`);
  const t = {};
  for (const x of out) { const n = x.eligible ? x.cls : x.reason; t[n] ??= { pools: 0, net: 0, bounds: 0, without: 0 }; t[n].pools++; t[n].net += x.net ?? 0; t[n].bounds += x.bound ?? 0; if (x.bound == null) t[n].without++; }
  console.log(JSON.stringify(t, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('4', `shared liquidity and gas on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
