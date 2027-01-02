// Who made the real round trips of real.json, as information only. It changes no class and no number of the gate. An address is not a person, and a link between
// addresses says nothing about a reason.
//
//   node --max-old-space-size=4000 engine/newpools/who.js groups      # from saved receipts only, no network. Which senders and contracts belong together
//   node --max-old-space-size=4000 engine/newpools/who.js launch      # needs the meter. The ten largest in block F: is the trader linked to who made the pool?
//
// Both write into who.json. Only Robinhood Chain has real.json.
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { rows } from './census.js';
import { CHAINS, ZERO } from './chains.js';
import { events, SWAP } from './pool-events.js';
import { ask, DIR, hex, spent, viem } from './rpc.js';
import { results } from './run.js';

const chain = 'robinhood', c = CHAINS[chain], OUT = new URL('who.json', import.meta.url), TOP = 10, MANY = 5;
const TRANSFER = viem.toEventSelector('Transfer(address,address,uint256)');
const SWAPS = new Set([SWAP, ...['Swap(address,address,int256,int256,uint160,uint128,int24)', 'Swap(address,uint256,uint256,uint256,uint256,address)', 'Swap(address,address,uint256,uint256,uint256,uint256)'].map((s) => viem.toEventSelector(s))]);
const low = (x) => x?.toLowerCase();
/// Who got the profit, as far as token transfers show it: the address whose quote tokens grew the most, when that is at least half of the profit. Pools and the pool
/// manager do not count. Nothing when the profit was paid in ETH itself, which leaves no event. usd(token, raw): what an amount is worth, or nothing for other tokens.
export function receiver(logs, grossUsd, usd, manager) {
  const pools = new Set([manager, ZERO, ...logs.filter((l) => SWAPS.has(l.topics[0])).map((l) => low(l.address))]), got = new Map();
  for (const l of logs) if (l.topics[0] === TRANSFER && l.topics.length === 3 && l.data.length >= 66) {
    const v = usd(low(l.address), BigInt(l.data.slice(0, 66)));
    if (v === undefined) continue;
    for (const [t, s] of [[l.topics[1], -1], [l.topics[2], 1]]) { const a = `0x${t.slice(26)}`; got.set(a, (got.get(a) ?? 0) + s * v); }
  }
  const [best] = [...got].filter(([a]) => !pools.has(a)).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  return best && grossUsd > 0 && best[1] >= grossUsd / 2 ? best[0] : undefined;
}
/// How many separate groups are left when two things with the same name in any list belong together. lists: [[name, ...]].
export function joined(lists) {
  const up = new Map(), root = (x) => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x))); x = up.get(x); } return x; };
  for (const l of lists) for (const x of l) { if (!up.has(x)) up.set(x, x); up.set(root(x), root(l[0])); }
  const size = new Map(); for (const l of lists) { const r = root(l[0]); size.set(r, (size.get(r) ?? 0) + 1); }
  return [...size.values()].sort((a, b) => b - a);
}
/// What the evidence says. same: the sender is the same. own: both used the same contract and few others do. shared: both used a contract that many use. paid: ETH or a quote
/// token went directly from one side to the other. other: only another token did. failed: a question had no answer.
export const verdictOf = ({ same, own, shared, paid, other, failed }) => (same || own || paid ? 'linked' : shared || other || failed ? 'not clear' : 'no link found');

