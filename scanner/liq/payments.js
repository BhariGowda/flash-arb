// What a winner paid the block builder: ETH and tokens sent to block.coinbase, inside the transaction or next to it.
import { TRANSFER } from './measure.js';
import { BudgetError, hex } from './rpc.js';

export const ETH = 'eth'; // the native coin in a list of token flows
const low = (a) => a?.toLowerCase();
const PAYS = new Set(['CALL', 'CREATE', 'CREATE2', 'SELFDESTRUCT']);

/// Every ETH transfer of a transaction from a callTracer answer, [from, to, wei]. A call that failed moved nothing, and
/// neither did anything inside it. DELEGATECALL repeats the value of its caller, so it does not count.
export function ethMoves(call, out = []) {
  if (!call || call.error) return out;
  if (PAYS.has(call.type) && call.value && BigInt(call.value) > 0n && call.to) out.push([low(call.from), low(call.to), call.value]);
  for (const c of call.calls ?? []) ethMoves(c, out);
  return out;
}

/// Every ETH transfer of a block, internal ones included: transaction -> [[from, to, wei]]. null when it could not be read.
export async function blockMoves(rpc, block) {
  const out = new Map();
  for (let pageKey; ;) {
    const got = await rpc.request('alchemy_getAssetTransfers', [{ fromBlock: hex(block), toBlock: hex(block), category: ['external', 'internal'], excludeZeroValue: true, maxCount: '0x3e8', ...(pageKey && { pageKey }) }],
      { via: 'main', slim: (g) => ({ more: g.pageKey ?? null, moves: g.transfers.map((t) => [t.hash, low(t.from), low(t.to), t.rawContract.value]) }) }).catch((e) => { if (e instanceof BudgetError) throw e; return null; });
    if (!got) return null;
    for (const [hash, ...m] of got.moves) { if (!out.has(hash)) out.set(hash, []); out.get(hash).push(m); }
    if (!got.more) return out;
    pageKey = got.more;
  }
}

/// Do two lists hold the same transfers? The order does not matter.
export const sameMoves = (a, b) => { const s = (l) => l.map(([f, t, v]) => `${f}${t}${BigInt(v)}`).sort().join(); return s(a) === s(b); };

/// The fee recipient of a block, its plain ETH transfers [hash, from, to, wei], and the contract calls [hash, from].
export const slimPlain = (b) => ({ miner: low(b.miner), calls: b.transactions.filter((t) => t.input !== '0x' || !t.to).map((t) => [t.hash, low(t.from)]), plain: b.transactions.filter((t) => t.input === '0x' && t.to && BigInt(t.value) > 0n).map((t) => [t.hash, low(t.from), low(t.to), t.value]) });

/// The other contract calls that a winner sent in the block of a liquidation. They can hold a payment too, so they are replayed.
export function otherCalls(txs, blocks) {
  const own = new Set(txs.map((t) => t.tx));
  const from = new Set(txs.map((t) => `${t.block}|${low(t.from)}`));
  return [...blocks].flatMap(([n, b]) => b.calls.filter(([hash, who]) => from.has(`${n}|${who}`) && !own.has(hash)).map(([hash, who]) => ({ hash, block: n, from: who })));
}

/// Which liquidation pays for which separate transfer to a builder. txs: [{ tx, block, index, from }]. A sender with several
/// liquidations in a block has the transfer charged to the first of them, whatever order the answers came in.
/// moves holds the replays of otherCalls. A replay that is missing makes the amount null, which means unknown.
export function sidePayments(txs, blocks, builders, others = [], moves = new Map()) {
  const first = new Map();
  for (const t of [...txs].sort((a, b) => a.block - b.block || a.index - b.index)) { const k = `${t.block}|${low(t.from)}`; if (!first.has(k)) first.set(k, t.tx); }
  const own = new Set(txs.map((t) => t.tx));
  const out = new Map();
  for (const [n, b] of blocks) for (const [hash, from, to, value] of b.plain) {
    const tx = first.get(`${n}|${from}`);
    if (tx && !own.has(hash) && (to === b.miner || builders.has(to))) out.set(tx, (out.get(tx) ?? 0n) + BigInt(value));
  }
  for (const o of others) {
    const tx = first.get(`${o.block}|${o.from}`);
    const m = moves.get(o.hash);
    if (!m) out.set(tx, null);
    else if (out.get(tx) !== null) for (const [from, to, v] of m) if (!builders.has(from) && builders.has(to)) out.set(tx, (out.get(tx) ?? 0n) + BigInt(v));
  }
  return out;
}

/// What builders received inside one transaction: { eth: wei, tokens: Map token -> raw amount }. Money they sent back is subtracted.
export function builderIncome(moves, receipt, builders) {
  let eth = 0n;
  for (const [from, to, v] of moves) { if (builders.has(to)) eth += BigInt(v); if (builders.has(from)) eth -= BigInt(v); }
  const tokens = new Map();
  for (const [a, topics, data] of receipt.logs) {
    if (topics[0] !== TRANSFER || topics.length !== 3 || data.length < 66) continue;
    const [from, to, v] = [`0x${topics[1].slice(26)}`, `0x${topics[2].slice(26)}`, BigInt(data.slice(0, 66))];
    const add = (x) => tokens.set(low(a), (tokens.get(low(a)) ?? 0n) + x);
    if (builders.has(to)) add(v);
    if (builders.has(from)) add(-v);
  }
  return { eth, tokens };
}

/// Dollars a winner paid to builders, { inside, side }, or { unknown: why }. Nothing counts as zero unless the replay of the
/// transaction and the list of transfers in its block were both read. price(token) gives dollars per raw unit or null.
export function paymentUsd({ moves, receipt, block, side, builders, ethUsd, price }) {
  if (!moves) return { unknown: 'no replay of the transaction' };
  if (!block?.miner || !block.plain) return { unknown: 'no list of transfers in the block' };
  if (side === null) return { unknown: 'another transaction of the sender could not be replayed' };
  const got = builderIncome(moves, receipt, builders);
  const sent = [...got.tokens].filter(([, v]) => v !== 0n);
  if (got.eth < 0n || sent.some(([, v]) => v < 0n)) return { unknown: 'a builder also paid into the transaction' };
  if (!(ethUsd > 0) && (got.eth || side)) return { unknown: 'no price for ETH' };
  const values = sent.map(([a, v]) => { const p = price(a); return p === null || p === undefined ? null : Number(v) * p; });
  if (values.includes(null)) return { unknown: 'a builder got a token without a price' };
  const wei = (v) => (v ? (Number(v) / 1e18) * ethUsd : 0);
  return { inside: wei(got.eth) + values.reduce((s, v) => s + v, 0), side: wei(side) };
}

/// Profit in cash. held is what the collateral that was not sold is worth. A profit that sits in it is not realized, a loss
/// that remains even with it is.
export function realized(kept, held) {
  if (kept === null || kept === undefined) return null;
  const cash = kept - held;
  return cash >= 0 ? cash : Math.min(0, kept);
}
