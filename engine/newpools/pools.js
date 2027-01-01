// Stage 0 and 1. Puts the saved events together, without the network: when each pool got its first liquidity, what it holds, and which pools are older.
import { rows } from './census.js';
import { ZERO } from './chains.js';
import { asset, sides, staticReason } from './rules.js';

/// The first event that adds liquidity, or nothing. Events must be in chain order.
export const firstLiquidity = (changes) => changes.find((e) => BigInt(e.d) > 0n);
/// The first swap after the creation of the pool, or nothing.
export const firstSwap = (swaps) => [...swaps].sort((x, y) => x.b - y.b || x.l - y.l)[0];
export const before = (a, b) => a.block < b.block || (a.block === b.block && a.log < b.log);

/// Every pool of a list by its tokens, ETH and WETH as one. Each list is in chain order.
export class Index {
  constructor(c) { this.c = c; this.by = new Map(); }
  add(p) {
    for (const t of new Set([asset(p.c0, this.c), asset(p.c1, this.c)])) { if (!this.by.has(t)) this.by.set(t, []); this.by.get(t).push(p); }
  }
  /// Pools of a token that were created in an earlier block than `block`, without the pool itself.
  older(token, block, id) { return (this.by.get(asset(token, this.c)) ?? []).filter((p) => p.block < block && p.pool !== id); }
}
export const asPool = (r) => ({ kind: 0, name: 'uni-v4', c0: r.c0, c1: r.c1, pool: r.id, fee: r.fee, spacing: r.spacing, hooks: r.hooks, block: r.block, log: r.log });

/// Every Initialize event of a chain with its first liquidity: { ...row, reason, quote, other, zeroIsQuote, F, changes }.
export function* joined(chain, c, changesOf) {
  for (const r of rows(chain)) {
    const reason = staticReason(r, c);
    if (reason) { yield { ...r, reason }; continue; }
    const changes = changesOf.get(r.id) ?? [];
    const first = firstLiquidity(changes);
    yield { ...r, ...sides(r, c), changes, first, ...(first ? {} : { reason: 'noLiquidity' }) };
  }
}
export const isEth = (t, c) => t === ZERO || t === c.weth;
