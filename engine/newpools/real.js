// What really happened: the real transactions that traded a new pool and an older pool of the same token between F and F + 2L, and what they earned.
// This is information only. It changes no class and no number of the gate.
//
//   node --max-old-space-size=4000 engine/newpools/real.js robinhood      # after swaps.js and results.js. Needs the meter. Writes into real.json
//
// The swaps of the new pools in these blocks come first, then the receipt of each of their transactions with the swaps of all V2, V3 and V4 pools in it. The profit of a transaction is what all its swaps together took out of the pools,
// less its gas. A transaction only counts as a round trip when it bought the token in one of the two pools, sold it in the other and no currency was paid
// in on balance. Fees that a hook or a token keeps are not in these events, so the profit is an upper estimate.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { chunks, rows } from './census.js';
import { CHAINS, WINDOW, ZERO } from './chains.js';
import { older } from './older.js';
import { get, SWAP } from './pool-events.js';
import { ask, DIR, hex, spent, viem } from './rpc.js';
import { saved } from './results.js';
import { results } from './run.js';
import { firstSwaps } from './swaps.js';

const V3 = viem.toEventSelector('Swap(address,address,int256,int256,uint160,uint128,int24)'), V2 = viem.toEventSelector('Swap(address,uint256,uint256,uint256,uint256,address)'), AERO = viem.toEventSelector('Swap(address,address,uint256,uint256,uint256,uint256)');
const LIMIT_CU = 300_000;
const KINDS = new Set([SWAP, V3, V2, AERO]);
const word = (d, i) => BigInt(`0x${d.slice(2 + 64 * i, 66 + 64 * i)}`), signed = (d, i) => BigInt.asIntN(256, word(d, i));
/// One swap event as what came out of the pool: { x, l, pool, out0, out1 }. Negative is what was paid in.
export function out(log) {
  const at = { x: log.transactionHash, l: Number(log.logIndex), b: Number(log.blockNumber) }, d = log.data, t = log.topics[0];
  if (t === SWAP) return { ...at, pool: log.topics[1], out0: signed(d, 0), out1: signed(d, 1) }; // V4 counts from the side of the trader
  if (t === V3) return { ...at, pool: log.address.toLowerCase(), out0: -signed(d, 0), out1: -signed(d, 1) };
  return { ...at, pool: log.address.toLowerCase(), out0: word(d, 2) - word(d, 0), out1: word(d, 3) - word(d, 1) };
}
/// What one transaction did. swaps: of out(). key(pool): { c0, c1 } or nothing. p: the new pool. one(currency): ETH and WETH as one.
/// kind: 'one pool' when it did not touch an older pool, 'same direction' for a split order, 'unknown pool', 'not closed' when it paid something in on
/// balance, 'round trip' otherwise, with net: currency -> what came out.
export function judge(swaps, p, key, one) {
  const old = new Set(p.older.map((o) => o.pool)), side = (s) => { const k = key(s.pool); return one(k.c0) === one(p.other) ? s.out0 : s.out1; };
  const mine = swaps.filter((s) => s.pool === p.id), others = swaps.filter((s) => old.has(s.pool));
  if (!mine.length || !others.length) return { kind: 'one pool' };
  const a = mine.reduce((s, x) => s + side(x), 0n), b = others.reduce((s, x) => s + side(x), 0n);
  if (!((a > 0n && b < 0n) || (a < 0n && b > 0n))) return { kind: 'same direction' };
  const net = {};
  for (const s of swaps) { const k = key(s.pool); if (!k) return { kind: 'unknown pool', pool: s.pool }; for (const [c, v] of [[k.c0, s.out0], [k.c1, s.out1]]) net[one(c)] = (net[one(c)] ?? 0n) + v; }
  return { kind: Object.values(net).some((v) => v < 0n) ? 'not closed' : 'round trip', net, buysNew: a > 0n };
}
const fileOf = (chain) => join(DIR, 'scout', `${chain}-real.jsonl`);

