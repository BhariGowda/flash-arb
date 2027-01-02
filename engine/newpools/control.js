// Two checks of the simulation itself.
//
//   node engine/newpools/control.js reverts       # how many pools of the trial had a swap that reverted
//   node engine/newpools/control.js find          # real round trips between a new pool and an older one, from the swaps soon after the first liquidity
//
// Both write into control.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { classify } from './classify.js';
import { SWAP } from './pool-events.js';
import { ask, hex, spent, viem } from './rpc.js';
import { results, sample } from './run.js';
import { linksAt, question, screen } from './screen.js';
import { at } from './simulate.js';

const chain = 'robinhood', c = CHAINS[chain], FILE = new URL('control.json', import.meta.url);
const save = (k, v) => { const all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}; all[k] = v; writeFileSync(FILE, `${JSON.stringify(all, null, 1)}\n`); };
const each = async (list, f, n = 5) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) await f(list[i++]); })); };

async function reverts() {
  const { pools, links } = await candidates(chain), by = new Map(results(chain, 'L').map((r) => [r.id, r]));
  const picked = sample([...pools].sort((x, y) => (x.id < y.id ? -1 : 1)), 200, 1).filter((p) => classify(chain, by.get(p.id)).cls === 'NOT PROFITABLE');
  const out = { pools: picked.length, swap: 0, roundTrip: 0, notRead: 0, errors: {}, soldBackFailed: 0, soldBackFailedButATripWentThrough: 0 };
  await each(picked, async (p) => {
    const r = by.get(p.id), near = linksAt(links, r.block, c), seen = [];
    if (r.bought && !r.soldBack) { out.soldBackFailed++; if (r.wentThrough) out.soldBackFailedButATripWentThrough++; }
    let rest = question(p, p.older, near, c).used, size = 400;
    while (rest.length) {
      const q = question(p, rest.slice(0, size), near, c);
      let got = null;
      try { [got] = await at(c, chain, r.block, [{ on: 'Reverts', fn: 'why', args: [q.ask] }]); } catch (e) { if (/limit of \d+ CU/.test(e.message)) throw e; }
      if (!got) { if (size === 1) { out.notRead++; break; } size = Math.max(1, size >> 2); continue; }
      seen.push(...got[0].slice(0, Number(got[1])));
      rest = rest.slice(Number(got[1]));
    }
    const no = '0x00000000', some = (f) => seen.some(f);
    if (some((w) => w.buy !== no || w.sell !== no)) out.swap++;
    if (some((w) => w.buyOld !== no || w.buyNew !== no)) out.roundTrip++;
    for (const e of new Set(seen.flatMap((w) => [w.buy, w.sell, w.buyOld, w.buyNew]))) if (e !== no) out.errors[e] = (out.errors[e] ?? 0) + 1;
  });
  save('reverts', out); console.log(JSON.stringify(out));
}

