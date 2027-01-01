// Stage 2, second part. What the real winners did with the collateral: sold in the same transaction, put back into Morpho, or kept.
// Kept tokens are followed for 30 days by looking for changes of the holder's balance. Going out and coming back between two samples is not seen.
//
//   node engine/unwind/winners.js            # writes engine/unwind/winners.json
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { events, TOKENS, TRANSFER } from './events.js';
import { ask, cu, hex, viem } from './rpc.js';
import { MORPHO, multi } from './simulate.js';

const DAYS30 = 216_000; // blocks
const LAST = 26_756_000;
const EVERY = 7_200; // blocks between two samples, one day
const GRID = Array.from({ length: 62 }, (_, i) => 26_317_000 + i * EVERY).filter((b) => b < LAST);
const low = (a) => a.toLowerCase();
const addr = (t) => `0x${t.slice(26)}`;

/// Net change of one token per address in a receipt.
export function flows(receipt, token) {
  const net = new Map();
  for (const l of receipt.logs) {
    if (low(l.address) !== low(token) || l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
    const v = BigInt(l.data.slice(0, 66));
    net.set(addr(l.topics[1]), (net.get(addr(l.topics[1])) ?? 0n) - v);
    net.set(addr(l.topics[2]), (net.get(addr(l.topics[2])) ?? 0n) + v);
  }
  return new Map([...net].filter(([, v]) => v !== 0n));
}

/// Every block between two samples in which a balance changed, as far as the samples show it. balance(block) is asked for all holders at once.
async function changes(balance, at) {
  const v = await Promise.all(at.map(balance));
  const look = async (lo, hi, a, b) => {
    if (a === b) return [];
    if (hi - lo <= 1) return [{ block: hi, before: a, after: b }];
    const mid = (lo + hi) >> 1;
    const m = await balance(mid);
    return [...await look(lo, mid, a, m), ...await look(mid, hi, m, b)];
  };
  return (await Promise.all(at.slice(1).map((hi, i) => look(at[i], hi, v[i], v[i + 1])))).flat();
}

/// What came with an outgoing transfer: the other side of it and every other token the holder or the sender got in that transaction.
async function describe(token, holder, c) {
  const logs = await ask('eth_getLogs', [{ address: token, fromBlock: hex(c.block), toBlock: hex(c.block), topics: [TRANSFER] }]);
  const mine = logs.filter((l) => addr(l.topics[1]) === holder || addr(l.topics[2]) === holder);
  const out = [];
  for (const tx of [...new Set(mine.map((l) => l.transactionHash))]) {
    const r = await ask('eth_getTransactionReceipt', [tx]);
    const got = {};
    for (const t of new Set(r.logs.filter((l) => l.topics[0] === TRANSFER && l.topics.length === 3).map((l) => low(l.address)))) for (const who of new Set([holder, low(r.from)])) { const v = flows(r, t).get(who); if (v) got[`${who === holder ? 'holder' : 'sender'} ${t}`] = v; }
    out.push({ tx, from: low(r.from), to: r.to && low(r.to), counterparties: [...new Set(mine.filter((l) => l.transactionHash === tx).map((l) => (addr(l.topics[1]) === holder ? addr(l.topics[2]) : addr(l.topics[1]))))], net: got });
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const start = await cu();
  const list = await events();
  const what = [], kept = new Map();
  for (const e of list) {
    const r = await ask('eth_getTransactionReceipt', [e.tx]);
    const net = flows(r, e.collateral.address);
    const back = net.get(low(MORPHO)) ?? 0n;
    const same = list.filter((x) => x.tx === e.tx).reduce((s, x) => s + x.seized, 0n);
    const holders = [...net].filter(([a, v]) => v > 0n && a !== low(MORPHO));
    // A pool or the token itself is not a holder. Pools are known from the routes, and a burn shows as the zero address.
    const keepers = holders.filter(([a]) => !TOKENS[e.collateral.symbol].venues.has(a));
    const resupplied = same + back; // what came back to Morpho in the same transaction
    what.push({ id: e.id, seizedInTransaction: same, resupplied, soldTo: holders.filter(([a]) => TOKENS[e.collateral.symbol].venues.has(a)).map(([a, v]) => [a, v]), kept: keepers.map(([a, v]) => [a, v]) });
    for (const [a, v] of keepers) { const k = `${e.collateral.symbol}|${a}`; const x = kept.get(k) ?? { symbol: e.collateral.symbol, token: e.collateral.address, holder: a, first: e.block, last: e.block, got: 0n, blocks: [], txs: new Set() }; if (!x.txs.has(e.tx)) { x.got += v; x.txs.add(e.tx); x.blocks.push(e.block); } x.last = Math.max(x.last, e.block); kept.set(k, x); }
  }
  const abi = viem.parseAbi(['function balanceOf(address) view returns (uint256)']);
  const follow = (all) => {
    const seen = new Map();
    const at = (block) => { if (!seen.has(block)) seen.set(block, multi(all.map((k) => [k.token, abi, [k.holder]]), block)); return seen.get(block); };
    // A sample a day, and one right after every time the holder got tokens, so that a quick sale is seen too.
    const grid = (k, to) => [...new Set([...k.blocks, ...GRID.filter((b) => b > k.first && b < to), to])].sort((a, b) => a - b);
    return Promise.all(all.map(async (k, n) => {
      const to = Math.min(k.last + DAYS30, LAST);
      const balance = async (b) => (await at(b))[n];
      const moved = await changes(balance, grid(k, to));
      const moves = [];
      for (const c of moved) if (c.after < c.before) moves.push({ block: c.block, out: c.before - c.after, transactions: await describe(k.token, k.holder, c) });
      return { ...k, txs: [...k.txs], followedTo: to, balanceAtEnd: await balance(to), incoming: moved.filter((c) => c.after > c.before).length, moves };
    }));
  };
  const followed = await follow([...kept.values()]);
  // One more step: tokens that went to another wallet without anything coming back.
  const passed = new Map();
  for (const f of followed) for (const m of f.moves) for (const t of m.transactions) {
    const back = Object.entries(t.net).some(([k, v]) => v > 0n && !k.endsWith(low(f.token)));
    const to = t.counterparties.filter((c) => c !== low(MORPHO) && !TOKENS[f.symbol].venues.has(c) && !kept.has(`${f.symbol}|${c}`));
    if (back || to.length !== 1 || m.out < 10n ** 18n) continue;
    const k = `${f.symbol}|${to[0]}`;
    const x = passed.get(k) ?? { symbol: f.symbol, token: f.token, holder: to[0], from: f.holder, first: m.block, last: f.last, got: 0n, blocks: [], txs: new Set() };
    x.got += m.out; x.txs.add(t.tx); x.blocks.push(m.block); passed.set(k, x);
  }
  const second = passed.size ? await follow([...passed.values()]) : [];
  writeFileSync(new URL('winners.json', import.meta.url), `${JSON.stringify({ what: 'what the winners did with the seized collateral. Not atomic when kept, and never counted', followedBlocks: DAYS30, sampledEveryBlocks: EVERY, events: what, followed, passedOn: second, cu: (await cu()) - start }, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 1)}\n`);
  for (const f of [...followed, ...second]) console.log(`${f.from ? '  passed on: ' : ''}${f.symbol} ${f.holder.slice(0, 10)} got ${(+viem.formatEther(f.got)).toFixed(4)} in ${f.txs.length} tx, at the end ${(+viem.formatEther(f.balanceAtEnd)).toFixed(4)}, moves: ${f.moves.map((m) => `${m.block} -${(+viem.formatEther(m.out)).toFixed(4)}`).join(', ') || 'none'}`);
  console.log('CU', (await cu()) - start);
}