async function main(chain) {
  const c = CHAINS[chain], { pools } = candidates(chain), swaps = firstSwaps(chain), have = new Map();
  const span = 2 * c.wait, near = pools.filter((p) => swaps.has(p.id) && swaps.get(p.id).b <= p.first.b + span);
  if (existsSync(fileOf(chain))) for (const l of readFileSync(fileOf(chain), 'utf8').split('\n').filter(Boolean)) { const r = JSON.parse(l); have.set(r.id, r); }
  const list = near.filter((p) => !have.has(p.id));
  let i = 0, cost = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < list.length && cost < LIMIT_CU) {
    const p = list[i++], txs = new Set(), all = [];
    for (const part of chunks(swaps.get(p.id).b, p.first.b + span, 10)) { cost += 60; for (const e of await get({ ...c, scan: { endpoint: chain } }, part, [SWAP], [p.id], new Set([p.id]))) txs.add(e.x); } // nothing comes before the first swap, and the node takes 10 blocks at once
    cost += 20 * txs.size;
    for (const x of txs) for (const l of (await ask('eth_getTransactionReceipt', [x], chain)).logs) if (KINDS.has(l.topics[0]) && (l.topics[0] !== SWAP || l.address.toLowerCase() === c.manager)) all.push(out(l));
    const r = { id: p.id, swaps: all.map((s) => ({ ...s, out0: String(s.out0), out1: String(s.out1) })) };
    have.set(p.id, r); appendFileSync(fileOf(chain), `${JSON.stringify(r)}\n`);
    if (have.size % 300 === 0) console.log(`${have.size} of ${near.length} pools`);
  } }));
  if (near.some((p) => !have.has(p.id))) throw new Error(`stopped at ${cost} CU with ${have.size} of ${near.length} pools`);
  const keys = new Map(), wanted = new Set([...have.values()].flatMap((r) => r.swaps.map((s) => s.pool)));
  for (const r of chain === 'robinhood' ? older() : []) if (wanted.has(r.pool)) keys.set(r.pool, r);
  for (const p of pools) for (const o of p.older) if (wanted.has(o.pool)) keys.set(o.pool, o);
  for (const r of rows(chain)) if (wanted.has(r.id)) keys.set(r.id, r);
  const one = (x) => (x === ZERO ? c.weth : x), cls = new Map(saved(chain).pools.map((p) => [p.id, p])), price = new Map(results(chain, 'L').map((x) => [x.id, x.ethUsd])), kinds = {}, trips = [], seen = new Set();
  let txs = 0;
  for (const p of near) {
    const r = have.get(p.id), by = Map.groupBy(r.swaps.map((s) => ({ ...s, out0: BigInt(s.out0), out1: BigInt(s.out1) })), (s) => s.x);
    for (const [x, list] of by) {
      txs++;
      const j = judge(list, p, (k) => keys.get(k), one);
      kinds[j.kind] = (kinds[j.kind] ?? 0) + 1;
      if (j.kind !== 'round trip') continue;
      const q = cls.get(p.id), eth = price.get(p.id), t = await ask('eth_getTransactionReceipt', [x], chain), gasUsd = Number(BigInt(t.gasUsed) * BigInt(t.effectiveGasPrice)) / 1e18 * eth;
      let gross = 0, other = 0;
      for (const [k, v] of Object.entries(j.net)) { const m = c.quotes[k]; if (m) gross += Number(v) / 10 ** m.decimals * (m.usd ?? eth); else if (v > 0n) other++; }
      trips.push({ pool: p.id, tx: x, block: list[0].b, after: list[0].b - p.first.b, from: t.from, to: t.to, buysNew: j.buysNew, grossUsd: gross, gasUsd, netUsd: gross - gasUsd, keepsOther: other, cls: q.cls, calm: q.calm, counted: !seen.has(x) });
      seen.add(x);
    }
  }
  trips.sort((x, y) => y.netUsd - x.netUsd || (x.tx < y.tx ? -1 : 1));
  const u = trips.filter((t) => t.counted), sum = (l) => l.reduce((s, t) => s + t.netUsd, 0), calm = u.filter((t) => t.calm), won = u.filter((t) => t.netUsd > 0), FILE = new URL('real.json', import.meta.url), all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  all[chain] = { candidates: pools.length, poolsWithASwap: near.length, transactions: txs, kinds, roundTrips: u.length, pools: new Set(u.map((t) => t.pool)).size, senders: new Set(u.map((t) => t.from)).size, withProfit: won.length, netUsd: sum(u), profitOnlyUsd: sum(won), calmNetUsd: sum(calm), perMonthUsd: sum(calm) / WINDOW.calmDays * 30, perMonthProfitOnlyUsd: sum(calm.filter((t) => t.netUsd > 0)) / WINDOW.calmDays * 30, largestUsd: won[0]?.netUsd ?? 0, perMonthWithoutTheLargestUsd: (sum(calm) - Math.max(0, ...calm.map((t) => t.netUsd))) / WINDOW.calmDays * 30,
    when: [['F', 0, 0], ['F + 1 to F + L', 1, c.wait], ['after F + L, up to F + 2L', c.wait + 1, span]].map(([name, a, b]) => { const l = u.filter((t) => t.after >= a && t.after <= b); return { name, trips: l.length, netUsd: sum(l), tenLargest: sum(l.slice(0, 10)) }; }), unpricedGains: u.filter((t) => t.keepsOther).length, contracts: new Set(u.map((t) => t.to)).size, trips };
  writeFileSync(FILE, `${JSON.stringify(all, null, 1)}\n`);
  console.log(JSON.stringify({ ...all[chain], trips: trips.slice(0, 5) }, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('3', `real trades of a new and an older pool on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
