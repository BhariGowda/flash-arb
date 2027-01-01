// Stage 0. Reads the liquidity changes of the pools that pass the rules on hooks, fee and quote asset.
//
//   node engine/newpools/pool-events.js robinhood base      # needs the meter and a finished census. Can be stopped and started again
//
// The event has the pool ID as an indexed field, so a request names the IDs. A chunk asks for the pools that were created in it, for those whose first
// liquidity came in the chunk before, and for the newest ones that still have no liquidity, 1,000 pools in all. A pool that is pushed out of this
// list without liquidity is looked at again at the end of the window (late.js).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chunks, rows } from './census.js';
import { CHAINS } from './chains.js';
import { staticReason } from './rules.js';
import { ask, DIR, hex, RATE, spent, viem } from './rpc.js';

export const MODIFY = viem.toEventSelector('ModifyLiquidity(bytes32,address,int24,int24,int256,bytes32)');
export const SWAP = viem.toEventSelector('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)');
const M = viem.parseAbiParameters('int24 lower, int24 upper, int256 delta, bytes32 salt');
const S = viem.parseAbiParameters('int128 a0, int128 a1, uint160 sqrt, uint128 liquidity, int24 tick, uint24 fee');

export function parseEvent(log, [a, b], manager, ids) {
  const n = Number(log.blockNumber);
  if (!(n >= a && n <= b) || log.removed || log.address.toLowerCase() !== manager || !ids.has(log.topics[1])) throw new Error(`blocks ${a} to ${b}: a log that does not belong there`);
  const e = { b: n, t: Number(log.blockTimestamp), i: Number(log.transactionIndex), l: Number(log.logIndex), x: log.transactionHash, p: log.topics[1], s: `0x${log.topics[2].slice(26)}` };
  if (log.topics[0] === MODIFY) { const [lower, upper, delta] = viem.decodeAbiParameters(M, log.data); return { ...e, k: 'm', lo: lower, up: upper, d: delta.toString() }; }
  if (log.topics[0] !== SWAP) throw new Error('an event of another kind');
  const [a0, a1, sqrt, liquidity, tick, fee] = viem.decodeAbiParameters(S, log.data);
  return { ...e, k: 's', a0: a0.toString(), a1: a1.toString(), q: sqrt.toString(), L: liquidity.toString(), tick, fee };
}
const folder = (chain) => join(DIR, 'events', chain);
export function* events(chain) {
  for (const f of readdirSync(folder(chain)).filter((x) => x.endsWith('.gz')).sort((x, y) => parseInt(x) - parseInt(y))) for (const l of gunzipSync(readFileSync(join(folder(chain), f))).toString().split('\n')) if (l) yield JSON.parse(l);
}
const IDS = 990; // pool IDs in one request. A node takes 1,000 values in all
export async function get(c, part, topics, ids, set) {
  try {
    const logs = await ask('eth_getLogs', [{ address: c.manager, topics: [topics, ids], fromBlock: hex(part[0]), toBlock: hex(part[1]) }], c.scan.logs ?? c.scan.endpoint, { keep: false });
    if (!Array.isArray(logs)) throw new Error(`blocks ${part}: no list of logs`);
    return logs.map((l) => parseEvent(l, part, c.manager, set));
  } catch (e) {
    if (part[1] === part[0] || RATE.test(e.message) || !/too many|more than|exceed|limit|size|timeout|large|aborted/i.test(e.message) || /limit of \d+ CU/.test(e.message)) throw e;
    const mid = Math.floor((part[0] + part[1]) / 2);
    return [...await get(c, [part[0], mid], topics, ids, set), ...await get(c, [mid + 1, part[1]], topics, ids, set)];
  }
}
export async function read(chain, { size = CHAINS[chain].scan.size, want = () => true } = {}) {
  const c = CHAINS[chain];
  mkdirSync(folder(chain), { recursive: true });
  const all = chunks(c.first, c.last, size);
  const born = all.map(() => []);
  for (const r of rows(chain)) if (!staticReason(r, c) && want(r)) born[Math.floor((r.block - c.first) / size)].push(r.id);
  let waiting = []; // { id, done: the chunk of the first liquidity }
  let n = 0;
  for (const [i, part] of all.entries()) {
    waiting = [...waiting.filter((w) => w.done === undefined || w.done === i - 1), ...born[i].map((id) => ({ id }))].slice(-Math.max(IDS, born[i].length));
    const file = join(folder(chain), `${part[0]}-${part[1]}.jsonl.gz`);
    let got;
    if (existsSync(file)) got = gunzipSync(readFileSync(file)).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    else {
      const ids = waiting.map((w) => w.id);
      got = [];
      for (let k = 0; k < ids.length; k += IDS) { const some = ids.slice(k, k + IDS); got.push(...await get(c, part, [MODIFY], some, new Set(some))); }
      got.sort((x, y) => x.b - y.b || x.l - y.l);
      writeFileSync(`${file}.part`, gzipSync(got.map((r) => JSON.stringify(r)).join('\n')));
      renameSync(`${file}.part`, file);
      if (++n % 20 === 0) console.log(`${chain}: ${i + 1} of ${all.length}, ${ids.length} pools asked for, ${waiting.filter((w) => w.done === undefined).length} without liquidity, ${got.length} events in the last one`);
    }
    const byId = new Map(waiting.map((w) => [w.id, w]));
    for (const e of got) if (e.k === 'm' && BigInt(e.d) > 0n) { const w = byId.get(e.p); if (w && w.done === undefined) w.done = i; }
  }
  console.log(`${chain}: complete`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) for (const chain of process.argv.slice(2)) await spent('0', `liquidity and swaps of new pools on ${CHAINS[chain].name}`, () => read(chain));
