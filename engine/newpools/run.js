// Stage 1 to 3. Looks at the candidates one after another, the largest deposits first, until the list or the given budget ends.
//
//   node engine/newpools/run.js robinhood L 250000      # chain, evaluation point (0, L or 2L), total compute units at which it stops
//
// One line per pool goes to a file next to the counter of the meter. A rerun goes on where the last one stopped.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { cu, DIR, RpcError, spent } from './rpc.js';
import { MAX_OLDER, screen } from './screen.js';

const fileOf = (chain, point) => join(DIR, 'screen', `${chain}-${point}.jsonl`);
export const results = (chain, point) => (existsSync(fileOf(chain, point)) ? readFileSync(fileOf(chain, point), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
export const pointBlock = (pool, c, point) => pool.first.b + { 0: 0, L: c.wait, '2L': 2 * c.wait }[point];

/// The older pools for one call: those that had liquidity when last seen and those not seen yet, newest last. left is how many had to stay out.
export function choose(olds, seen, max = MAX_OLDER) {
  // Not seen yet: pools outside of V4 first, then V4 pools with the usual fees and no hooks, then the rest.
  const usual = new Set(['100/1', '500/10', '3000/60', '10000/200']);
  const score = (p) => (seen.has(p.pool) ? seen.get(p.pool) : p.kind !== 0 ? 3 : /^0x0+$/.test(p.hooks) ? (usual.has(`${p.fee}/${p.spacing}`) ? 2 : 1) : 1.5);
  const alive = olds.filter((p) => score(p) > 0);
  const list = alive.map((p, i) => ({ p, i, s: score(p) })).sort((x, y) => y.s - x.s || y.i - x.i);
  return { list: list.slice(0, max).map((x) => x.p), left: Math.max(0, alive.length - max), dead: olds.length - alive.length };
}

export async function main(chain, point, budget, { only, list } = {}) {
  const c = CHAINS[chain];
  mkdirSync(join(DIR, 'screen'), { recursive: true });
  const { pools, links } = list ?? await candidates(chain);
  const done = new Set(results(chain, point).map((r) => r.id));
  let n = 0;
  for (const p of pools) {
    if (done.has(p.id) || (only && !only.has(p.id))) continue;
    if (await cu() > budget) { console.log(`${chain} ${point}: stopped at the budget, ${pools.filter((x) => !done.has(x.id)).length} pools left`); return false; }
    const block = pointBlock(p, c, point);
    let { list: olds, left } = choose(p.older, new Map());
    let r, error;
    for (let size = olds.length; ; size = Math.floor(size / 3)) { // a call that is too much work is tried again with fewer older pools
      if (size < olds.length) { left += olds.length - size; olds = olds.slice(0, size); }
      try { r = await screen(chain, c, chain, p, olds, links.filter((l) => l.block < block), block); if (!r.failed) break; error = 'the search failed'; } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; error = e.message; }
      if (size <= 3) break;
    }
    done.add(p.id);
    appendFileSync(fileOf(chain, point), `${JSON.stringify({ id: p.id, block, olderAll: p.older.length, olderLeft: left, ...(r ?? {}), ...(error && (!r || r.failed) && { error }) })}\n`);
    if (++n % 100 === 0) console.log(`${chain} ${point}: ${n} done, ${pools.length - done.size} left`);
  }
  console.log(`${chain} ${point}: complete`);
  return true;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const [chain, point, budget] = process.argv.slice(2); await spent('1 to 3', `round trips on ${CHAINS[chain].name} at F + ${point}`, () => main(chain, point, Number(budget))); }
