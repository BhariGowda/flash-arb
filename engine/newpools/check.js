// Stage 0. Compares the saved Initialize events with a second node, on parts of the window that a fixed seed picks.
//
//   node engine/newpools/check.js robinhood 20      # needs the meter. Writes check.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chunksRead, readChunk, rows } from './census.js';
import { CHAINS } from './chains.js';
import { spent } from './rpc.js';

export const SEED = 20_270_101;
const SECOND = { base: 'base.pocket', robinhood: 'robinhood.pocket' };
const SIZE = 10_000;
/// A small generator of random numbers that gives the same row for the same seed (mulberry32).
export function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}
const key = (r) => [r.block, r.log, r.tx, r.id, r.c0, r.c1, r.fee, r.spacing, r.hooks, r.sqrt, r.tick].join('|');

async function main(chain, n) {
  const c = CHAINS[chain], read = chunksRead(chain), rnd = random(SEED);
  const parts = Array.from({ length: n }, () => { const [a, b] = read[Math.floor(rnd() * read.length)]; const from = a + Math.floor(rnd() * Math.max(1, b - a + 2 - SIZE)); return [from, Math.min(b, from + SIZE - 1)]; });
  const mine = parts.map(() => new Set());
  for (const r of rows(chain)) parts.forEach(([a, b], i) => { if (r.block >= a && r.block <= b) mine[i].add(key(r)); });
  const out = { endpoint: SECOND[chain], first: c.scan.endpoint, seed: SEED, parts: 0, events: 0, same: 0, onlyFirst: 0, onlySecond: 0, ranges: [] };
  for (const [i, part] of parts.entries()) {
    const theirs = new Set((await readChunk(c, part, SECOND[chain])).map(key));
    const same = [...theirs].filter((k) => mine[i].has(k)).length;
    out.parts++; out.events += mine[i].size; out.same += same; out.onlyFirst += mine[i].size - same; out.onlySecond += theirs.size - same;
    out.ranges.push([...part, mine[i].size]);
  }
  const FILE = new URL('check.json', import.meta.url);
  const all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  all[chain] = out;
  writeFileSync(FILE, `${JSON.stringify(all)}\n`);
  console.log(chain, JSON.stringify({ ...out, ranges: undefined }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const [chain, n] = process.argv.slice(2); await spent('0', `second node on ${CHAINS[chain].name}`, () => main(chain, Number(n))); }
