// Log order, gap lifetimes and the rules of the gaps report. Pure code, no network.
import { crossings } from './math.js';

const posKey = (l) => `${l.blockHash}|${l.logIndex}`;

/// Holds logs until their block is complete, then hands blocks over in (blockNumber, logIndex) order.
export class LogBuffer {
  constructor(holdMs) { this.holdMs = holdMs; this.reset(); }

  /// Forgets everything. Logs at or below `after` are already part of the snapshot.
  reset(after = -1) { this.blocks = new Map(); this.done = after; }

  /// 'ok', 'late' when that block was already handed over, or 'removed' when a handed-over log was undone.
  add(log, now) {
    const n = Number(log.blockNumber);
    if (n <= this.done) return log.removed ? 'removed' : 'late';
    const b = this.blocks.get(n) ?? { logs: new Map(), at: now };
    this.blocks.set(n, b);
    b.at = now;
    if (log.removed) b.logs.delete(posKey(log));
    else b.logs.set(posKey(log), log);
    return 'ok';
  }

  /// Blocks whose last log arrived at least holdMs ago. A newer block never overtakes an older one.
  take(now, all = false) {
    const out = [];
    for (const n of [...this.blocks.keys()].sort((x, y) => x - y)) {
      const b = this.blocks.get(n);
      if (!all && now - b.at < this.holdMs) break;
      this.blocks.delete(n);
      this.done = n;
      if (b.logs.size) out.push({ block: n, logs: [...b.logs.values()].sort((x, y) => Number(x.logIndex) - Number(y.logIndex)) });
    }
    return out;
  }

  /// Drops blocks the snapshot already covers.
  skipTo(block) {
    for (const n of this.blocks.keys()) if (n <= block) this.blocks.delete(n);
    this.done = Math.max(this.done, block);
  }

  get size() { return this.blocks.size; }
}

/// Consecutive logs of one transaction. Prices are compared between transactions, never inside one,
/// because an arbitrage moves pool A before pool B and would look like a gap halfway through.
export function byTx(logs) {
  const out = [];
  for (const l of logs) {
    if (out.at(-1)?.tx === l.transactionHash) out.at(-1).logs.push(l);
    else out.push({ tx: l.transactionHash, logs: [l] });
  }
  return out;
}

/// Follows which routes are crossed after fees, and when that started and stopped.
export class GapTracker {
  constructor() { this.pairs = new Map(); }

  /// Starts from a snapshot. Routes that are already crossed have an unknown opening block, so they are
  /// ignored until they close once. Returns the open gaps that were thrown away.
  seed(pairs) {
    const lost = this.open();
    this.pairs = new Map(pairs.map((p) => [p, new Map(crossings(p.pools).routes.map((r) => [routeKey(p, r), null]))]));
    return lost;
  }

  /// Fees changed on a timer, so no transaction opened or closed anything. Returns the gaps to discard.
  reseed(pair) {
    const old = this.pairs.get(pair) ?? new Map();
    const next = new Map();
    for (const r of crossings(pair.pools).routes) { const k = routeKey(pair, r); next.set(k, old.get(k) ?? null); }
    this.pairs.set(pair, next);
    return [...old].filter(([k, g]) => g && !next.has(k)).map(([, g]) => g);
  }

  /// Something happened to this pair at an unknown moment. Open gaps are lost, and crossed routes have to
  /// close once before they count again. Returns the lost gaps.
  forget(pair) {
    const lost = [...(this.pairs.get(pair)?.values() ?? [])].filter(Boolean);
    this.pairs.set(pair, new Map(crossings(pair.pools).routes.map((r) => [routeKey(pair, r), null])));
    return lost;
  }

  /// Call after each transaction that touched the pair. Best edge first in `opened`.
  update(pair, block, tx) {
    const open = this.pairs.get(pair);
    const now = new Map(crossings(pair.pools).routes.map((r) => [routeKey(pair, r), r]));
    const opened = [], closed = [];
    for (const [k, g] of open) {
      if (now.has(k)) continue;
      open.delete(k);
      if (g) closed.push(Object.assign(g, { closeBlock: block, closeTx: tx, lifetimeBlocks: block - g.openBlock }));
    }
    for (const [k, r] of now) {
      if (open.has(k)) continue;
      const g = { key: k, pair, route: r, openBlock: block, openTx: tx };
      open.set(k, g);
      opened.push(g);
    }
    return { opened, closed };
  }

  open() { return [...this.pairs.values()].flatMap((m) => [...m.values()].filter(Boolean)); }
}

export const routeKey = (pair, r) => `${pair.loan.sym}>${pair.token.sym}|${r.buy.label}>${r.sell.label}`;

// A quote is ready at openBlock + reactionBlocks, so our transaction lands one block later at best,
// and it has to be there before the block in which somebody else closes the gap.
export const reachable = (g) => g.netUsd > 0 && Number.isFinite(g.reactionBlocks) && g.lifetimeBlocks > g.reactionBlocks + 1;

/// One price move crosses many routes at once. Gaps with the same opening block and token count once.
export function mergeGaps(rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = `${r.chain}|${r.openBlock}|${String(r.token).toLowerCase()}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].map((g) => {
    const best = g.reduce((m, r) => {
      const [a, b] = [r.netUsd ?? -Infinity, m.netUsd ?? -Infinity];
      return a > b || (a === b && r.lifetimeBlocks > m.lifetimeBlocks) ? r : m;
    });
    return { ...best, routes: g.length, reachableNet: Math.max(0, ...g.filter(reachable).map((r) => r.netUsd)) };
  });
}

/// Paid on paper, but the same trade has no price at the block of the quote. What such a gap still paid is unknown, not zero.
export const noSecondQuote = (g) => g.netUsd > 0 && !Number.isFinite(g.netAtReaction);

/// The gaps with the most paper profit. A merged gap shows its best route, while its reachable money can come from another route of the
/// same gap, so the two are kept apart: `reachable` is about the route in the row.
export const topGaps = (gaps, n = 10) => gaps.filter((g) => g.netUsd > 0).sort((a, b) => b.netUsd - a.netUsd).slice(0, n)
  .map((g) => ({ route: g.route, openBlock: g.openBlock, lifetime: g.lifetimeBlocks, reaction: g.reactionBlocks, sizeUsd: g.sizeUsd, netUsd: g.netUsd, netAtReaction: g.netAtReaction, reachable: reachable(g), 'reachable $, any route': g.reachableNet }));

/// Why gaps have no quote: { reason: { gaps, routes } }. A merged gap only counts when none of its routes has one.
export function unsized(rows) {
  const out = {};
  const count = (list, k) => {
    for (const r of list) {
      if (r.netUsd !== undefined) continue;
      const why = (r.skipped ?? 'unknown').replace(/ on .*/, '');
      (out[why] ??= { gaps: 0, routes: 0 })[k]++;
    }
  };
  count(rows, 'routes');
  count(mergeGaps(rows), 'gaps');
  return out;
}

export const BUCKETS = ['same block', '1 block', '2 blocks', '3 to 5', '6 to 20', 'more than 20'];
export const bucket = (n) => BUCKETS[n < 1 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 5 ? 3 : n <= 20 ? 4 : 5];
export const histogram = (gaps) => {
  const h = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
  for (const g of gaps) h[bucket(g.lifetimeBlocks)]++;
  return h;
};
export const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null;
};
