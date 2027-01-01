// A check of the simulation: which older pools have a hook that refuses our swap, and why.
//
//   node --max-old-space-size=3000 engine/newpools/refused.js robinhood      # needs the meter. Writes scout/<chain>-refused.jsonl next to its counter, and goes on after a stop
//   node --max-old-space-size=3000 engine/newpools/refused.js robinhood swaps  # the real swaps of those pools in the whole window, in parts
//
// The time of the study is cut into parts. Every older pool with a hook that can act on a swap is tried once at the end of every part in which a new pool has
// it as an older pool, in both directions, many pools in one call. A swap that reverts keeps its whole error. What needs a closer look is told by pools.js.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { candidates } from './candidates.js';
import { chunks } from './census.js';
import { get, SWAP } from './pool-events.js';
import { CHAINS, ZERO } from './chains.js';
import { DIR, RpcError, spent } from './rpc.js';
import { pointBlock } from './run.js';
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
async function swaps(chain) {
  const c = CHAINS[chain], ids = refusing(refused(chain)), IDS = 990;
  mkdirSync(folder(chain), { recursive: true });
  // The name of a part holds the hash of the list of pools, so parts of another list are never mixed in.
  const key = createHash('sha256').update(ids.join()).digest('hex').slice(0, 8);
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
  console.log(`${chain}: the swaps of ${ids.length} pools are complete`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('check', `hooks that refuse a swap on ${CHAINS[process.argv[2]].name}${process.argv[3] ? ', real swaps' : ''}`, () => (process.argv[3] === 'swaps' ? swaps : main)(process.argv[2]));