const save = (k, v) => { const all = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}; all[k] = v; writeFileSync(OUT, `${JSON.stringify(all, null, 1)}\n`); };
const trips = () => JSON.parse(readFileSync(new URL('real.json', import.meta.url), 'utf8'))[chain].trips.filter((t) => t.counted);
async function saved(want) {
  const m = new Map();
  for await (const l of createInterface({ input: createReadStream(join(DIR, 'kept-eth_getTransactionReceipt.jsonl')) })) { const x = l.match(/0x[0-9a-f]{64}/)?.[0]; if (want.has(x)) m.set(x, JSON.parse(l).v); }
  return m;
}
function worth(price) { return (pool) => (t, v) => { const q = c.quotes[t]; return q ? Number(v) / 10 ** q.decimals * (q.usd ?? price.get(pool)) : undefined; }; }
async function read(list) {
  const r = await saved(new Set(list.map((t) => t.tx))), ids = new Set(list.map((t) => t.pool)), price = new Map(results(chain, 'L').filter((x) => ids.has(x.id)).map((x) => [x.id, x.ethUsd])), usd = worth(price);
  return list.map((t) => { if (!r.has(t.tx)) throw new Error(`${t.tx}: no saved receipt`); return { ...t, index: Number(r.get(t.tx).transactionIndex), receiver: receiver(r.get(t.tx).logs, t.grossUsd, usd(t.pool), c.manager) }; });
}
async function groups() {
  const l = await read(trips()), seen = l.filter((t) => t.receiver), count = (f) => new Set(l.map(f)).size;
  const sets = {
    receiver: joined(seen.map((t) => [`r${t.receiver}`])), senderAndReceiver: joined(l.map((t) => [`a${t.from}`, ...(t.receiver ? [`a${t.receiver}`] : [])])),
    all: joined(l.map((t) => [`a${t.from}`, `a${t.to}`, ...(t.receiver ? [`a${t.receiver}`] : [])])),
  };
  const users = Map.groupBy(l, (t) => t.to), money = (x) => x.reduce((s, t) => s + t.netUsd, 0), big = [...users].map(([to, x]) => ({ contract: to, trips: x.length, senders: new Set(x.map((t) => t.from)).size, netUsd: money(x) }));
  save('groups', { roundTrips: l.length, senders: count((t) => t.from), contracts: count((t) => t.to), receiverSeen: seen.length, receivers: new Set(seen.map((t) => t.receiver)).size, receiverIsSender: seen.filter((t) => t.receiver === t.from).length, receiverIsContract: seen.filter((t) => t.receiver === t.to).length,
    groups: Object.fromEntries(Object.entries(sets).map(([k, s]) => [k, { groups: s.length, largest: s.slice(0, 5) }])), contractsWithSeveralSenders: big.filter((x) => x.senders > 1).length, codesSaved: 0, largestContracts: big.sort((a, b) => b.netUsd - a.netUsd).slice(0, 5) });
  console.log(JSON.stringify({ ...JSON.parse(readFileSync(OUT, 'utf8')).groups }, null, 1));
}
async function launch() {
  const all = trips(), list = await read(all.filter((t) => t.after === 0).slice(0, TOP)), ids = new Set(list.map((t) => t.pool)), made = new Map(), first = new Map();
  for (const r of rows(chain)) if (ids.has(r.id)) made.set(r.id, r.tx);
  for (const e of events(chain)) if (ids.has(e.p) && BigInt(e.d) > 0n && !first.has(e.p)) first.set(e.p, e.x);
  const users = (to) => new Set(all.filter((t) => t.to === to).map((t) => t.from)).size;
  const transfers = async (from, to) => (await ask('alchemy_getAssetTransfers', [{ fromBlock: '0x0', toBlock: hex(c.last), fromAddress: from, toAddress: to, category: ['external', 'internal', 'erc20'], excludeZeroValue: true, maxCount: '0x64' }], chain)).transfers.map((x) => ({ from, to, tx: x.hash, block: Number(x.blockNum), asset: x.asset, value: x.value, money: x.category !== 'erc20' || low(x.rawContract?.address) in c.quotes }));
  const out = await Promise.all(list.map(async (t) => {
    const [mk, lq] = await Promise.all([made.get(t.pool), first.get(t.pool)].map((x) => ask('eth_getTransactionReceipt', [x], chain)));
    const theirs = [...new Set([mk.from, lq.from].map(low))], mine = [...new Set([t.from, t.to, t.receiver].filter(Boolean).map(low))], tools = [...new Set([mk.to, lq.to].filter(Boolean).map(low))];
    let failed = 0;
    const moved = (await Promise.all(mine.flatMap((a) => theirs.filter((b) => a !== b).flatMap((b) => [transfers(a, b), transfers(b, a)].map((p) => p.catch((e) => { if (/limit of \d+ CU/.test(e.message)) throw e; failed++; return []; })))))).flat();
    const sameTool = tools.includes(low(t.to)), e = { same: theirs.includes(low(t.from)) || theirs.includes(t.receiver), own: sameTool && users(t.to) < MANY, shared: sameTool && users(t.to) >= MANY, paid: moved.some((x) => x.money), other: moved.some((x) => !x.money), failed: failed > 0 };
    return { pool: t.pool, tx: t.tx, block: t.block, netUsd: t.netUsd, trader: t.from, contract: t.to, receiver: t.receiver ?? null, sendersOfThatContract: users(t.to), creation: { tx: made.get(t.pool), from: mk.from, to: mk.to, block: Number(mk.blockNumber) }, liquidity: { tx: first.get(t.pool), from: lq.from, to: lq.to, index: Number(lq.transactionIndex) }, placesBehind: t.index - Number(lq.transactionIndex), sameTransaction: t.tx === first.get(t.pool), evidence: e, transfers: moved.length, transfersShown: moved.slice(0, 5), says: verdictOf(e) };
  }));
  save('launch', out);
  for (const x of out) console.log(JSON.stringify({ pool: x.pool.slice(0, 10), net: +x.netUsd.toFixed(2), behind: x.placesBehind, says: x.says, ...x.evidence, n: x.transfers, sameBlock: x.creation.block === x.block, lqFrom: x.liquidity.from.slice(0, 10), mkFrom: x.creation.from.slice(0, 10), lqTo: x.liquidity.to?.slice(0, 10), trader: x.trader.slice(0, 10), rec: x.receiver?.slice(0, 10), shown: x.transfersShown.slice(0, 2).map((y) => [y.from.slice(0, 8), y.to.slice(0, 8), y.asset, y.value, y.block - x.block]) }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await (process.argv[2] === 'launch' ? spent('3', `who made the largest round trips in block F on ${c.name}`, launch) : groups());
