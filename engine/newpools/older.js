// Stage 0. Reads the creation of every pool on Robinhood Chain that can be older than a new one: the V2, V3 and Aero factories from the first block
// of the chain on, and the Initialize events from before the window. Base is too long for this, see probe.js.
//
//   node engine/newpools/older.js      # needs the meter
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chunks, INITIALIZE, parse } from './census.js';
import { CHAINS } from './chains.js';
import { ask, DIR, hex, spent, viem } from './rpc.js';

const word = (data, i) => `0x${data.slice(2 + 64 * i, 66 + 64 * i)}`;
const address = (w) => `0x${w.slice(-40)}`.toLowerCase();
/// kind is the kind of the swap in test/newpools/NewPools.sol: 0 V4, 1 V3, 2 V2.
export const FACTORIES = [
  { name: 'uni-v3', kind: 1, address: '0x1f7d7550b1b028f7571e69a784071f0205fd2efa', topic: viem.toEventSelector('PoolCreated(address,address,uint24,int24,address)'), size: 10_000_000, row: (l) => ({ fee: Number(BigInt(l.topics[3])), pool: address(word(l.data, 1)) }) },
  { name: 'uni-v2', kind: 2, address: '0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f', topic: viem.toEventSelector('PairCreated(address,address,address,uint256)'), size: 2_000_000, row: (l) => ({ fee: 3000, pool: address(word(l.data, 0)) }) },
  { name: 'aero', kind: 1, address: '0xc63d7338c178e805c544b8f897066bd3bbcbe136', topic: viem.toEventSelector('PoolCreated(address,address,int24,address)'), size: 10_000_000, row: (l) => ({ spacing: Number(BigInt(l.topics[3])), pool: address(word(l.data, 0)) }) },
];
const FILE = join(DIR, 'older', 'robinhood.jsonl.gz');
/// { kind, name, pool, c0, c1, fee, spacing, hooks, block, log }. pool is the address, or the ID of a V4 pool.
export const older = () => gunzipSync(readFileSync(FILE)).toString().split('\n').filter(Boolean).map((l) => JSON.parse(l));

async function logs(endpoint, filter, [a, b]) {
  try { return await ask('eth_getLogs', [{ ...filter, fromBlock: hex(a), toBlock: hex(b) }], endpoint, { keep: false }); } catch (e) {
    if (a === b || /limit of \d+ CU/.test(e.message)) throw e;
    const mid = Math.floor((a + b) / 2);
    return [...await logs(endpoint, filter, [a, mid]), ...await logs(endpoint, filter, [mid + 1, b])];
  }
}
async function main() {
  const c = CHAINS.robinhood, out = [];
  for (const f of FACTORIES) {
    let n = 0;
    for (const part of chunks(1, c.last, f.size)) for (const l of await logs(c.scan.endpoint, { address: f.address, topics: [f.topic] }, part)) { out.push({ kind: f.kind, name: f.name, c0: address(l.topics[1]), c1: address(l.topics[2]), ...f.row(l), block: Number(l.blockNumber), log: Number(l.logIndex) }); n++; }
    console.log(f.name, n);
  }
  let n = 0;
  for (const part of chunks(1, c.first - 1, 1_000_000)) for (const l of await logs(c.scan.endpoint, { address: c.manager, topics: [INITIALIZE] }, part)) {
    const r = parse(l, part, c.manager);
    if (r.bad) throw new Error(`${r.id}: ${r.bad}`);
    out.push({ kind: 0, name: 'uni-v4', c0: r.c0, c1: r.c1, pool: r.id, fee: r.fee, spacing: r.spacing, hooks: r.hooks, block: r.block, log: r.log }); n++;
  }
  console.log('uni-v4 before the window', n);
  mkdirSync(join(DIR, 'older'), { recursive: true });
  writeFileSync(FILE, gzipSync(out.sort((x, y) => x.block - y.block || x.log - y.log).map((r) => JSON.stringify(r)).join('\n')));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && !existsSync(FILE)) await spent('0', 'pools on Robinhood Chain that can be older', main);
