// A check of the simulation: which older pools have a hook that refuses our swap, and why.
//
//   node --max-old-space-size=3000 engine/newpools/refused.js robinhood      # needs the meter. Writes scout/<chain>-refused.jsonl next to its counter, and goes on after a stop
//   node --max-old-space-size=3000 engine/newpools/refused.js robinhood swaps  # the real swaps of those pools in the whole window, in parts
//   node --max-old-space-size=3000 engine/newpools/refused.js robinhood pools  # which new pools this leaves open. Writes hooks-<chain>.json
//
// The time of the study is cut into parts. Every older pool with a hook that can act on a swap is tried once at the end of every part in which a new pool has
// it as an older pool, in both directions, many pools in one call. A swap that reverts keeps its whole error.
// A refusal counts against a new pool when a hook refuses us at the block of the new pool and a real trader swapped in the same older pool, in the same
// direction, within a day. Then our contract may be what the hook does not want, and the new pool is UNKNOWN unless another round trip paid.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { candidates } from './candidates.js';
import { chunks, rows } from './census.js';
import { get, SWAP } from './pool-events.js';
import { CHAINS, ZERO } from './chains.js';
import { stretch } from './repair.js';
import { DIR, RpcError, spent } from './rpc.js';
import { classify } from './classify.js';
import { pointBlock, results } from './run.js';
import { at, leg } from './simulate.js';
import { sqrtOf } from './calc.js';

