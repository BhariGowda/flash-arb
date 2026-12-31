// The arithmetic of the study, without any I/O. Integer steps are the same as in Morpho Blue.
export const WAD = 10n ** 18n;
export const ORACLE_SCALE = 10n ** 36n;
const mulDown = (a, b, d) => (a * b) / d;
const mulUp = (a, b, d) => (a * b + d - 1n) / d;

/// Liquidation incentive factor in WAD: min(1.15, 1 / (0.3 * LLTV + 0.7)).
export function bonusFactor(lltv) {
  const max = 1_150_000_000_000_000_000n;
  const f = mulDown(WAD, WAD, WAD - mulDown(300_000_000_000_000_000n, WAD - lltv, WAD));
  return f < max ? f : max;
}

/// What a position owes, rounded up like Morpho does. m is the market after interest accrual.
export const debt = (shares, m) => (shares === 0n ? 0n : mulUp(shares, m.borrowAssets + 1n, m.borrowShares + 1_000_000n));

/// price is null when the oracle reverts. Nobody can liquidate then, so the position counts as safe.
export function isLiquidatable({ shares, collateral, market, price, lltv }) {
  if (shares === 0n || price === null) return false;
  return mulDown(mulDown(collateral, price, ORACLE_SCALE), lltv, WAD) < debt(shares, market);
}

/// The oracle price a liquidation used, worked out from its own numbers. null when they are too small to say.
export function impliedPrice(repaid, seized, lltv) {
  if (repaid < 10_000n || seized < 10_000n) return null;
  return mulDown(mulDown(repaid, bonusFactor(lltv), WAD), ORACLE_SCALE, seized);
}

// The first few blocks are checked one by one, because the verdict depends on 3 and 5. After that the steps double.
const STEPS = [1, 2, 3, 4, 5, 6];
/// Finds the first block of the unhealthy stretch that ends in the liquidation.
/// Usage: s = startSearch(block); while (next(s) !== null) feed(s, whether it was liquidatable at the end of that block).
export const startSearch = (block, limit = 1 << 25) => ({ block, limit, i: 0, bad: block, good: null, done: false });
export function next(s) {
  if (s.done) return null;
  if (s.good === null) {
    const back = s.i < STEPS.length ? STEPS[s.i] : 6 * 2 ** (s.i - STEPS.length + 1);
    if (back > s.limit || s.block - back < 1) { s.done = true; s.capped = true; return null; }
    return s.block - back;
  }
  if (s.bad - s.good <= 1) { s.done = true; return null; }
  return Math.floor((s.bad + s.good) / 2);
}
export function feed(s, liquidatable) {
  const n = next(s);
  if (liquidatable) { s.bad = n; if (s.good === null) s.i++; } else s.good = n;
}
/// bad is the first block at whose end the position could be liquidated. It equals the liquidation block when the
/// position was still safe one block earlier, and the delay is 0 then.
export const delayBlocks = (s) => s.block - s.bad;

/// Why a position became liquidatable between two states. before and after hold { shares, collateral, market, price }.
/// Each cause is tried on its own, starting from the state before.
export function trigger(before, after, lltv) {
  if (before.price === null && after.price !== null) return 'oracle came back';
  const base = { ...before, lltv };
  if (after.price !== null && after.price !== before.price && isLiquidatable({ ...base, price: after.price })) return 'oracle';
  if (after.shares !== before.shares || after.collateral !== before.collateral) {
    if (isLiquidatable({ ...base, shares: after.shares, collateral: after.collateral })) return 'user';
  }
  if (isLiquidatable({ ...base, market: after.market })) return 'interest';
  return isLiquidatable({ ...after, lltv }) ? 'mixed' : 'unknown';
}

/// Chains where a winner pays the block builder, so that every profit needs a measured payment.
export const PAYS_BUILDER = new Set(['ethereum']);
/// Profit after the payment to the builder. An unknown payment makes the profit unknown. Zero must have been measured.
export function afterPayment(chain, usd, x) {
  if (usd === null || !PAYS_BUILDER.has(chain)) return usd;
  return Number.isFinite(x.payUsd) ? usd - x.payUsd : null;
}

/// The user's rule for a liquidation that a newcomer had time to take.
export const MIN_DELAY = { ethereum: 1, base: 3, robinhood: 5 };
export const winnable = (chain, netUsd, delay) => netUsd !== null && delay !== null && netUsd > 0 && delay >= MIN_DELAY[chain];

/// Best way to spread quarters of an amount over pools. quotes[pool][k] is the output for (k + 1) quarters, or null.
export function bestSplit(quotes) {
  const n = quotes[0]?.length ?? 0;
  if (!n) return null;
  let best = [0n, ...Array(n).fill(null)];
  for (const q of quotes) {
    const now = [...best];
    for (let have = 0; have < n; have++) for (let k = 1; have + k <= n; k++) {
      if (best[have] === null || q[k - 1] === null || q[k - 1] === undefined) continue;
      const v = best[have] + q[k - 1];
      if (now[have + k] === null || v > now[have + k]) now[have + k] = v;
    }
    best = now;
  }
  return best[n] ?? null;
}

export const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
/// Share of the total that the n largest values hold. Losses do not count.
export function topShare(values, n) {
  const p = values.filter((x) => x > 0).sort((a, b) => b - a);
  const all = p.reduce((s, x) => s + x, 0);
  return all ? p.slice(0, n).reduce((s, x) => s + x, 0) / all : null;
}

/// Did the sender call the liquidator itself? A relay, a bundler or a shared executor in between sends for many people, so its senders say
/// nothing about who runs the liquidator. Without the called address only the auction transactions are known to come from a relay.
export function direct(x) {
  const L = x.liquidator.toLowerCase();
  return x.from.toLowerCase() === L || (x.to ? x.to.toLowerCase() === L : !x.sameTx);
}

/// Puts liquidator contracts that were called by the same sender together: address -> operator.
export function operators(events) {
  const up = new Map();
  const root = (a) => { while (up.has(a) && up.get(a) !== a) a = up.get(a); return a; };
  for (const x of events.filter(direct)) {
    const [a, b] = [root(x.liquidator.toLowerCase()), root(`from:${x.from.toLowerCase()}`)];
    up.set(b, a);
  }
  return new Map(events.map((x) => [x.liquidator.toLowerCase(), root(x.liquidator.toLowerCase())]));
}
