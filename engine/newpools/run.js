// Stage 1 to 3. Looks at the candidates on the real state of their own blocks.
//
//   node engine/newpools/run.js robinhood L 2000000            # chain, evaluation point (0, L or 2L), total compute units at which it stops
//   node engine/newpools/run.js robinhood L 2000000 200 1      # only 200 random pools, picked with the seed 1
//
// One line per pool goes to a file next to the counter of the meter, after every 100 pools and at the end. A rerun goes on where the last one stopped, and
// what was asked before and not saved yet costs nothing, because the meter keeps every answer.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MIN_BOUND } from './calc.js';
import { candidates } from './candidates.js';
import { random } from './check.js';
import { CHAINS } from './chains.js';
import { codeHashes, SENDER } from './simulate.js';
import { cu, DIR, spent } from './rpc.js';
import { screen } from './screen.js';

const AT_ONCE = 5, SAVE = 100;
const fileOf = (chain, point) => join(DIR, 'scout', `${chain}-${point}.jsonl`);
/// The saved lines. A pool that had to be asked again has two, and the later one counts.
export const latest = (text) => [...new Map(text.split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return [r.id, r]; })).values()];
export const results = (chain, point) => (existsSync(fileOf(chain, point)) ? latest(readFileSync(fileOf(chain, point), 'utf8')) : []);
export const pointBlock = (pool, c, point) => pool.first.b + { 0: 0, L: c.wait, '2L': 2 * c.wait }[point];
/// n different things of a list, the same ones for the same seed.
export function sample(list, n, seed) {
  const rnd = random(seed), rest = [...list], out = [];
  while (out.length < n && rest.length) { const i = Math.floor(rnd() * rest.length); out.push(rest[i]); rest[i] = rest.at(-1); rest.pop(); }
  return out;
}
export async function main(chain, point, budget, { only, n, seed = 1 } = {}) {
  const c = CHAINS[chain];
  mkdirSync(join(DIR, 'scout'), { recursive: true });
  const { pools, links } = await candidates(chain);
  const byId = [...pools].sort((x, y) => (x.id < y.id ? -1 : 1));
  // F and F + 2L are only looked at for pools with a bound of $5 or more at F + L, or without one.
  if (point !== 'L' && !only) only = new Set(results(chain, 'L').filter((r) => r.bound == null || r.bound >= MIN_BOUND).map((r) => r.id));
  const old = results(chain, point), code = codeHashes(c).Scout;
  if (old.some((r) => r.code !== code)) throw new Error('the saved lines were made with another contract');
  const again = (r) => r.notLooked || r.failed || (point === 'L' && r.noLink && r.relinked === undefined && !r.linksTried) || (!r.passBuy && !r.passSell && (r.outOfGas || r.noLink) && (!r.closer || r.closer.other) && r.olderAll <= 40); // the last ones were saved before screen.js looked closer
  const have = new Set(old.filter((r) => !again(r)).map((r) => r.id));
  const list = (n ? sample(byId, n, seed) : pools).filter((p) => !have.has(p.id) && (!only || only.has(p.id)));
  let next = 0, done = 0, calls = 0, stop = false, lines = [];
  const start = Date.now();
  const save = () => { if (lines.length) appendFileSync(fileOf(chain, point), lines.join('')); lines = []; };
  const worker = async () => {
    while (next < list.length && !stop) {
      const p = list[next++], block = pointBlock(p, c, point);
      if (next % 20 === 0 && await cu() > budget) { stop = true; break; }
      const r = await screen(chain, c, chain, p, p.older, links, block);
      calls += r.calls; // the counter of the meter also holds what other programs ask at the same time
      lines.push(`${JSON.stringify({ id: p.id, block, code, from: SENDER, olderAll: p.older.length, linksTried: true, ...r })}\n`);
      if (++done % SAVE === 0) { save(); const s = (Date.now() - start) / 1000; console.log(`${chain} ${point}: ${done} done, ${list.length - done} left, ${Math.round(s)} s, ${calls * 26} CU`); }
    }
  };
  try { await Promise.all(Array.from({ length: AT_ONCE }, worker)); } finally { save(); }
  console.log(`${chain} ${point}: ${stop ? 'stopped at the budget' : 'complete'}, ${done} done in ${Math.round((Date.now() - start) / 1000)} s, ${calls * 26} CU`);
  return !stop;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const [chain, point, budget, n, seed] = process.argv.slice(2); await spent('1 to 3', `round trips on ${CHAINS[chain].name} at F + ${point}`, () => main(chain, point, Number(budget), { n: Number(n) || undefined, seed: Number(seed) || undefined })); }
