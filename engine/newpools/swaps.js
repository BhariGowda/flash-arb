// Stage 0. Finds the first swap of every new pool that passes the rules on hooks, fee and quote asset and got liquidity.
//
//   node engine/newpools/swaps.js robinhood      # needs the meter and the finished liquidity events. Can be stopped and started again
//
// A chunk asks for the pools whose first liquidity came in it and for the newest ones without a swap so far, 990 in all. A pool that is pushed out of this
// list counts as "no swap seen", not as "never traded".
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chunks } from './census.js';
import { CHAINS } from './chains.js';
import { events, get, SWAP } from './pool-events.js';
import { DIR, spent } from './rpc.js';

const MANY = 990;
const folder = (chain) => join(DIR, 'swaps', chain);
const load = (f) => gunzipSync(readFileSync(f)).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l));
/// pool ID -> its first swap. Only the first one of a list in chain order is kept.
export function firstOf(list) {
  const m = new Map();
  for (const e of [...list].sort((x, y) => x.b - y.b || x.l - y.l)) if (!m.has(e.p)) m.set(e.p, e);
  return m;
}
export const firstSwaps = (chain) => firstOf(readdirSync(folder(chain)).filter((x) => x.endsWith('.gz')).flatMap((f) => load(join(folder(chain), f))));
/// The list of pools to ask for in the next chunk: the new ones always, then the newest of the others.
export const waitingList = (old, born, max = MANY) => [...old, ...born].slice(-Math.max(max, born.length));

export async function read(chain) {
  const c = CHAINS[chain], size = c.scan.size, all = chunks(c.first, c.last, size), born = all.map(() => []), seen = new Set();
  mkdirSync(folder(chain), { recursive: true });
  for (const e of events(chain)) if (BigInt(e.d) > 0n && !seen.has(e.p)) { seen.add(e.p); born[Math.floor((e.b - c.first) / size)].push(e.p); }
  let waiting = [], n = 0;
  for (const [i, part] of all.entries()) {
    waiting = waitingList(waiting, born[i]);
    const file = join(folder(chain), `${part[0]}-${part[1]}.jsonl.gz`);
    let first;
    if (existsSync(file)) first = firstOf(load(file));
    else {
      const got = [];
      for (let k = 0; k < waiting.length; k += MANY) { const some = waiting.slice(k, k + MANY); got.push(...firstOf(await get(c, part, [SWAP], some, new Set(some))).values()); }
      first = firstOf(got);
      writeFileSync(`${file}.part`, gzipSync([...first.values()].map((e) => JSON.stringify(e)).join('\n')));
      renameSync(`${file}.part`, file);
      if (++n % 50 === 0) console.log(`${chain} first swaps: ${i + 1} of ${all.length}, ${waiting.length} pools asked for, ${first.size} found in the last one`);
    }
    waiting = waiting.filter((id) => !first.has(id));
  }
  console.log(`${chain} first swaps: complete`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('0', `first swaps on ${CHAINS[process.argv[2]].name}`, () => read(process.argv[2]));
