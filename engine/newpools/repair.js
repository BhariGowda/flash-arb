// Stage 0. Repairs the long lists of Base. Some nodes behind base.pocket answer a request for old blocks with an empty list and no error, so a part, or
// a piece of a part that was split, can be missing without a trace. The comparison of 20 random parts found one.
//
//   node --max-old-space-size=6000 engine/newpools/repair.js events      # the liquidity of the new pools, first
//   node --max-old-space-size=6000 engine/newpools/repair.js swaps       # their first swaps, after events
//   node --max-old-space-size=6000 engine/newpools/repair.js older       # the V4 pools from before the window
//
// Every empty part and every empty stretch of a part is read again, and so is every pool that a part has to ask for now and did not ask for before,
// because a pool was found earlier or later than it was. The same request also asks for the creation of the first and the last new pool in these blocks. The
// list of these creations came from another node and has no empty part. Only an answer with both of them counts, so a node without the blocks is noticed.
// The lists from before are kept next to the new ones in folders that end in -before. Can be stopped and started again.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { keep, wanted } from './base-older.js';
import { chunks, INITIALIZE, parse, readChunk, rows } from './census.js';
import { CHAINS } from './chains.js';
import { get, MODIFY, parseEvent, SWAP } from './pool-events.js';
import { staticReason } from './rules.js';
import { ask, DIR, hex, RATE, spent } from './rpc.js';
import { firstOf, waitingList } from './swaps.js';

const c = CHAINS.base, IDS = 988, GOOD = 'base.thirdweb', FAST = 'base.pocket';
/// The pieces of a part that are empty and could be lost: the whole part, a half, and a quarter when the part has enough events to expect one there.
export function suspicious([a, b], blocks, enough = 12) {
  const empty = ([x, y]) => !blocks.some((n) => n >= x && n <= y);
  const cut = ([x, y]) => { const m = Math.floor((x + y) / 2); return [[x, m], [m + 1, y]]; };
  if (empty([a, b])) return [[a, b]];
  return cut([a, b]).flatMap((h) => (empty(h) ? [h] : blocks.length >= enough ? cut(h).filter(empty) : []));
}
/// Which pools a part asks for, in the way of pool-events.js and swaps.js. take() gets what the part answered.
export function asker(what, born) {
  let waiting = [];
  if (what === 'swaps') return { ask: (i) => (waiting = waitingList(waiting, born[i])), take: (i, got) => { const has = new Set(got.map((e) => e.p)); waiting = waiting.filter((id) => !has.has(id)); } };
  return {
    ask: (i) => (waiting = [...waiting.filter((w) => w.done === undefined || w.done === i - 1), ...born[i].map((id) => ({ id }))].slice(-Math.max(990, born[i].length))).map((w) => w.id),
    take: (i, got) => { const has = new Set(got.filter((e) => BigInt(e.d) > 0n).map((e) => e.p)); for (const w of waiting) if (w.done === undefined && has.has(w.id)) w.done = i; },
  };
}
/// Two lists of events as one in chain order, each event once.
export const merged = (a, b) => [...new Map([...a, ...b].map((e) => [`${e.b}|${e.l}`, e])).values()].sort((x, y) => x.b - y.b || x.l - y.l);

