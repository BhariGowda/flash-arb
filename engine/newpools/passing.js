// Measures the pools that are open because the hook of an older pool refuses our contract: can anybody pass, and what does the round trip pay then?
//
//   node --max-old-space-size=4000 engine/newpools/passing.js robinhood      # needs the meter and hooks-<chain>.json. Goes on after a stop
//
// Every swap that was refused is tried again at the same block as part of a whole round trip, sent by an ordinary address that nobody knows: straight in the
// pool, inside the range that the hook allows, and through the two public Universal Routers of Uniswap with empty hook data. The money comes from a
// flash loan of a V3 pool, because a router needs the pool manager for itself. What passes this way, anybody can do.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { rootAt } from './holds.js';
import { net } from './calc.js';
import { inner, refused } from './refused.js';
import { ask, DIR, hex, RpcError, spent, viem } from './rpc.js';
import { results } from './run.js';
import { linksAt, minOf, roundTrips, sameToken } from './screen.js';
import { at } from './simulate.js';

export const SENDER = viem.getAddress(`0x${viem.keccak256(viem.toHex('new pool study, an address without a key')).slice(26)}`);
const ROUTERS = { robinhood: ['0x8876789976decbfcbbbe364623c63652db8c0904', '0x204faca1764b154221e35c0d20abb3c525710498'] };
/// V3 pools that lend WETH and dollars, the cheapest first. One that the trip itself swaps in cannot lend at the same time.
const LENDERS = { robinhood: ['0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca', '0xd4eb21209c4d6093f80b5b84f5c45cc093ea14a3', '0x62ab521f71431f78ac374cdbadc6cda3c8916b6c'] };
const LIMIT_CU = 440_000, CALL = 26, LOWEST = -(2n ** 255n), EMPTY = '0x7c9c6e8f', RANGE = '0xcb7c20e6';
/// The innermost error of a V4 swap: { by, code, data }. code is empty when a step paid nothing.
export function cause(error) {
  if (error === '0x') return { by: null, code: '' };
  let x = inner(error);
  for (let y = x; y && y.code === '0x90bfb865'; y = inner(y.data)) { const z = inner(y.data); if (!z || z.data === y.data) break; x = z; }
  return x;
}
/// What the tries of one refused swap say. tries: { way, profit, failedAt, code, oldStep }. passes: a whole trip went through. empty: the swap was let in
/// but there was nothing to buy, so no trip pays. refused: every way ends at the hook. unclear: something else failed.
export function judge(tries) {
  const went = tries.filter((t) => t.profit !== null);
  if (went.length) { const best = went.reduce((a, b) => (b.profit > a.profit ? b : a)); return { say: best.profit > 0n ? 'pays' : 'passes', best }; }
  const none = tries.find((t) => t.code === '' || t.code === EMPTY);
  if (none) return { say: 'empty', best: none };
  return { say: tries.length && tries.every((t) => t.failedAt === t.oldStep) ? 'refused' : 'unclear', best: tries[0] ?? null };
}
/// Errors of hooks that only let certain people in, with what was found out about each of them. See STUDY.md.
const ALLOWED = { '0x6570f956': 'its routers only serve callers on their own list', '0x3b99b53d': 'it wants a quote that its owner signed for this swap', error1: 'it wants a signature of its owner' };
const text = (t) => { try { return t.code === '0x08c379a0' ? viem.decodeErrorResult({ abi: viem.parseAbi(['error Error(string)']), data: t.data }).args[0] : t.code; } catch { return t.code; } };
/// Who can pass a hook that refused every try. closed: whether the wallet that it has to pay refuses an ordinary sender and takes money from the real trader.
export const who = (x, closed) => { const codes = new Set(x.tries.map(text)), one = codes.size === 1 ? [...codes][0] : null; return x.say !== 'refused' ? 'unclear' : ALLOWED[one] || (one === '0x' && closed) ? 'allowed' : 'unclear'; };
/// The class of a pool after the tries. k: its class from all older pools that let us in. pool: { say, swaps } of passing-<chain>.json. r: its simulation.
/// g: { price, data, base } for the gas. A swap that passes and loses is a round trip that does not pay. A new pool that sells nothing has no round trip.
export function settle(k, pool, r, g) {
  if (pool.say === 'allowed') return { cls: 'UNKNOWN', net: 0, bound: k.bound, why: 'only allowed addresses can pass the hook of an older pool' };
  if (pool.say === 'unclear') return { cls: 'UNKNOWN', net: 0, bound: k.bound, why: 'the hook of an older pool refuses us, and it is not clear who can pass' };
  let best = null;
  for (const x of pool.swaps.filter((y) => y.say === 'pays')) {
    if (!g || !Number.isFinite(r.ethUsd)) return { cls: 'UNKNOWN', net: 0, bound: k.bound, why: 'the gas price or the price of ETH is missing' };
    const gross = Number(x.profit) * r.quoteUsd, n = net({ profitUsd: gross, gasUnits: x.gas + g.base, gasPriceWei: g.price, l1FeeWei: g.data, ethUsd: r.ethUsd });
    if (!best || n.netUsd > best.net) best = { net: n.netUsd, gasUsd: n.gasUsd, gross, count: 1, trades: [{ old: x.pool, way: x.way, inUsd: Number(x.amount) * r.quoteUsd, usd: gross, through: x.by }] };
  }
  if (best?.net > 0) return { cls: 'PROFITABLE', bound: k.bound, why: 'the round trip pays after all costs, past a hook that anybody can pass', ...best };
  if (best || (k.cls === 'NO OLDER ROUTE' && pool.swaps.some((x) => x.say === 'passes'))) return { cls: 'NOT PROFITABLE', net: 0, bound: k.bound, why: best ? 'gas costs more than the round trip pays' : 'no round trip pays before gas', ...(best && { gross: best.gross, gasUsd: best.gasUsd }) };
  return k;
}
export const fileOf = (chain) => join(DIR, 'scout', `${chain}-passing.jsonl`);
export const passing = (chain) => (existsSync(fileOf(chain)) ? new Map(readFileSync(fileOf(chain), 'utf8').split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return [r.id, r]; })) : new Map());

