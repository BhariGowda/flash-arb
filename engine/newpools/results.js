// Stage 4. Gives every candidate its class, applies the rule on shared liquidity, and saves one line for each pool.
//
//   node --max-old-space-size=9000 engine/newpools/results.js robinhood      # needs the meter for groups, base fees and what older pools held. Writes results-<chain>.json.gz
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { candidates } from './candidates.js';
import { groups, isCalm, month, usedUp } from './calc.js';
import { CHAINS } from './chains.js';
import { classify, gasOf, TX_GAS } from './classify.js';
import { settle } from './passing.js';
import { ask, DIR, hex, spent } from './rpc.js';
import { results } from './run.js';
import { screen } from './screen.js';
import { at } from './simulate.js';

const FIELDS = ['cls', 'net', 'bound', 'why', 'gross', 'gasUsd', 'count'];
export const saved = (chain) => JSON.parse(gunzipSync(readFileSync(new URL(`results-${chain}.json.gz`, import.meta.url))));
/// The round trips that a class counts, the first ones up to count.
export const taken = (r, k) => r.trades.slice(0, k.count ?? 0);
/// What a trade takes out of its older pool, in dollars, and from which side. Buy new and sell old takes the tokens that the sale pays, buy old takes the other token.
export const takes = (t) => (t.way === 'buyNew' ? { side: 'paid', amount: t.inUsd + t.usd } : { side: 'other', amount: t.inUsd });
/// The swap of a trade inside its older pool.
export const oldLeg = (t) => t.legs.find((l) => (l.kind === 0 ? null : l.target) === t.old) ?? (t.way === 'buyNew' ? t.legs[1] : t.legs.at(-2));

