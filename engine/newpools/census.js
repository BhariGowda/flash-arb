// Stage 0. Reads every Initialize event of the V4 pool manager in the window and keeps one compact row per event.
//
//   node engine/newpools/census.js robinhood base      # needs the meter. Can be stopped and started again
//
// The rows are too many for the repository. They are kept next to the counter of the meter, one file per chunk, and their hash goes into census.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CHAINS } from './chains.js';
import { ask, DIR, hex, RATE, spent, viem } from './rpc.js';

export const INITIALIZE = viem.toEventSelector('Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)');
const DATA = viem.parseAbiParameters('uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick');
const KEY = viem.parseAbiParameters('address, address, uint24, int24, address');
export const poolId = (k) => viem.keccak256(viem.encodeAbiParameters(KEY, [k.c0, k.c1, k.fee, k.spacing, k.hooks]));
const address = (t) => `0x${t.slice(26)}`;

/// The chunks of a range, without a gap and without an overlap.
export function chunks(from, to, size) {
  const out = [];
  for (let a = from; a <= to; a += size) out.push([a, Math.min(a + size - 1, to)]);
  return out;
}
/// One compact row of an Initialize log. Throws when the log is not what the filter asked for. bad names what is wrong inside it.
export function parse(log, [a, b], manager) {
  const n = Number(log.blockNumber);
  if (!(n >= a && n <= b) || log.removed || log.topics[0] !== INITIALIZE || log.address.toLowerCase() !== manager) throw new Error(`blocks ${a} to ${b}: a log that does not belong there`);
  if (log.topics.length !== 4 || log.data.length !== 2 + 5 * 64) return { block: n, tx: log.transactionHash, log: Number(log.logIndex), id: log.topics[1] ?? '', bad: 'malformed' };
  const [fee, spacing, hooks, sqrt, tick] = viem.decodeAbiParameters(DATA, log.data);
  const row = { block: n, ts: Number(log.blockTimestamp), tx: log.transactionHash, ti: Number(log.transactionIndex), log: Number(log.logIndex), id: log.topics[1], c0: address(log.topics[2]), c1: address(log.topics[3]), fee, spacing, hooks: hooks.toLowerCase(), sqrt: sqrt.toString(), tick };
  if (poolId(row) !== row.id) row.bad = 'the pool ID is not the hash of the key';
  return row;
}
const folder = (chain) => join(DIR, 'initialize', chain);
const fileOf = (chain, [a, b]) => join(folder(chain), `${a}-${b}.jsonl.gz`);
const files = (chain) => (existsSync(folder(chain)) ? readdirSync(folder(chain)) : []).filter((x) => x.endsWith('.gz')).sort((x, y) => parseInt(x) - parseInt(y));
/// All rows of a chain in chain order, and the chunks that are there.
export function* rows(chain) {
  for (const f of files(chain)) for (const l of gunzipSync(readFileSync(join(folder(chain), f))).toString().split('\n')) if (l) yield JSON.parse(l);
}
export const chunksRead = (chain) => files(chain).map((f) => f.match(/\d+/g).slice(0, 2).map(Number));
function save(chain, part, got) {
  const f = fileOf(chain, part);
  writeFileSync(`${f}.part`, gzipSync(got.sort((x, y) => x.block - y.block || x.log - y.log).map((r) => JSON.stringify(r)).join('\n')));
  renameSync(`${f}.part`, f);
}

const STEP = { 'base.thirdweb': 1000 }; // the most blocks that a node takes in one request
export async function readChunk(c, part, endpoint = c.scan.endpoint) {
  if (part[1] - part[0] >= (STEP[endpoint] ?? Infinity)) { const out = []; for (const p of chunks(part[0], part[1], STEP[endpoint])) out.push(...await readChunk(c, p, endpoint)); return out; }
  try {
    const logs = await ask('eth_getLogs', [{ address: c.manager, topics: [INITIALIZE], fromBlock: hex(part[0]), toBlock: hex(part[1]) }], endpoint, { keep: false });
    if (!Array.isArray(logs)) throw new Error(`blocks ${part}: no list of logs`);
    return logs.map((l) => parse(l, part, c.manager));
  } catch (e) {
    if (part[1] === part[0] || RATE.test(e.message) || !/too many|more than|exceed|size|timeout|large|aborted|invalid params/i.test(e.message) || /limit of \d+ CU/.test(e.message)) throw e;
    const mid = Math.floor((part[0] + part[1]) / 2); // too many logs for one answer
    return [...await readChunk(c, [part[0], mid], endpoint), ...await readChunk(c, [mid + 1, part[1]], endpoint)];
  }
}
export async function read(chain) {
  const c = CHAINS[chain];
  mkdirSync(folder(chain), { recursive: true });
  const all = chunks(c.first, c.last, c.scan.size);
  let n = 0;
  for (const [i, part] of all.entries()) {
    if (existsSync(fileOf(chain, part))) continue;
    const got = await readChunk(c, part);
    save(chain, part, got);
    if (++n % 50 === 0) console.log(`${chain}: ${i + 1} of ${all.length}, ${got.length} events in the last one`);
  }
  console.log(`${chain}: complete`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) for (const chain of process.argv.slice(2)) await spent('0', `Initialize events on ${CHAINS[chain].name}`, () => read(chain));
