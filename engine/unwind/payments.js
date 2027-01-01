// What each real winner paid the block builder, computed again from the block data that the Ethereum study saved, and compared with its published number.
// Nothing counts as zero unless the list of ETH transfers of the whole block was read.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ask } from './rpc.js';

const RAW = '../../scanner/data/liq-eth/';
process.env.LIQ_READONLY = '1'; // the modules of the study must not write anything
process.env.LIQ_DIR = fileURLToPath(new URL(RAW, import.meta.url));
const { Cache } = await import('../../scanner/liq/rpc.js');
const { builderIncome, otherCalls, sidePayments } = await import('../../scanner/liq/payments.js');
const hex = (n) => `0x${n.toString(16)}`;

export const study = JSON.parse(readFileSync(new URL(`${RAW}results-ethereum.json`, import.meta.url), 'utf8'));
export const ethUsd = (time) => study.ethUsd[time.slice(0, 10)];

/// tx -> { wei, usd, savedUsd, evidence } or { unknown }. events: [{ tx, block, txIndex, time }].
export async function payments(events) {
  const cache = new Cache('rpc-ethereum');
  const read = (...k) => cache.get(Cache.key(k))?.ok ?? cache.get(Cache.key(k));
  const txs = [...new Map(events.map((e) => [e.tx, e])).values()];
  const out = new Map();
  const blocks = new Map(), moves = new Map();
  for (const n of new Set(txs.map((t) => t.block))) {
    const b = read('eth_getBlockByNumber', [hex(n), true], 'calls');
    if (b?.plain) blocks.set(n, b);
    const all = [];
    for (let pageKey; ;) {
      const got = read('alchemy_getAssetTransfers', [{ fromBlock: hex(n), toBlock: hex(n), category: ['external', 'internal'], excludeZeroValue: true, maxCount: '0x3e8', ...(pageKey && { pageKey }) }]);
      if (!got?.moves) { all.length = 0; moves.set(n, null); break; }
      all.push(...got.moves);
      if (!got.more) { const by = new Map(); for (const [h, ...m] of all) (by.get(h) ?? by.set(h, []).get(h)).push(m); moves.set(n, by); break; }
      pageKey = got.more;
    }
  }
  // Every fee recipient of the study counts as a builder, because a winner can also pay one that is not the one of this block.
  const miners = new Set([...new Set(study.events.map((e) => e.block))].map((n) => read('eth_getBlockByNumber', [hex(n), true], 'calls')?.miner).filter(Boolean));
  if (miners.size !== study.builders) throw new Error(`${miners.size} fee recipients, the study had ${study.builders}`);
  const real = await Promise.all(txs.map(async (t) => ({ ...t, receipt: await ask('eth_getTransactionReceipt', [t.tx]) })));
  const own = real.map((t) => ({ tx: t.tx, block: t.block, index: t.txIndex, from: t.receipt.from.toLowerCase() }));
  const others = otherCalls(own, blocks);
  const otherMoves = new Map(others.filter((o) => moves.get(o.block)).map((o) => [o.hash, moves.get(o.block).get(o.hash) ?? []]));
  const side = sidePayments(own, blocks, miners, others, otherMoves);
  for (const t of real) {
    const saved = study.events.filter((e) => e.tx === t.tx);
    const savedUsd = saved.reduce((s, e) => s + (e.payUsd ?? NaN), 0);
    const why = !blocks.has(t.block) ? 'no list of the transactions in the block' : !moves.get(t.block) ? 'no list of the ETH transfers in the block' : side.get(t.tx) === null ? 'another transaction of the winner could not be read' : null;
    if (why) { out.set(t.tx, { unknown: why }); continue; }
    const got = builderIncome(moves.get(t.block).get(t.tx) ?? [], { logs: t.receipt.logs.map((l) => [l.address, l.topics, l.data]) }, miners);
    const tokens = [...got.tokens].filter(([, v]) => v !== 0n);
    if (got.eth < 0n || tokens.length) { out.set(t.tx, { unknown: 'the builder moved tokens or paid something back' }); continue; }
    const wei = got.eth + (side.get(t.tx) ?? 0n);
    const usd = (Number(wei) / 1e18) * ethUsd(t.time);
    if (!(Math.abs(usd - savedUsd) <= 0.02 * Math.max(usd, savedUsd) + 0.01)) { out.set(t.tx, { unknown: `computed again as ${usd.toFixed(2)} dollars, published as ${savedUsd.toFixed(2)}` }); continue; }
    out.set(t.tx, { wei, usd: Math.max(usd, savedUsd), savedUsd, shareOf: saved.reduce((s, e) => s + e.repaidUsd, 0), evidence: `all ETH transfers of block ${t.block} (${[...moves.get(t.block).values()].reduce((s, m) => s + m.length, 0)}) and the token transfers of the transaction, fee recipient ${blocks.get(t.block).miner}` });
  }
  return out;
}