/// Base only: the factories do not tell when a pool was created. An older pool of a round trip that pays must have had code at the block before the first
/// liquidity of the new pool. When it had none, the new pool is looked at again without it.
async function aged(chain, c, pools, links, by, baseFee) {
  const FILE = join(DIR, 'scout', `${chain}-L-aged.jsonl`), kept = new Map(existsSync(FILE) ? readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => { const y = JSON.parse(l); return [y.key, y.r]; }) : []);
  const some = pools.filter((p) => by.get(p.id)?.trades?.length);
  let young = 0;
  for (const p of some) {
    const out = new Set();
    for (;;) {
      const r = by.get(p.id);
      if (classify(chain, r, { baseFee: await baseFee(r) }).cls !== 'PROFITABLE') break;
      const more = [];
      for (const a of new Set(r.trades.map((t) => t.old))) if (a.length === 42 && !out.has(a) && (await ask('eth_getCode', [a, hex(p.first.b - 1)], chain)) === '0x') more.push(a);
      if (!more.length) break;
      for (const a of more) out.add(a);
      const key = `${p.id}|${[...out].sort().join()}`;
      if (!kept.has(key)) { const x = { id: p.id, block: r.block, code: r.code, olderAll: r.olderAll, ...await screen(chain, c, chain, p, p.older.filter((o) => !out.has(o.pool)), links, r.block) }; kept.set(key, x); appendFileSync(FILE, `${JSON.stringify({ key, r: x })}\n`); }
      by.set(p.id, kept.get(key));
    }
    if (out.size) young++;
  }
  console.log(`${young} pools that pay had an older pool that was not older`);
}
async function main(chain, point = 'L') {
  const c = CHAINS[chain], { pools, links, count } = await candidates(chain);
  const by = new Map(results(chain, point).map((r) => [r.id, r]));
  const fees = new Map();
  const baseFee = async (r) => {
    if (chain !== 'base' || !r?.trades?.length) return undefined;
    if (!fees.has(r.block)) fees.set(r.block, BigInt((await ask('eth_getBlockByNumber', [hex(r.block), false], chain)).baseFeePerGas));
    return fees.get(r.block);
  };
  const rows = [], need = pools.filter((p) => by.get(p.id)?.trades?.length);
  for (let i = 0; i < need.length; i += 5) await Promise.all(need.slice(i, i + 5).map((p) => baseFee(by.get(p.id))));
  if (chain === 'base' && point === 'L') await aged(chain, c, pools, links, by, baseFee);
  for (const p of pools) { const r = by.get(p.id); rows.push({ p, r, k: classify(chain, r, { baseFee: await baseFee(r) }) }); }
  const rowOf = new Map(rows.map((x) => [x.p.id, x]));
  // Pools that share an older pool and lie close together run in time order on the same changing state.
  const paid = rows.filter((x) => x.k.cls === 'PROFITABLE').map((x) => ({ x, id: x.p.id, chain, at: x.r.block, order: x.p.first.l, older: [...new Set(x.r.trades.map((t) => t.old))] }));
  const FILE = join(DIR, 'scout', `${chain}-${point}-shared.jsonl`);
  const kept = new Map(existsSync(FILE) ? readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => { const y = JSON.parse(l); return [y.key, y.r]; }) : []);
  const all = groups(paid);
  for (const g of all) {
    const done = [];
    for (const m of g) {
      m.now = m.x.r;
      if (done.length) {
        const before = done.flatMap((d) => taken(d.now, d.x.shared)).map((t) => ({ legs: t.legs, amountIn: BigInt(t.amountIn) }));
        const key = createHash('sha256').update(JSON.stringify([m.id, m.at, before.map((b) => [b.legs, String(b.amountIn)])])).digest('hex');
        if (!kept.has(key)) { const r = await screen(chain, c, chain, m.x.p, m.x.p.older, links, m.at, { before }); kept.set(key, r); appendFileSync(FILE, `${JSON.stringify({ key, r })}\n`); }
        m.now = { ...kept.get(key), block: m.at };
      }
      m.x.shared = classify(chain, m.now, { baseFee: await baseFee(m.x.r) });
      if (m.x.shared.cls === 'PROFITABLE') done.push(m);
    }
  }
  // Our own trades against one older pool within 24 hours may not add up to more than it held before the first of them.
  const trades = paid.filter((m) => m.x.shared.cls === 'PROFITABLE').flatMap((m) => taken(m.now, m.x.shared).map((t) => ({ id: m.id, ts: m.x.p.first.t, pool: t.old, token: takes(t).side, amount: takes(t).amount, t, r: m.now, p: m.x.p, block: m.at })));
  const often = new Map(), unread = new Set();
  for (const t of trades) { const k = `${t.pool}|${t.token}`; often.set(k, [...(often.get(k) ?? []), t]); }
  for (const l of often.values()) {
    if (new Set(l.map((t) => t.id)).size < 2) { for (const t of l) t.held = Infinity; continue; }
    for (const t of l) {
      const leg = oldLeg(t.t), [r] = await at(c, chain, t.block, [{ on: 'Looker', fn: 'reaches', args: [[leg]] }]);
      const raw = Number(r[0][leg.zeroForOne ? 1 : 0]), swapped = t.p.older.find((o) => o.pool === t.pool);
      // In dollars with the prices of the trade itself: the sale side at what the quote token is worth, the other token at the best older price.
      const out = leg.zeroForOne ? leg.key.currency1 : leg.key.currency0;
      const usd = out in c.quotes ? (c.quotes[out].usd ? 10 ** -c.quotes[out].decimals : t.r.ethUsd / 1e18) : t.token === 'other' ? t.r.bestOlderPrice ?? t.r.ownPrice : null;
      if (!swapped) throw new Error(`${t.id}: ${t.pool} is not among its older pools`);
      t.held = usd === null ? 0 : raw * usd; // not known counts as used up
      if (!t.held) unread.add(t.id);
    }
  }
  const over = usedUp(trades);
  // A hook that refuses us while real traders swap in the same older pool: what that older pool would have paid is not known.
  const H = new URL(`hooks-${chain}.json`, import.meta.url), hooks = point === 'L' && existsSync(H) ? JSON.parse(readFileSync(H, 'utf8')).pools : {};
  // The same swaps tried again the way that anybody could make them: passing.js. Without that file all of these pools stay open.
  const T = new URL(`passing-${chain}.json`, import.meta.url), tried = point === 'L' && existsSync(T) ? JSON.parse(readFileSync(T, 'utf8')).pools : {};
  const gasFor = (r) => { const g = gasOf(chain, r.gas, fees.get(r.block)); return g && { ...g, base: TX_GAS }; };
  const pick = (k) => Object.fromEntries(FIELDS.filter((f) => k[f] !== undefined).map((f) => [f, k[f]]));
  const out = rows.map(({ p, r, k, shared }) => {
    const now = over.has(p.id) ? { cls: 'UNKNOWN', net: 0, bound: k.bound, why: unread.has(p.id) ? 'what an older pool of two of our trades held could not be read' : 'our own trades used up an older pool within 24 hours' } : hooks[p.id] && (shared ?? k).cls !== 'PROFITABLE' ? tried[p.id] ? settle(shared ?? k, tried[p.id], r, gasFor(r)) : { cls: 'UNKNOWN', net: 0, bound: k.bound, why: 'the hook of an older pool refuses our contract, and real traders swapped there within a day' } : shared ?? k;
    const m = shared && paid.find((x) => x.id === p.id);
    return { id: p.id, chain, ts: p.first.t, calm: isCalm(p.first.t), month: month(p.first.t), block: p.first.b, tx: p.first.x, fee: p.fee, spacing: p.spacing, quote: p.quote, other: p.other, depositUsd: p.deposit.quoteUsd, depositOtherUsd: p.deposit.otherUsd, older: r?.olderAll ?? null, passed: r ? (r.passBuy ?? 0) + (r.passSell ?? 0) > 0 : null, ownPrice: r?.ownPrice ?? null, olderPrice: r?.bestOlderPrice ?? null, calls: r?.calls ?? 0, outOfGas: r?.outOfGas ?? 0, sellError: r?.sellError, ...pick(now), ...(shared && { alone: pick(k), trades: taken(m.now, shared).map((t) => ({ old: t.old, way: t.way, inUsd: t.inUsd, usd: t.usd })) }), ...(now.trades && { trades: now.trades }) };
  });
  const body = { chain, point, notCandidates: count, groups: all.filter((g) => g.length > 1).length, inGroups: all.filter((g) => g.length > 1).reduce((s, g) => s + g.length, 0), sha256OfCalls: createHash('sha256').update(JSON.stringify([...by.values()].sort((x, y) => (x.id < y.id ? -1 : 1)))).digest('hex'), pools: out };
  writeFileSync(new URL(`results-${chain}${point === 'L' ? '' : `-${point}`}.json.gz`, import.meta.url), gzipSync(JSON.stringify(body), { level: 9 }));
  const t = {};
  for (const x of out) { t[x.cls] ??= { pools: 0, net: 0, bounds: 0, without: 0 }; t[x.cls].pools++; t[x.cls].net += x.net; t[x.cls].bounds += x.bound ?? 0; if (x.bound === null) t[x.cls].without++; }
  console.log(JSON.stringify({ ...body, pools: t }, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('4', `shared liquidity and gas on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2], process.argv[3]));