const lines = (f) => gunzipSync(readFileSync(f)).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const save = (f, list) => { writeFileSync(`${f}.part`, gzipSync(list.map((r) => JSON.stringify(r)).join('\n'))); renameSync(`${f}.part`, f); };
const name = (p) => `${p[0]}-${p[1]}.jsonl.gz`;
/// The folder, the copy from before and the folder for the parts that are done.
function folders(...path) {
  const now = join(DIR, ...path), before = `${now}-before`, done = `${now}-repaired`;
  if (!existsSync(before)) { cpSync(now, `${before}.part`, { recursive: true, preserveTimestamps: true }); renameSync(`${before}.part`, before); }
  mkdirSync(done, { recursive: true });
  return { now, before, done };
}
async function good(topic, [a, b], ids) {
  const out = [];
  for (const p of chunks(a, b, 1000)) for (let k = 0; k < ids.length; k += IDS) { const some = ids.slice(k, k + IDS); out.push(...await get({ ...c, scan: { ...c.scan, logs: GOOD } }, p, [topic], some, new Set(some))); }
  return out;
}
/// The events that an answer for these blocks must have: the first and the last one that is known there.
export const proofs = ([a, b], known) => { const k = known.filter((r) => r.block >= a && r.block <= b).sort((x, y) => x.block - y.block || x.log - y.log); return k.length ? [k[0], k[k.length - 1]] : []; };
/// Whether a raw answer has all of them.
export const proven = (logs, want) => want.length > 0 && want.every((r) => logs.some((l) => Number(l.blockNumber) === r.block && Number(l.logIndex) === r.log && l.topics[1] === r.id));
const tries = { proven: 0, refused: 0, cut: 0, good: 0 };
/// The raw logs of a stretch from a node that showed that it has the blocks. Undefined when no such answer came.
async function sure(topics, [a, b], ids, known, node = FAST) {
  const want = proofs([a, b], known);
  if (!want.length) return undefined;
  for (let n = 0; n < 12; n++) {
    try {
      const logs = await ask('eth_getLogs', [{ address: c.manager, topics: [topics, ids && [...new Set([...ids, ...want.map((r) => r.id)])]].filter(Boolean), fromBlock: hex(a), toBlock: hex(b) }], node, { keep: false });
      if (Array.isArray(logs) && proven(logs, want)) { tries.proven++; return logs; }
      tries.refused++;
    } catch (e) {
      if (/limit of \d+ CU/.test(e.message)) throw e;
      if (/too many|more than|exceed|size|timeout|large|aborted/i.test(e.message) && !RATE.test(e.message) && b > a) { // too much for one answer. Each half needs its own proof
        tries.cut++;
        const m = Math.floor((a + b) / 2), x = await sure(topics, [a, m], ids, known, node), y = x && await sure(topics, [m + 1, b], ids, known, node);
        return y && [...x, ...y];
      }
      tries.refused++;
    }
  }
  return undefined;
}
async function atLeast([a, b], n) {
  for (let k = 0; k < 12; k++) try { const logs = await ask('eth_getLogs', [{ address: c.manager, topics: [INITIALIZE], fromBlock: hex(a), toBlock: hex(b) }], FAST, { keep: false }); if (logs.length >= Math.max(n, 1)) { tries.proven++; return logs; } tries.refused++; } catch (e) { if (/limit of \d+ CU/.test(e.message)) throw e; tries.refused++; }
  return undefined;
}
/// The events of some pools in a stretch of Base, from an answer that is proven by known: { id, block, log } of pool creations there. With a node only that one is
/// asked, and the answer is undefined when it cannot prove that it has the blocks.
export async function stretch(topic, part, ids, known, node) {
  const out = [];
  for (let k = 0; k < ids.length; k += IDS) {
    const some = ids.slice(k, k + IDS), set = new Set(some), logs = await sure([topic, INITIALIZE], part, some, known, node);
    if (logs) out.push(...logs.filter((l) => l.topics[0] === topic && set.has(l.topics[1])).map((l) => parseEvent(l, part, c.manager, set)));
    else if (node) return undefined;
    else { tries.good++; out.push(...await good(topic, part, some)); }
  }
  return out;
}
const firstLiquidity = (dir, all) => {
  const born = all.map(() => []), seen = new Set();
  for (const p of all) for (const e of lines(join(dir, name(p)))) if (BigInt(e.d) > 0n && !seen.has(e.p)) { seen.add(e.p); born[Math.floor((e.b - c.first) / c.scan.size)].push(e.p); }
  return born;
};
async function list(what) {
  const all = chunks(c.first, c.last, c.scan.size), topic = what === 'swaps' ? SWAP : MODIFY, { now, before, done } = folders(what, 'base');
  const made = all.map(() => []);
  for (const r of rows('base')) made[Math.floor((r.block - c.first) / c.scan.size)].push({ id: r.id, block: r.block, log: r.log });
  let was, is;
  if (what === 'swaps') {
    if (!existsSync(join(DIR, 'repair-events.done'))) throw new Error('the liquidity has to be repaired first');
    was = asker(what, firstLiquidity(join(DIR, 'events', 'base-before'), all)); is = asker(what, firstLiquidity(join(DIR, 'events', 'base'), all));
  } else {
    const born = all.map(() => []);
    for (const r of rows('base')) if (!staticReason(r, c)) born[Math.floor((r.block - c.first) / c.scan.size)].push(r.id);
    was = asker(what, born); is = asker(what, born);
  }
  const n = { empty: 0, pieces: 0, filled: 0, found: 0, more: 0, tries };
  for (const [i, part] of all.entries()) {
    const old = lines(join(before, name(part))), asked = new Set(was.ask(i)), want = is.ask(i), file = join(done, name(part));
    const again = suspicious(part, old.map((e) => e.b)), extra = want.filter((id) => !asked.has(id));
    let add;
    if (existsSync(file)) add = lines(file);
    else {
      add = [];
      for (const r of again) add.push(...await stretch(topic, r, want, made[i]));
      if (extra.length && old.length) add.push(...await stretch(topic, part, extra, made[i])); // an empty part was asked for all of them
      save(file, add);
    }
    const both = merged(old, add), total = what === 'swaps' ? [...firstOf(both).values()] : both;
    if (again.length) n.pieces += again.length;
    if (!old.length) { n.empty++; if (add.length) n.filled++; }
    n.found += both.length - old.length; n.more += extra.length;
    was.take(i, old); is.take(i, total);
    if (i % 100 === 99) console.log(`repair of ${what}: ${i + 1} of ${all.length}`, JSON.stringify(n));
  }
  // The new list takes the place of the old one only when all of it is there.
  for (const part of all) { const both = merged(lines(join(before, name(part))), lines(join(done, name(part)))); save(join(now, name(part)), what === 'swaps' ? [...firstOf(both).values()] : both); }
  return n;
}
async function older() {
  const { now, before, done } = folders('older', 'base-v4'), want = wanted(), n = { empty: 0, pieces: 0, filled: 0, found: 0, tries };
  const names = readdirSync(before).filter((x) => x.endsWith('.gz')).sort((x, y) => parseInt(x) - parseInt(y));
  // The parts without a known pool need the slow node, so they come last.
  const slow = new Set(names.filter((f) => lines(join(before, f)).length === 1));
  for (const [i, f] of [...names.filter((x) => !slow.has(x)), ...names.filter((x) => slow.has(x))].entries()) {
    const part = f.match(/\d+/g).slice(0, 2).map(Number), [{ all }, ...kept] = lines(join(before, f));
    // Only the kept pools have a block here, so an empty stretch can also be one with other pools. Reading the whole part again settles it.
    const again = all ? suspicious(part, kept.map((r) => r.block)) : [part], file = join(done, f);
    if (!again.length) continue;
    if (!existsSync(file)) {
      // Without a known pool the proof is weaker: one answer for the whole part that is not empty and has at least as many pools as the first one.
      const logs = kept.length ? await sure([INITIALIZE], part, undefined, kept.map((r) => ({ id: r.pool, block: r.block, log: r.log }))) : all ? await atLeast(part, all) : undefined;
      const got = logs ? logs.map((l) => parse(l, part, c.manager)) : await readChunk(c, part, GOOD), bad = got.find((r) => r.bad); if (bad) throw new Error(`${bad.id}: ${bad.bad}`); save(file, keep(got, want));
    }
    const [head, ...pools] = lines(file);
    if (head.all < all || kept.some((r) => !pools.some((p) => p.pool === r.pool))) throw new Error(`${part}: the second answer has less than the first one`);
    n.pieces++; n.found += head.all - all; if (!all) { n.empty++; if (head.all) n.filled++; }
    save(join(now, f), [head, ...pools]);
    if (n.pieces % 20 === 0) console.log(`repair of older: part ${i + 1}`, JSON.stringify(n));
  }
  return n;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const what = process.argv[2];
  if (!['events', 'swaps', 'older'].includes(what)) throw new Error('events, swaps or older');
  await spent('0', `repair of ${what} on Base`, async () => {
    const n = what === 'older' ? await older() : await list(what);
    writeFileSync(join(DIR, `repair-${what}.done`), `${JSON.stringify(n)}\n`);
    console.log(`repair of ${what}: complete`, JSON.stringify(n));
  });
}
