// Stage 0. Gives every Initialize event of the window one reason or the word candidate, and writes the list and its totals.
//
//   node engine/newpools/reconcile.js robinhood      # needs the meter for two block hashes. Writes events-<chain>.csv.gz and census.json
//
// The block and the log index name an event, so the list holds them, the first 16 digits of the pool ID and the reason. The full rows with keys and
// transaction hashes are too large for the repository. Their hash is in census.json.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { candidates } from './candidates.js';
import { chunksRead, rows } from './census.js';
import { CHAINS } from './chains.js';
import { ask, hex, spent } from './rpc.js';

/// What is wrong with a list of [from, to] in order that should cover a range exactly once. Empty when nothing is.
export function holes(parts, from, to) {
  const out = [];
  let at = from;
  for (const [a, b] of parts) { if (a > at) out.push([at, a - 1, 'missing']); if (a < at) out.push([a, Math.min(b, at - 1), 'twice']); at = Math.max(at, b + 1); }
  if (at <= to) out.push([at, to, 'missing']);
  return out;
}
const utc = (ts) => new Date(ts * 1000).toISOString().replace('.000Z', 'Z');

async function main(chain) {
  const c = CHAINS[chain];
  const { pools, reasons } = candidates(chain);
  const ok = new Map(pools.map((p) => [p.id, p]));
  const hash = createHash('sha256'), lines = [], count = {}, ids = new Set();
  let all = 0, twice = 0, firstSameTx = 0;
  for (const r of rows(chain)) {
    hash.update(`${JSON.stringify(r)}\n`);
    all++;
    if (ids.has(r.id)) twice++;
    ids.add(r.id);
    const why = r.bad ? 'malformed' : reasons.get(r.id) ?? (ok.has(r.id) ? 'candidate' : null);
    if (!why) throw new Error(`${r.id} has no reason`);
    count[why] = (count[why] ?? 0) + 1;
    if (ok.get(r.id)?.first.x === r.tx) firstSameTx++;
    lines.push(`${r.block},${r.log},${r.id.slice(2, 18)},${why}`);
  }
  const blocks = [];
  for (const n of [c.first, c.last]) { const b = await ask('eth_getBlockByNumber', [hex(n), false], chain); blocks.push({ number: n, hash: b.hash, time: utc(Number(b.timestamp)) }); }
  const FILE = new URL('census.json', import.meta.url);
  const out = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  out[chain] = { chainId: c.id, endpoint: c.scan.endpoint, blocks, chunks: chunksRead(chain).length, holes: holes(chunksRead(chain), c.first, c.last), events: all, poolIds: ids.size, twice, reasons: Object.fromEntries(Object.entries(count).sort((a, b) => b[1] - a[1])), candidatesWithLiquidityInTheSameTransaction: firstSameTx, sha256OfAllRows: hash.digest('hex') };
  if (Object.values(count).reduce((s, x) => s + x, 0) !== all) throw new Error('the reasons do not add up');
  writeFileSync(FILE, `${JSON.stringify(out, null, 1)}\n`);
  writeFileSync(new URL(`events-${chain}.csv.gz`, import.meta.url), gzipSync(`block,log_index,pool_id_start,reason\n${lines.join('\n')}\n`, { level: 9 }));
  console.log(JSON.stringify(out[chain], null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('0', `block hashes of ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
