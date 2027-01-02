// Stage 0. The pools on Base that can be older than a new one. Base has too many pools to read the creation of every one, so this asks the other way round:
// every known factory for the pools of the tokens of the new pools, against the usual tokens on the other side, at the last block of the window. The V4
// pools from before the window come from their Initialize events.
//
//   node engine/newpools/base-older.js factories      # a few hundred calls
//   node engine/newpools/base-older.js v4             # one request for 10,000 blocks, can be stopped and started again
//
// The factories do not tell when a pool was created. block is 0 for these pools. One that did not exist at the block of a round trip has no code there, so
// it cannot be used. For every round trip that pays, pools.js is not enough: the code is checked again at the block before the first liquidity.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chunks, readChunk, rows } from './census.js';
import { CHAINS } from './chains.js';
import { asset, sides, staticReason } from './rules.js';
import { DIR, spent, viem } from './rpc.js';
import { at } from './simulate.js';

const c = CHAINS.base;
export const V4_FIRST = 25_350_000; // just before the V4 pool manager was created
export const YS = {
  WETH: c.weth, USDC: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', USDT: '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2', USDbC: '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca',
  cbBTC: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', AERO: '0x940181a94a35a4569e4529a3cdfb74e38fd98631', VIRTUAL: '0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b', cbETH: '0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22',
  DEGEN: '0x4ed4e862860bed51a9570b96d89af5e1b0efefed', ZORA: '0x1111111111166b7fe7bd91427724b487980afc69',
};
const fn = (s) => viem.toFunctionSelector(s);
const cl = (name, factory, values = [1, 10, 50, 100, 200, 2000]) => ({ name, kind: 1, by: 'spacing', factory, fn: fn('getPool(address,address,int24)'), values });
const v3 = (name, factory, values) => ({ name, kind: 1, by: 'fee', factory, fn: fn('getPool(address,address,uint24)'), values });
const v2 = (name, factory, fee) => ({ name, kind: 2, by: 'none', fee, factory, fn: fn('getPair(address,address)'), values: [0] });
export const SPECS = [
  v3('uni-v3', '0x33128a8fc17869897dce68ed026d694621f6fdfd', [100, 200, 300, 400, 500, 3000, 10000]), v3('cake-v3', '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865', [100, 500, 2500, 10000]),
  v2('uni-v2', '0x8909dc15e40173ff4699343b6eb8132c65e18ec6', 3000), v2('cake-v2', '0x02a84c1b3bbd7401a5f7fa98a384ebc70bb5749e', 2500),
  { name: 'aero-v2', kind: 3, by: 'none', factory: '0x420dd381b31aef6683db6b902084cb0ffece40da', fn: fn('getPool(address,address,bool)'), values: [0, 1] },
  cl('aero-cl1', '0x5e7bb104d84c7cb9b682aac2f3d509f5f406809a'), cl('aero-cl2', '0xade65c38cd4849adba595a4323a8c7ddfe89716a'), cl('aero-cl3', '0xf8f2eb4940cfe7d13603dddd87f123820fc061ef'),
  cl('aero', '0x9cb220581b91b0c83223012fe69688b92ad07a76', [1, 10, 50, 100, 150, 200, 250]),
];
const HITS = join(DIR, 'older', 'base-factories.json'), V4 = join(DIR, 'older', 'base-v4');
const lines = (f) => gunzipSync(readFileSync(f)).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l));
/// The other tokens of all new pools that pass the rules on hooks, fee and quote asset.
export function tokens() {
  const s = new Set();
  for (const r of rows('base')) if (!staticReason(r, c)) s.add(asset(sides(r, c).other, c));
  return [...s].sort();
}
/// One pool from a word of Finder.sol.
export function hit(w, list, ys, specs) {
  const [t, y, s] = [list[Number(w >> 208n)], ys[Number(w >> 192n & 0xffffn)], specs[Number(w >> 176n & 0xffffn)]], value = s.values[Number(w >> 160n & 0xffffn)];
  const [c0, c1] = BigInt(t) < BigInt(y) ? [t, y] : [y, t];
  return { kind: s.kind, name: s.name, c0, c1, ...(s.by === 'spacing' ? { spacing: value } : { fee: s.by === 'fee' ? value : s.fee ?? 0 }), pool: `0x${(w & (1n << 160n) - 1n).toString(16).padStart(40, '0')}`, block: 0, log: 0 };
}
async function factories() {
  const ys = Object.values(YS), list = [...new Set([...ys, ...tokens()])], specs = SPECS.map(({ factory, fn: f, values }) => ({ factory, fn: f, values: values.map(BigInt) }));
  const out = [], todo = chunks(0, list.length - 1, 100);
  const one = async ([a, b]) => {
    const some = list.slice(a, b + 1);
    let r = null, why;
    try { [r] = await at(c, 'base', c.last, [{ on: 'Finder', fn: 'find', args: [some, ys, specs] }]); } catch (e) { if (/limit of \d+ CU/.test(e.message)) throw e; why = e.message; }
    if (r) { out.push(...r.map((w) => hit(w, some, ys, SPECS))); return; }
    if (a === b) throw new Error(`${some[0]}: ${why ?? 'a factory did not answer'}`);
    const mid = Math.floor((a + b) / 2);
    await one([a, mid]); await one([mid + 1, b]);
  };
  await Promise.all(Array.from({ length: 3 }, async () => { while (todo.length) await one(todo.shift()); }));
  const all = [...new Map(out.map((p) => [p.pool, p])).values()].sort((x, y) => (x.pool < y.pool ? -1 : 1));
  mkdirSync(join(DIR, 'older'), { recursive: true });
  writeFileSync(HITS, JSON.stringify(all));
  const n = {}; for (const p of all) n[p.name] = (n[p.name] ?? 0) + 1;
  console.log(`${list.length} tokens, ${all.length} pools`, JSON.stringify(n));
}
export const wanted = () => new Set([...Object.values(YS), ...tokens()]);
/// The lines of a part. Only the pools of tokens that matter are kept, and for the linking tokens only pools without hooks. The first line tells how many there were.
export function keep(got, want) {
  const some = got.filter((r) => [r.c0, r.c1].some((t) => want.has(asset(t, c)) && asset(t, c) !== c.weth && !(t in c.quotes)));
  return [{ all: got.length }, ...some.map((r) => ({ kind: 0, name: 'uni-v4', c0: r.c0, c1: r.c1, pool: r.id, fee: r.fee, spacing: r.spacing, hooks: r.hooks, block: r.block, log: r.log }))];
}
async function v4(endpoint = c.scan.older, back = false) {
  mkdirSync(V4, { recursive: true });
  const want = wanted(), all = chunks(V4_FIRST, c.first - 1, 10_000);
  let n = 0;
  const order = [...all.entries()];
  if (back) order.reverse(); // a second node can work from the other end at the same time
  for (const [i, part] of order) {
    const f = join(V4, `${part[0]}-${part[1]}.jsonl.gz`);
    if (existsSync(f)) continue;
    const got = await readChunk(c, part, endpoint);
    const bad = got.find((r) => r.bad);
    if (bad) throw new Error(`${bad.id}: ${bad.bad}`);
    const list = keep(got, want);
    writeFileSync(`${f}.part`, gzipSync(list.map((r) => JSON.stringify(r)).join('\n')));
    renameSync(`${f}.part`, f);
    if (++n % 100 === 0) console.log(`base V4 before the window: ${i + 1} of ${all.length}, ${list.length - 1} of ${got.length} kept in the last one`);
  }
  console.log('base V4 before the window: complete');
}
/// The same shape as older() in older.js.
export function olderBase() {
  const out = JSON.parse(readFileSync(HITS, 'utf8'));
  for (const f of readdirSync(V4).filter((x) => x.endsWith('.gz')).sort((x, y) => parseInt(x) - parseInt(y))) out.push(...lines(join(V4, f)).filter((r) => r.pool));
  return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('0', `older pools on Base, ${process.argv.slice(2).join(' ')}`, { factories, v4: () => v4(process.argv[3], process.argv[4] === 'back') }[process.argv[2]]);