const V3 = viem.toEventSelector('Swap(address,address,int256,int256,uint160,uint128,int24)'), V2 = viem.toEventSelector('Swap(address,uint256,uint256,uint256,uint256,address)');
const words = (d) => (d.length - 2) / 64 | 0, int = (d, i, bits = 256) => BigInt.asIntN(bits, BigInt(`0x${d.slice(2 + 64 * i, 66 + 64 * i)}`));
/// What the swaps of one transaction leave to the trader, token by token. pools: V4 pool ID or address -> its two tokens. null when one of them is not known.
export function flows(logs, pools, manager) {
  const d = {}, add = (t, v) => { const k = t === '0x0000000000000000000000000000000000000000' ? c.weth : t; d[k] = (d[k] ?? 0n) + v; };
  let n = 0;
  for (const l of logs) {
    const v4 = l.topics[0] === SWAP && l.address.toLowerCase() === manager;
    if (!v4 && l.topics[0] !== V3 && l.topics[0] !== V2) continue;
    const p = pools.get(v4 ? l.topics[1] : l.address.toLowerCase());
    if (!p) return null;
    const sign = v4 ? 1n : -1n;
    if (l.topics[0] === V2) { add(p.c0, int(l.data, 2) - int(l.data, 0)); add(p.c1, int(l.data, 3) - int(l.data, 1)); } else { add(p.c0, sign * int(l.data, 0)); add(p.c1, sign * int(l.data, 1)); }
    n++;
  }
  return { swaps: n, d };
}
async function find() {
  let work = 0; // compute units of this check alone
  const { pools, links } = await candidates(chain), by = new Map(results(chain, 'L').map((r) => [r.id, r]));
  // Pools where a gap is likely: real money in the new pool and an older pool that passed. The most money first.
  const list = pools.filter((p) => { const r = by.get(p.id); return r && p.deposit.quoteUsd > 500 && r.passBuy > 0 && r.quoteHeldUsd !== null && r.quoteHeldUsd < p.deposit.quoteUsd * 0.98; }).sort((x, y) => y.deposit.quoteUsd - x.deposit.quoteUsd).slice(0, 30);
  const hits = [];
  await each(list, async (p) => {
    work += 60;
    const logs = await ask('eth_getLogs', [{ address: c.manager, topics: [SWAP, p.id], fromBlock: hex(p.first.b), toBlock: hex(p.first.b + 300) }], 'robinhood.official');
    const known = new Map([...p.older, { ...p, pool: p.id }, ...links].map((o) => [o.pool, o]));
    for (const h of [...new Set(logs.map((l) => l.transactionHash))].slice(0, 20)) {
      if (work > 19_000) break;
      if (Number(logs.find((l) => l.transactionHash === h).blockNumber) <= p.first.b) continue; // the pool is empty at the end of the block before
      work += 20;
      const r = await ask('eth_getTransactionReceipt', [h], chain), f = flows(r.logs, known, c.manager);
      if (!f || f.swaps < 2 || r.status !== '0x1') continue;
      const eth = by.get(p.id).ethUsd, usd = Object.entries(f.d).reduce((s, [t, v]) => s + (c.quotes[t] ? Number(v) * (c.quotes[t].usd ? 10 ** -c.quotes[t].decimals : eth / 1e18) : 0), 0);
      const closed = (f.d[p.other] ?? 0n) === 0n && Object.entries(f.d).every(([t, v]) => c.quotes[t] || v >= 0n);
      const gas = (Number(BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice)) / 1e18) * eth;
      if (closed && usd - gas > 0.5) hits.push({ tx: h, pool: p.id, other: p.other, first: p.first.b, block: Number(r.blockNumber), index: Number(r.transactionIndex), swaps: f.swaps, profit: usd - gas, gas, sameBlockBefore: logs.filter((l) => l.blockNumber === r.blockNumber && Number(l.transactionIndex) < Number(r.transactionIndex)).length });
    }
  }, 3);
  // The largest profits. sameBlockBefore tells how many swaps of the new pool came earlier in the same block: our state is the end of the block before.
  hits.sort((x, y) => y.profit - x.profit);
  console.log(`${list.length} pools, ${hits.length} round trips with a profit`);
  const chosen = [];
  for (const h of hits) if (chosen.length < 3 && !chosen.some((x) => x.pool === h.pool)) chosen.push(h);
  for (const h of hits) if (chosen.length < 3 && !chosen.includes(h)) chosen.push(h);
  for (const h of chosen) { // the state at the end of the block before
    const p = pools.find((x) => x.id === h.pool), r = await screen(chain, c, chain, p, p.older, links, h.block - 1), k = classify(chain, r);
    Object.assign(h, { ours: k.net, class: k.cls, error: r.error, looked: r.looked ?? 0, notLooked: r.notLooked, trades: (r.trades ?? []).map((t) => [t.way, t.old, +t.inUsd.toFixed(2), +t.usd.toFixed(2)]) });
    console.log(JSON.stringify(h));
  }
  save('positive', { looked: list.length, found: hits.length, cu: work + chosen.length * 52, all: hits.map(({ tx, pool, block, profit }) => ({ tx, pool, block, profit })), chosen });
}
if (process.argv[2]) await spent('check', `control ${process.argv[2]}`, { reverts, find }[process.argv[2]]);
