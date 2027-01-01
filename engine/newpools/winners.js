// Who traded first in the new pools, as information only. It changes no class and no number of the gate.
//
//   node --max-old-space-size=4000 engine/newpools/winners.js robinhood      # after results.js and swaps.js. Needs the meter. Writes into winners.json
//
// For every candidate the first swap comes from the saved events. For the pools with the most profit its transaction is read too: whether it also traded an
// older pool of the same token, and what it paid for its place above the base fee. A payment inside the transaction to whoever makes the block would only be
// seen in a trace, so it is not claimed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { ask, hex, spent } from './rpc.js';
import { saved } from './results.js';
import { firstSwaps } from './swaps.js';

const MOST = 200; // transactions that are read
/// How far the first swap of a pool is from its first liquidity. first: { b, x } of the liquidity, swap: { b, x } or nothing.
export const distance = (first, swap, wait) => (!swap ? 'none seen' : swap.x === first.x ? 'same transaction' : swap.b === first.b ? 'same block' : swap.b <= first.b + wait ? 'up to F + L' : 'later');
/// Whether a receipt holds events of one of these older pools. older: { kind, pool }. A V4 pool is found by its ID in an event of the pool manager.
export const tradesOlder = (logs, older, manager) => { const v4 = new Set(older.filter((o) => o.kind === 0).map((o) => o.pool)), rest = new Set(older.filter((o) => o.kind !== 0).map((o) => o.pool)); return logs.some((l) => { const a = l.address.toLowerCase(); return a === manager ? v4.has(l.topics[1]) : rest.has(a); }); };
const count = (l) => Object.fromEntries(Object.entries(l.reduce((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));

async function main(chain) {
  const c = CHAINS[chain], { pools } = candidates(chain), P = new Map(pools.map((p) => [p.id, p])), swaps = firstSwaps(chain), won = saved(chain).pools.filter((p) => p.cls === 'PROFITABLE').sort((x, y) => y.net - x.net || (x.id < y.id ? -1 : 1));
  const far = (id) => distance(P.get(id).first, swaps.get(id), c.wait), rows = [], list = won.slice(0, MOST).filter((p) => swaps.has(p.id));
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < list.length) {
    const { id, net } = list[i++], p = P.get(id), s = swaps.get(id), r = await ask('eth_getTransactionReceipt', [s.x], chain), b = await ask('eth_getBlockByNumber', [hex(s.b), false], chain);
    rows.push({ pool: id, net, when: far(id), blocks: s.b - p.first.b, seconds: s.t - p.first.t, tx: s.x, from: r.from, caller: s.s, buysOther: BigInt(p.zeroIsQuote ? s.a0 : s.a1) < 0n, quoteRaw: BigInt(p.zeroIsQuote ? s.a0 : s.a1).toString(), older: tradesOlder(r.logs, p.older, c.manager), tipWei: ((BigInt(r.effectiveGasPrice) - BigInt(b.baseFeePerGas ?? 0)) * BigInt(r.gasUsed)).toString() });
  } }));
  rows.sort((x, y) => y.net - x.net || (x.pool < y.pool ? -1 : 1));
  const FILE = new URL('winners.json', import.meta.url), out = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  out[chain] = { candidates: count(pools.map((p) => far(p.id))), profitable: count(won.map((p) => far(p.id))), read: rows.length, alsoTradedAnOlderPool: rows.filter((r) => r.older).length, paidAboveTheBaseFee: rows.filter((r) => BigInt(r.tipWei) > 0n).length, tipWei: rows.reduce((s, r) => s + BigInt(r.tipWei), 0n).toString(), senders: new Set(rows.map((r) => r.from)).size, callers: count(rows.map((r) => r.caller)), pools: rows };
  writeFileSync(FILE, `${JSON.stringify(out, null, 1)}\n`);
  console.log(JSON.stringify({ ...out[chain], pools: undefined }, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('3', `first traders on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