async function main(chain) {
  const c = CHAINS[chain], { pools, links } = candidates(chain), P = new Map(pools.map((p) => [p.id, p])), by = new Map(results(chain, 'L').map((r) => [r.id, r]));
  const open = JSON.parse(readFileSync(new URL(`hooks-${chain}.json`, import.meta.url), 'utf8')).pools, have = passing(chain), list = Object.keys(open).sort().filter((id) => !have.has(id)), lenders = LENDERS[chain].map((a) => links.find((l) => l.pool === a));
  let calls = [...have.values()].reduce((s, r) => s + r.calls, 0), next = 0, done = 0;
  const trip = (p, legs, old, router, limit) => {
    const loan = c.quotes[p.quote].usd ? p.quote : c.weth, lender = lenders.find((l) => (l.c0 === loan || l.c1 === loan) && !legs.some((x) => x.target.toLowerCase() === l.pool));
    return lender && { lender: lender.pool, loanIsZero: lender.c0 === loan, loan, steps: legs.map((l, i) => ({ leg: l, router: i === old && router ? router : viem.zeroAddress, limit: i === old && limit ? limit : 0n })), min: minOf(p.quote, c) };
  };
  const look = async (block, trips, r) => {
    const out = [];
    while (out.length < trips.length) {
      const some = trips.slice(out.length, out.length + 6);
      calls++; r.calls++;
      let t = null;
      try { [t] = await at(c, chain, block, [{ on: 'Passing', fn: 'look', args: [some] }], 500_000_000, SENDER); } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; }
      if (!t) { out.push(...some.map(() => null)); continue; }
      out.push(...t[0].slice(0, Number(t[1])));
    }
    return out;
  };
  const one = async (id) => {
    const p = P.get(id), { block } = by.get(id), near = linksAt(links, block, c), r = { id, block, calls: 0, swaps: [] }, jobs = [];
    for (const o of open[id].older) {
      const old = p.older.find((x) => x.pool === o.pool), sells = sameToken(o.zeroForOne ? old.c0 : old.c1, p.other, c), legs = roundTrips(p, old, near, c)?.[sells ? 'buyNew' : 'buyOld'], step = sells ? 1 : (legs?.length ?? 0) - 2;
      const x = { pool: o.pool, hook: o.hook, zeroForOne: o.zeroForOne, way: sells ? 'buyNew' : 'buyOld', oldStep: step, tries: [] };
      r.swaps.push(x);
      if (legs) for (const [way, router] of [['straight', null], ...ROUTERS[chain].map((a, i) => [`router ${i + 1}`, a])]) { const t = trip(p, legs, step, router); if (t) jobs.push({ x, way, t, legs, step }); }
    }
    const note = (j, a) => { const e = a && a.failedAt !== 255 ? cause(a.error) : null; j.x.tries.push({ way: j.way, quick0: a && a.quick[0] !== LOWEST ? String(a.quick[0]) : null, profit: a && a.profit !== LOWEST ? String(a.profit) : null, amount: a ? String(a.amount) : null, gas: a ? Number(a.gasUsed) : null, failedAt: a ? a.failedAt : null, code: a ? e?.code ?? null : 'no answer', data: e?.data?.slice(0, 200) }); return e; };
    const got = await look(block, jobs.map((j) => j.t), r), more = [];
    jobs.forEach((j, i) => { const e = note(j, got[i]); if (j.way === 'straight' && e?.code === RANGE) { const edge = Number(BigInt.asIntN(24, BigInt(`0x${e.data.slice(74, 138)}`))); more.push({ ...j, way: 'inside the range', t: trip(p, j.legs, j.step, null, j.legs[j.step].zeroForOne ? rootAt(edge) : rootAt(edge) - 1n) }); } });
    if (more.length) (await look(block, more.map((j) => j.t), r)).forEach((a, i) => note(more[i], a));
    for (const x of r.swaps) { const { say, best } = judge(x.tries.map((t) => ({ ...t, oldStep: x.oldStep, profit: t.profit === null ? null : BigInt(t.profit) }))); Object.assign(x, { say, by: best?.way ?? null }); }
    return r;
  };
  await Promise.all(Array.from({ length: 5 }, async () => { while (next < list.length && calls * CALL < LIMIT_CU) { const r = await one(list[next++]); appendFileSync(fileOf(chain), `${JSON.stringify(r)}\n`); if (++done % 200 === 0) console.log(`${done} done, ${list.length - done} left, ${calls * CALL} CU`); } }));
  const all = [...passing(chain).values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  if (all.length < Object.keys(open).length) return console.log(`stopped at ${calls * CALL} CU with ${all.length} of ${Object.keys(open).length} pools`);
  // The wallet that refused the money, from the first refusals, and whether it takes money from an ordinary sender and from the sender of the real trade.
  const refusedBy = new Map(), wallets = new Map(), takes = async (to, from, block) => { try { await ask('eth_call', [{ from, to, data: '0x' }, hex(block)], chain); return true; } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; return false; } };
  for (const x of refused(chain)) x.e.forEach((e, d) => { const w = cause(e); if (w?.by && (w.code === '0xf4b3b1bc' || w.code === '0x')) refusedBy.set(`${x.pool}|${d}`, w.by); });
  const walletOf = (o) => refusedBy.get(`${o.pool}|${o.zeroForOne ? 0 : 1}`);
  for (const r of all) for (const o of open[r.id].older) if (o.error === '0x90bfb865' && walletOf(o)) wallets.set(walletOf(o), wallets.get(walletOf(o)) ?? o.real);
  const closed = new Map(), W = [...wallets];
  await Promise.all(Array.from({ length: 4 }, async () => { while (W.length) { const [w, real] = W.pop(), t = await ask('eth_getTransactionByHash', [real.tx], chain), b = Number(t.blockNumber) - 1; closed.set(w, !(await takes(w, SENDER, b)) && await takes(w, t.from, b)); } }));
  const answers = {}, groups = {};
  for (const r of all) {
    const swaps = r.swaps.map((x) => {
      const o = open[r.id].older.find((y) => y.pool === x.pool && y.zeroForOne === x.zeroForOne), t = x.tries.map((y) => ({ ...y, oldStep: x.oldStep, profit: y.profit === null ? null : BigInt(y.profit) })), { say, best } = judge(t), full = x.tries.find((y) => y.way === best?.way);
      const row = { pool: x.pool, hook: x.hook, zeroForOne: x.zeroForOne, way: x.way, say: say === 'refused' || say === 'unclear' ? who({ ...x, say }, closed.get(walletOf(o)) ?? false) : say, by: best?.way ?? null, first: o.error, last: best ? text(best) : null, ...(say === 'pays' && { profit: full.profit, amount: full.amount, gas: full.gas }) };
      const g = (groups[`${row.say}|${o.error}|${say === 'refused' || say === 'unclear' ? row.last : row.by}`] ??= { swaps: 0, pools: new Set(), hooks: new Set() }); g.swaps++; g.pools.add(r.id); g.hooks.add(x.hook);
      return row;
    });
    answers[r.id] = { say: swaps.some((x) => x.say === 'unclear') ? 'unclear' : swaps.some((x) => x.say === 'allowed') ? 'allowed' : 'answered', swaps };
  }
  const n = {}; for (const p of Object.values(answers)) n[p.say] = (n[p.say] ?? 0) + 1;
  const body = { chain, sender: SENDER, calls, cu: calls * CALL, wallets: { asked: closed.size, closed: [...closed.values()].filter(Boolean).length }, count: n, groups: Object.fromEntries(Object.entries(groups).sort((a, b) => b[1].pools.size - a[1].pools.size || (a[0] < b[0] ? -1 : 1)).map(([k, g]) => [k, { swaps: g.swaps, pools: g.pools.size, hooks: g.hooks.size }])), pools: answers };
  writeFileSync(new URL(`passing-${chain}.json`, import.meta.url), `${JSON.stringify(body)}\n`);
  console.log(JSON.stringify({ ...body, pools: undefined }, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('check', `whether anybody can pass the hooks on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