const PARTS = 60, EACH = 60, SWAP_BITS = 0xccn; // before and after a swap, and the changes of its amounts
export const actsOnSwaps = (p) => p.kind === 0 && p.hooks !== ZERO && (BigInt(p.hooks) & SWAP_BITS) !== 0n;
/// A few dollars of a token of the pool in raw units. For a token without a known price it is what the price of the pool makes of the other side.
export function amountFor(p, tokenIn, sqrt, c) {
  const usd = (t) => (c.quotes[t] ? (c.quotes[t].usd ? 5 * 10 ** c.quotes[t].decimals : 3e15) : null), other = tokenIn === p.c0 ? p.c1 : p.c0, s = sqrt > 0 ? sqrt * sqrt : null;
  const raw = usd(tokenIn) ?? (s && usd(other) ? (tokenIn === p.c0 ? usd(other) / s : usd(other) * s) : 1e18);
  return BigInt(Math.floor(Math.min(Math.max(raw, 1), 1e30)));
}
/// What a V4 error hides: the error of a hook comes inside WrappedError(address, bytes4, bytes, bytes).
export function inner(error) {
  if (!error || error === '0x') return null;
  if (!error.startsWith('0x90bfb865')) return { by: null, code: error.slice(0, 10), data: error };
  if (error.length < 300) return { by: 'cut', code: 'long', data: error }; // the contract keeps only the start of a very long error
  const w = (i) => error.slice(10 + 64 * i, 74 + 64 * i), o = Number(BigInt(`0x${w(2)}`)) / 32, n = Number(BigInt(`0x${w(o)}`)), data = `0x${error.slice(10 + 64 * (o + 1), 10 + 64 * (o + 1) + 2 * n)}`;
  return { by: `0x${w(0).slice(24)}`, code: n >= 4 ? data.slice(0, 10) : '0x', data };
}
export const refused = (chain) => { const f = join(DIR, 'scout', `${chain}-refused.jsonl`); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
async function main(chain) {
  mkdirSync(join(DIR, 'scout'), { recursive: true });
  const c = CHAINS[chain], { pools } = candidates(chain), size = Math.ceil((c.last - c.first + 1) / PARTS), jobs = new Map();
  for (const p of pools) {
    const k = Math.floor((pointBlock(p, c, 'L') - c.first) / size);
    if (!jobs.has(k)) jobs.set(k, new Map());
    for (const o of p.older) if (actsOnSwaps(o)) jobs.get(k).set(o.pool, o);
  }
  const file = join(DIR, 'scout', `${chain}-refused.jsonl`), out = refused(chain), have = new Set(out.map((x) => `${x.pool}|${x.block}`)), todo = [];
  for (const [k, m] of jobs) { const block = Math.min(c.last, c.first + (k + 1) * size - 1), l = [...m.values()].filter((o) => !have.has(`${o.pool}|${block}`)); for (let i = 0; i < l.length; i += EACH) todo.push({ block, list: l.slice(i, i + EACH) }); }
  console.log(`${todo.reduce((s, t) => s + t.list.length, 0)} looks at ${new Set(todo.flatMap((t) => t.list.map((o) => o.pool))).size} older pools with a hook, at least ${todo.length} calls`);
  let notRead = 0;
  const one = async ({ block, list }) => {
    const ask = list.flatMap((p) => [p.c0, p.c1].map((t) => ({ p, t })));
    let r = null;
    // The price is not known before the call, so a token without a price is asked with its own amount only when the other side is a quote asset at the first price.
    try { [r] = await at(c, chain, block, [{ on: 'Refused', fn: 'ask', args: [ask.map((x) => leg(x.p, x.t)), ask.map((x) => amountFor(x.p, x.t, x.p.sqrt ? sqrtOf(x.p.sqrt) : 0, c)), 8_000_000n] }]); } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; }
    const n = r ? Math.floor(Number(r[1]) / 2) : 0;
    if (!n) { if (list.length === 1) { notRead++; return; } const h = list.length >> 1; todo.push({ block, list: list.slice(0, h) }, { block, list: list.slice(h) }); return; }
    const got = [];
    for (let i = 0; i < n; i++) { const [a, b] = [r[0][2 * i], r[0][2 * i + 1]], p = list[i]; got.push({ pool: p.pool, hooks: p.hooks, block, L: a.liquidity.toString(), q: a.sqrtPriceX96.toString(), out: [a.out.toString(), b.out.toString()], gas: [Number(a.gasUsed), Number(b.gasUsed)], e: [a.error, b.error] }); }
    out.push(...got); appendFileSync(file, got.map((x) => `${JSON.stringify(x)}\n`).join(''));
    if (n < list.length) todo.push({ block, list: list.slice(n) });
  };
  let busy = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length || busy) { const t = todo.pop(); if (!t) { await new Promise((r) => setTimeout(r, 200)); continue; } busy++; try { await one(t); } finally { busy--; } } }));
  const n = {}; for (const x of out) for (const e of x.e) { const i = inner(e), k = i ? (i.by ? `hook ${i.code}` : i.code) : 'went through'; n[k] = (n[k] ?? 0) + 1; }
  console.log(`not read: ${notRead}`, JSON.stringify(Object.fromEntries(Object.entries(n).sort((a, b) => b[1] - a[1])), null, 1));
}
/// The older pools whose hook refused at least one of our swaps.
export const refusing = (looks) => [...new Set(looks.filter((x) => x.e.some((e) => inner(e)?.by)).map((x) => x.pool))].sort();
const folder = (chain) => join(DIR, 'refused-swaps', chain);
/// Every real swap in them: { p: pool, b: block, i: place in the block, x: transaction, s: who called the pool manager, a0, a1: what the trader got of both tokens }.
export const realSwaps = (chain) => (existsSync(folder(chain)) ? readdirSync(folder(chain)) : []).filter((f) => f.endsWith('.gz')).flatMap((f) => gunzipSync(readFileSync(join(folder(chain), f))).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
export const hashOf = (ids) => createHash('sha256').update(ids.join()).digest('hex').slice(0, 8);
/// The pools that are in none of the complete lists. lists: { hash: pools }.
export const notYet = (ids, lists) => { const have = new Set(Object.values(lists).flat()); return ids.filter((id) => !have.has(id)); };
async function swaps(chain) {
  mkdirSync(folder(chain), { recursive: true });
  const c = CHAINS[chain], IDS = 990, lists = join(folder(chain), 'lists.json'), before = existsSync(lists) ? JSON.parse(readFileSync(lists, 'utf8')) : {}, ids = notYet(refusing(refused(chain)), before);
  if (!ids.length) { console.log(`${chain}: the swaps of all pools are there`); return; }
  // The name of a part holds the hash of the list of pools. Only a complete list is in lists.json, so a later list asks just for the pools that are new in it.
  const key = hashOf(ids);
  let n = 0;
  const all = chunks(c.first, c.last, c.scan.size);
  for (const part of all) {
    const f = join(folder(chain), `${part[0]}-${part[1]}-${key}.jsonl.gz`);
    if (existsSync(f)) continue;
    const got = [];
    for (let k = 0; k < ids.length; k += IDS) { const some = ids.slice(k, k + IDS); got.push(...await get(c, part, [SWAP], some, new Set(some))); }
    writeFileSync(`${f}.part`, gzipSync(got.map((e) => JSON.stringify({ p: e.p, b: e.b, i: e.i, x: e.x, s: e.s, a0: e.a0, a1: e.a1 })).join('\n')));
    renameSync(`${f}.part`, f);
    if (++n % 20 === 0) console.log(`${chain}: ${n} parts of ${all.length}, ${ids.length} pools, ${got.length} swaps in the last one`);
  }
  writeFileSync(lists, JSON.stringify({ ...before, [key]: ids }));
  console.log(`${chain}: the swaps of ${ids.length} pools are complete`);
}
/// How far a real swap may be from the new pool, in blocks. One day.
const dayOf = (c) => Math.round((c.last - c.first) / 60);
/// For every part the older pools whose swaps matter there: the ones of a new pool not further than `near` blocks away. news: [{ block, olds }], parts: [[first, last]] of one size.
export function partsOf(news, parts, near) {
  const [[first, end]] = parts, size = end - first + 1, out = parts.map(() => new Set());
  for (const { block, olds } of news) for (let i = Math.max(0, Math.floor((block - near - first) / size)); i <= Math.min(parts.length - 1, Math.floor((block + near - first) / size)); i++) for (const o of olds) out[i].add(o);
  return out.map((s) => [...s].sort());
}
/// The same for Base. Its free node can answer old blocks with an empty list, so every answer has to prove itself like in repair.js. To need fewer requests,
/// a part asks only for the pools that matter there. The rule looks at no swap further away, so nothing is lost.
async function swapsNear(chain) {
  const c = CHAINS[chain], bad = new Set(refusing(refused(chain))), all = chunks(c.first, c.last, c.scan.size), made = all.map(() => []), at1 = (b) => Math.floor((b - c.first) / c.scan.size);
  mkdirSync(folder(chain), { recursive: true });
  for (const r of rows(chain)) made[at1(r.block)].push({ id: r.id, block: r.block, log: r.log });
  const news = candidates(chain).pools.map((p) => ({ block: pointBlock(p, c, 'L'), olds: p.older.filter((o) => bad.has(o.pool)).map((o) => o.pool) })).filter((x) => x.olds.length), want = partsOf(news, all, dayOf(c));
  let n = 0, from = 0, to = all.length;
  // One worker starts at the oldest part. The other one starts at the newest, with a faster node that has only the newer blocks, and stops where that one has no more.
  const one = async (i, node) => {
    const part = all[i], ids = want[i], f = join(folder(chain), `${part[0]}-${part[1]}-${hashOf(ids)}.jsonl.gz`);
    if (!ids.length || existsSync(f)) return true;
    const got = await stretch(SWAP, part, ids, made[i], node);
    if (!got) return false;
    writeFileSync(`${f}.part`, gzipSync(got.map((e) => JSON.stringify({ p: e.p, b: e.b, i: e.i, x: e.x, s: e.s, a0: e.a0, a1: e.a1 })).join('\n')));
    renameSync(`${f}.part`, f);
    if (++n % 50 === 0) console.log(`${chain}: part ${i + 1} of ${all.length}, ${ids.length} pools, ${got.length} swaps in the last one`);
    return true;
  };
  const old = async () => { while (from < to) await one(from++); };
  const recent = async () => { while (from < to) { const i = --to; if (!await one(i, 'base.publicnode').catch((e) => { if (/limit of \d+ CU/.test(e.message)) throw e; return false; })) { left.push(i); return; } } };
  const left = [];
  await Promise.all([old(), recent()]);
  for (const i of left) await one(i);
  console.log(`${chain}: the swaps of ${bad.size} pools are complete`);
}
/// Pools with a real swap in a direction (0: the first token goes in, 1: the second one) not further than `near` blocks away. swaps: what realSwaps gives.
export function index(swaps) {
  const m = new Map();
  for (const x of swaps) for (const d of [0, 1]) if (BigInt(d ? x.a1 : x.a0) < 0n) { const k = `${x.p}|${d}`; if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  for (const l of m.values()) l.sort((a, b) => a.b - b.b || a.i - b.i);
  return m;
}
export function nearest(m, pool, d, block, near) {
  const l = m.get(`${pool}|${d}`);
  if (!l) return null;
  let [a, b] = [0, l.length];
  while (a < b) { const i = (a + b) >> 1; if (l[i].b < block) a = i + 1; else b = i; }
  const x = [l[a - 1], l[a]].filter(Boolean).sort((p, q) => Math.abs(p.b - block) - Math.abs(q.b - block))[0];
  return Math.abs(x.b - block) <= near ? x : null;
}
async function open(chain) {
  const c = CHAINS[chain], looks = refused(chain), bad = new Set(refusing(looks)), real = index(realSwaps(chain)), day = dayOf(c), by = new Map(results(chain, 'L').map((r) => [r.id, r]));
  const q = new Map(looks.map((x) => [x.pool, x.q])), out = {}, count = { looked: 0, notRead: 0 }, causes = { hook: 0, gas: 0, emptied: 0, pools: 0 }, todo = [];
  const baseFee = 0n; // only asks for the class, which the gas price of Base can only change from PROFITABLE to NOT PROFITABLE
  const { pools } = candidates(chain);
  for (const p of pools) {
    const r = by.get(p.id), k = classify(chain, r, { baseFee });
    if (k.cls === 'PROFITABLE') continue;
    const olds = p.older, hook = olds.some((o) => bad.has(o.pool)), failed = 2 * (r?.looked ?? 0) - (r?.passBuy ?? 0) - (r?.passSell ?? 0);
    if (k.cls === 'NOT PROFITABLE' && failed > 0) { causes.pools++; if (hook) causes.hook++; if (r.outOfGas) causes.gas++; if (!hook && !r.outOfGas) causes.emptied++; }
    const some = olds.filter((o) => bad.has(o.pool) && [0, 1].some((d) => nearest(real, o.pool, d, r.block, day)));
    if (some.length) todo.push({ p, r, cls: k.cls, some });
  }
  console.log(`${todo.length} new pools have an older one that refused us and that a real trader used within a day`);
  const one = async ({ p, r, cls, some }) => {
    for (let i = 0; i < some.length; i += 15) {
      const l = some.slice(i, i + 15), ask = l.flatMap((o) => [o.c0, o.c1].map((t) => ({ o, t })));
      let got = null;
      try { [got] = await at(c, chain, r.block, [{ on: 'Refused', fn: 'ask', args: [ask.map((x) => leg(x.o, x.t)), ask.map((x) => amountFor(x.o, x.t, sqrtOf(q.get(x.o.pool)), c)), 15_000_000n] }]); } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; }
      count.looked += ask.length;
      ask.forEach((x, j) => {
        const answer = got && j < Number(got[1]) ? got[0][j] : null, real1 = nearest(real, x.o.pool, j % 2, r.block, day), why = answer && inner(answer.error);
        if (!answer) count.notRead++;
        if (real1 && (!answer || why?.by)) (out[p.id] ??= { cls, bound: r.bound, older: [] }).older.push({ pool: x.o.pool, hook: x.o.hooks, zeroForOne: j % 2 === 0, error: why?.code ?? 'not read', real: { tx: real1.x, block: real1.b, blocksAway: real1.b - r.block, caller: real1.s } });
      });
    }
  };
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < todo.length) await one(todo[i++]); }));
  const ids = Object.keys(out).sort();
  writeFileSync(new URL(`hooks-${chain}.json`, import.meta.url), `${JSON.stringify({ chain, blocksOfADay: day, olderPoolsWithAHook: new Set(looks.map((x) => x.pool)).size, olderPoolsThatRefuse: bad.size, ofThemWithARealSwap: [...bad].filter((p) => real.has(`${p}|0`) || real.has(`${p}|1`)).length, ...count, notProfitableWithAFailedSwap: causes, newPools: ids.length, pools: Object.fromEntries(ids.map((k) => [k, out[k]])) }, null, 1)}\n`);
  console.log(`${ids.length} new pools stay open, ${ids.filter((k) => !(out[k].bound < 5)).length} of them with a bound of $5 or more or without one`, JSON.stringify(causes), JSON.stringify(count));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('check', `hooks that refuse a swap on ${CHAINS[process.argv[2]].name}${process.argv[3] ? `, ${process.argv[3]}` : ''}`, () => (({ swaps: process.argv[2] === 'base' ? swapsNear : swaps, pools: open })[process.argv[3]] ?? main)(process.argv[2]));
