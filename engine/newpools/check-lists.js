// Reads 20 random parts of each long list of Base again from another free node and compares them.
//
//   node --max-old-space-size=3000 engine/newpools/check-lists.js older      # the V4 pools from before the window
//   node --max-old-space-size=3000 engine/newpools/check-lists.js swaps      # the first swaps of the new pools
//   node --max-old-space-size=3000 engine/newpools/check-lists.js events     # the liquidity of the new pools
//
// After the name come, if wanted, the other node (or several with commas, asked in this order) and the seed of the random parts. Writes into check-lists.json. Parts that differ are named, and their files have to be deleted and read again.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chunks, readChunk, rows } from './census.js';
import { CHAINS } from './chains.js';
import { events, get, MODIFY, SWAP } from './pool-events.js';
import { asker } from './repair.js';
import { staticReason } from './rules.js';
import { DIR, spent } from './rpc.js';
import { sample } from './run.js';
import { firstOf, waitingList } from './swaps.js';

const c = CHAINS.base, SEED = Number(process.argv[4] ?? 20270102), N = 20, OUT = new URL('check-lists.json', import.meta.url);
/// The parts that were compared already, so that a node that refuses for a while does not start it all again. file: one line for each part.
const DONE = join(DIR, `check-${process.argv[2]}-${SEED}.jsonl`), had = new Map(existsSync(DONE) ? readFileSync(DONE, 'utf8').split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return [r.part.join(), r]; }) : []);
const keep = (out, r) => { out.push(r); if (!had.has(r.part.join())) appendFileSync(DONE, `${JSON.stringify(r)}\n`); };
/// One piece of a part from the first of the other nodes that has it. Most free nodes refuse old blocks, and the ones that have them refuse often for a while, so every
/// piece is kept with the name of its node. nodes: names with a comma between them.
const PIECES = join(DIR, `check-${process.argv[2]}-${SEED}-pieces.jsonl`), pieces = new Map(existsSync(PIECES) ? readFileSync(PIECES, 'utf8').split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return [r.key, r]; }) : []);
export async function firstAnswer(nodes, asks) {
  let last;
  for (const node of nodes.split(',')) try { return { node, got: await asks(node) }; } catch (e) { last = e; if (/limit of \d+ CU/.test(e.message)) throw e; }
  throw last;
}
async function piece(nodes, part, topic, some, used) {
  const key = [...part, some.length, some[0]].join();
  if (!pieces.has(key)) {
    const r = { key, ...await firstAnswer(nodes, (node) => get({ ...c, scan: { ...c.scan, logs: node } }, part, [topic], some, new Set(some))) };
    pieces.set(key, r); appendFileSync(PIECES, `${JSON.stringify(r)}\n`);
  }
  used.add(pieces.get(key).node);
  return pieces.get(key).got;
}
/// Reads the parts one after the other, the newest first, because most nodes have those. When no node answers, the parts that are left are named and not compared.
export async function inTurn(tasks) {
  const out = [], list = [...tasks].sort((a, b) => b.part[0] - a.part[0]);
  for (const [i, t] of list.entries()) try { out.push(await t.run()); } catch (e) { return { out, left: list.slice(i).map((x) => x.part), error: e }; }
  return { out, left: [] };
}
const lines = (f) => gunzipSync(readFileSync(f)).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l));
/// What two lists of keys have in common.
export const compare = (a, b) => { const [x, y] = [new Set(a), new Set(b)]; return { first: x.size, second: y.size, onlyFirst: [...x].filter((k) => !y.has(k)).length, onlySecond: [...y].filter((k) => !x.has(k)).length }; };
async function older(second) {
  const dir = join(DIR, 'older', 'base-v4'), out = [];
  for (const f of sample(readdirSync(dir).filter((x) => x.endsWith('.gz')).sort((x, y) => parseInt(x) - parseInt(y)), N, SEED)) {
    const part = f.match(/\d+/g).slice(0, 2).map(Number);
    if (had.has(part.join())) { out.push(had.get(part.join())); continue; }
    const [{ all }, ...kept] = lines(join(dir, f)), got = new Map((await readChunk(c, part, second)).map((r) => [r.id, r]));
    // The file holds only the pools of tokens that matter and the number of all of them. So the numbers must agree, and every kept pool must be there.
    const missing = kept.filter((r) => got.get(r.pool)?.hooks !== r.hooks).length;
    keep(out, { part, first: all, second: got.size, same: all === got.size && !missing });
  }
  return out;
}
async function swaps(second) {
  const dir = join(DIR, 'swaps', 'base'), all = chunks(c.first, c.last, c.scan.size), born = all.map(() => []), seen = new Set(), file = (p) => join(dir, `${p[0]}-${p[1]}.jsonl.gz`);
  for (const e of events('base')) if (BigInt(e.d) > 0n && !seen.has(e.p)) { seen.add(e.p); born[Math.floor((e.b - c.first) / c.scan.size)].push(e.p); }
  const asked = [];
  let waiting = [];
  for (const [i, p] of all.entries()) { waiting = waitingList(waiting, born[i]); asked.push(waiting); const first = firstOf(lines(file(p))); waiting = waiting.filter((id) => !first.has(id)); }
  return inTurn(sample([...all.keys()], N, SEED).map((i) => ({ part: all[i], run: async () => {
    const out = [];
    if (had.has(all[i].join())) return had.get(all[i].join());
    const got = [], used = new Set();
    for (const p of chunks(all[i][0], all[i][1], 1000)) for (let k = 0; k < asked[i].length; k += 990) { const some = asked[i].slice(k, k + 990); got.push(...await piece(second, p, SWAP, some, used)); }
    const key = (e) => `${e.p}|${e.b}|${e.l}`, r = compare(lines(file(all[i])).map(key), [...firstOf(got).values()].map(key));
    keep(out, { part: all[i], nodes: [...used], ...r, same: !r.onlyFirst && !r.onlySecond });
    return out[0];
  } })));
}
async function liquidity(second) {
  const dir = join(DIR, 'events', 'base'), all = chunks(c.first, c.last, c.scan.size), born = all.map(() => []), tasks = [];
  for (const r of rows('base')) if (!staticReason(r, c)) born[Math.floor((r.block - c.first) / c.scan.size)].push(r.id);
  const a = asker('events', born), picked = new Set(sample([...all.keys()], N, SEED));
  for (const [i, p] of all.entries()) {
    const ids = a.ask(i), kept = lines(join(dir, `${p[0]}-${p[1]}.jsonl.gz`));
    a.take(i, kept);
    if (!picked.has(i)) continue;
    tasks.push({ part: p, run: async () => {
    const out = [], set = new Set(ids), got = [], used = new Set();
    if (had.has(p.join())) return had.get(p.join());
    for (const q of chunks(p[0], p[1], 1000)) for (let k = 0; k < ids.length; k += 990) { const some = ids.slice(k, k + 990); got.push(...await piece(second, q, MODIFY, some, used)); }
    const key = (e) => `${e.p}|${e.b}|${e.l}|${e.d}`, r = compare(kept.filter((e) => set.has(e.p)).map(key), got.map(key));
    keep(out, { part: p, nodes: [...used], ...r, same: !r.onlyFirst && !r.onlySecond });
    return out[0];
    } });
  }
  return inTurn(tasks);
}
const what = process.argv[2], second = process.argv[3] ?? { older: 'base.pocket', swaps: 'base.thirdweb', events: 'base.thirdweb' }[what];
if (['older', 'swaps', 'events'].includes(what)) await spent('0', `comparison of ${what} on Base with a second node`, async () => {
  const read = await { older, swaps, events: liquidity }[what](second), { out: parts, left, error } = Array.isArray(read) ? { out: read, left: [] } : read, old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  old[what] = { second, seed: SEED, parts: parts.length, events: parts.reduce((s, p) => s + p.first, 0), same: parts.filter((p) => p.same).length, notChecked: left, ranges: parts };
  writeFileSync(OUT, `${JSON.stringify(old, null, 1)}\n`);
  console.log(what, JSON.stringify({ ...old[what], ranges: parts.filter((p) => !p.same) }));
  if (error) throw error;
});
