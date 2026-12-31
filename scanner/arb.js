// The numbers of the arbitrage study, computed from what `npm run watch` saved. Pure code, no network.
import { median, mergeGaps, noSecondQuote } from './gaps.js';

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
// Only what was measured. Gaps without a second quote are counted apart by noSecondQuote().
const paid = (g) => (g.netUsd > 0 && !noSecondQuote(g) ? Math.max(0, g.netAtReaction) : 0);
const withoutMax = (xs) => sum(xs) - Math.max(0, ...xs);

/// $300 a month over 21 trading days.
export const RULE = { stillPaid: 14.3, rpcErrors: 0.05, reaction: { base: 5, robinhood: 10 } };

/// Counts and dollars of a list of merged gaps.
export function figures(gaps) {
  const open = gaps.filter((g) => g.lifetimeBlocks > 0);
  const paying = gaps.filter((g) => g.netUsd > 0);
  const still = gaps.map(paid);
  const unknown = gaps.filter(noSecondQuote);
  return {
    gaps: gaps.length, sameBlock: gaps.length - open.length, open: open.length,
    rpcErrors: open.filter((g) => g.netUsd === undefined && g.skipped === 'rpc error').length,
    skipped: open.filter((g) => g.netUsd === undefined && g.skipped !== 'rpc error').length,
    paying: paying.length, paper: sum(paying.map((g) => g.netUsd)), largest: Math.max(0, ...paying.map((g) => g.netUsd)),
    reachable: sum(gaps.map((g) => g.reachableNet)), stillPaid: sum(still), withoutLargest: withoutMax(still),
    unknown: unknown.length, unknownPaper: sum(unknown.map((g) => g.netUsd)), noPrice: gaps.filter((g) => g.netUsd === undefined).length,
    // As if every gap without a second quote still paid all of its paper profit.
    atMost: withoutMax(gaps.map((g) => (noSecondQuote(g) ? g.netUsd : paid(g)))),
    reaction: median(gaps.map((g) => g.reactionBlocks)), reactions: gaps.map((g) => g.reactionBlocks).filter(Number.isFinite),
  };
}

/// Still paid when quoted, taking the best route of every gap at the moment of the quote instead of the best one on paper.
export function stillPaidAnyRoute(rows) {
  const best = new Map();
  for (const r of rows) { const k = `${r.chain}|${r.openBlock}|${r.token.toLowerCase()}`; best.set(k, Math.max(best.get(k) ?? 0, paid(r))); }
  return sum([...best.values()]);
}

/// Everything about one chain in one run.
export function chainRun(rows) {
  const raw = rows.filter((r) => r.type === 'gap');
  const hb = rows.filter((r) => r.type === 'hb');
  const gaps = mergeGaps(raw);
  const stocks = gaps.filter((g) => g.session);
  const from = Date.parse(hb[0].t) - hb[0].seconds * 1000;
  return {
    from, to: Date.parse(hb.at(-1).t), minutes: sum(hb.map((x) => x.seconds)) / 60, discarded: sum(hb.map((x) => x.discarded)),
    all: figures(gaps), stocks: figures(stocks), sessions: [...new Set(stocks.map((g) => g.session))].map((s) => [s, figures(stocks.filter((g) => g.session === s))]),
    anyRoute: stillPaidAnyRoute(raw), top: [...gaps].filter((g) => g.netUsd > 0).sort((a, b) => b.netUsd - a.netUsd)[0], slow: slow(raw, hb), anyError: anyRouteError(raw), stockAnyError: anyRouteError(raw.filter((r) => r.session)),
  };
}

/// Minutes in which the error counter of the heartbeats went up, and the slowest quote. The counter holds errors of every kind, nearly
/// all of them quotes that ended in an RPC error.
export function slow(raw, hb) {
  const bad = hb.filter((h, i) => h.total.errors > (hb[i - 1]?.total.errors ?? 0));
  const worst = raw.reduce((m, r) => ((r.reactionBlocks ?? -1) > (m?.reactionBlocks ?? -1) ? r : m), null);
  return {
    errors: hb.at(-1).total.errors, minutes: bad.length, first: bad.length ? Date.parse(bad[0].t) - bad[0].seconds * 1000 : null, last: bad.length ? Date.parse(bad.at(-1).t) : null,
    worst: worst?.reactionBlocks ?? null, worstAt: worst && Date.parse(worst.t),
  };
}

/// Gaps that outlived their block and lost at least one route to an RPC error, even when another route of the same gap got a price.
export function anyRouteError(rows) {
  const key = (r) => `${r.chain}|${r.openBlock}|${r.token.toLowerCase()}`;
  const open = new Set(mergeGaps(rows).filter((g) => g.lifetimeBlocks > 0).map(key));
  return new Set(rows.filter((r) => r.skipped === 'rpc error' && open.has(key(r))).map(key)).size;
}

/// The rule for stock tokens, and whether a fail counts. A gap has an RPC error here when none of its routes got a price. `runs` is { base, robinhood } from chainRun().
export function judge(runs) {
  const chains = Object.entries(runs).map(([chain, r]) => {
    const errors = r.all.open ? r.all.rpcErrors / r.all.open : 0;
    return { chain, stillPaid: r.stocks.stillPaid, withoutLargest: r.stocks.withoutLargest, errors, reaction: r.all.reaction, limit: RULE.reaction[chain], inconclusive: errors > RULE.rpcErrors || r.all.reaction > RULE.reaction[chain] };
  });
  const total = sum(chains.map((c) => c.withoutLargest));
  const go = total >= RULE.stillPaid;
  // Missing second quotes could hide a pass. Then the run says nothing.
  const atMost = sum(Object.values(runs).map((r) => r.stocks.atMost));
  return { chains, total, atMost, go, verdict: go ? 'GO' : atMost >= RULE.stillPaid || chains.some((c) => c.inconclusive) ? 'INCONCLUSIVE' : 'NO-GO' };
}
