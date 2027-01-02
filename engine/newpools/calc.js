// The sums of this study. No network and no file, so every rule can be tested with numbers that can be checked by hand.
import { WINDOW } from './chains.js';

export const BAR = 300; // dollars a month
export const MIN_BOUND = 5; // dollars
export const DAY = 86_400;
const Q96 = 2 ** 96;

/// The square root of the price at a tick, as a plain number.
export const sqrtAt = (tick) => Math.pow(1.0001, tick / 2);
export const sqrtOf = (x96) => Number(BigInt(x96)) / Q96;

/// The raw tokens that a position holds at a price. Plain numbers: good to about 12 digits, and a bound needs far fewer.
export function held(liquidity, lower, upper, sqrt) {
  const [a, b] = [sqrtAt(lower), sqrtAt(upper)];
  const s = Math.min(Math.max(sqrt, a), b);
  return [liquidity * (1 / s - 1 / b), liquidity * (s - a)];
}
/// The raw tokens of all positions together. changes: { lo, up, d } of every liquidity event up to the block, d is the signed liquidity.
export function holdings(changes, sqrt) {
  const open = new Map();
  for (const c of changes) { const k = `${c.lo}|${c.up}`; open.set(k, (open.get(k) ?? 0n) + BigInt(c.d)); }
  let [a, b] = [0, 0];
  for (const [k, l] of open) { if (l <= 0n) continue; const [lo, up] = k.split('|').map(Number); const [x, y] = held(Number(l), lo, up, sqrt); a += x; b += y; }
  return [a, b];
}

/// The most a round trip through the new pool can win, in dollars. quote: tokens of the quote side it holds, other: tokens of the other side it holds,
/// price: dollars per token of the other side at the best older pool. null when one of them is not known.
export function bound({ quote, quoteUsd, other, price }) {
  if ([quote, quoteUsd, other].some((x) => !Number.isFinite(x))) return null;
  if (other > 0 && !Number.isFinite(price)) return null;
  return Math.max(quote * quoteUsd, other > 0 ? other * price : 0);
}

const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
export const isCalm = (ts) => !WINDOW.crash.includes(day(ts));
export const month = (ts) => new Date(ts * 1000).toISOString().slice(0, 7);
export const perMonth = (usd) => (usd / WINDOW.calmDays) * 30;
const sum = (l) => l.reduce((s, x) => s + x, 0);

/// The three numbers of the gate from a list of { ts, usd } of calm events that won. The largest is taken out once, then all three use the same rest.
export function three(events) {
  const won = events.filter((e) => e.usd > 0).sort((x, y) => y.usd - x.usd);
  const rest = won.slice(1);
  return {
    events: won.length, all: sum(won.map((e) => e.usd)), largest: won[0]?.usd ?? 0, rest: sum(rest.map((e) => e.usd)),
    a: perMonth(sum(rest.map((e) => e.usd))), b: sum(rest.filter((e) => month(e.ts) === '2026-11').map((e) => e.usd)), c: sum(rest.filter((e) => month(e.ts) === '2026-12').map((e) => e.usd)),
  };
}

export const OPEN = ['UNKNOWN', 'NOT CHECKED']; // classes that leave a question open
export const CLASSES = ['PROFITABLE', 'NOT PROFITABLE', 'DROPPED', 'NO OLDER ROUTE', 'NOT SELLABLE', ...OPEN];
/// What a pool counts with in the gate.
export const counted = (p) => (p.cls === 'PROFITABLE' ? p.net : 0);

/// The verdict. pools: every eligible pool with { id, ts, cls, net, bound }. bound is null when there is none.
export function gate(pools) {
  for (const p of pools) {
    if (!CLASSES.includes(p.cls)) throw new Error(`${p.id}: class ${p.cls}`);
    if (p.cls === 'PROFITABLE' && !(p.net > 0)) throw new Error(`${p.id}: profitable without a profit`);
    if (p.cls === 'DROPPED' && !(Number.isFinite(p.bound) && p.bound < MIN_BOUND)) throw new Error(`${p.id}: dropped with a bound of ${p.bound}`);
  }
  // The ID is a hash of both tokens, the fee, the spacing and the hooks, so pools on two chains can have the same one.
  if (new Set(pools.map((p) => `${p.chain}|${p.id}`)).size !== pools.length) throw new Error('a pool is there twice');
  const calm = pools.filter((p) => isCalm(p.ts));
  const now = three(calm.map((p) => ({ ts: p.ts, usd: counted(p) })));
  const best = three(calm.map((p) => ({ ts: p.ts, usd: p.cls === 'DROPPED' || OPEN.includes(p.cls) ? p.bound ?? Infinity : counted(p) })));
  const open = calm.filter((p) => OPEN.includes(p.cls) && (p.bound === null || p.bound >= MIN_BOUND));
  const over = (t) => [t.a, t.b, t.c].every((x) => x > BAR); // an unbounded rest gives Infinity, never NaN: the largest is cut from the list, not subtracted
  const verdict = over(now) && !open.length ? 'GO' : !over(now) && !over(best) ? 'NO-GO' : 'INCONCLUSIVE';
  return { verdict, now, best, open: open.map((p) => p.id), unbounded: calm.filter((p) => OPEN.includes(p.cls) && p.bound === null).map((p) => p.id) };
}

/// The early stop: every eligible pool has a bound, and all calm bounds together, without the largest one, are at or under the bar for a month.
export function earlyStop(pools) {
  const calm = pools.filter((p) => isCalm(p.ts));
  const without = pools.filter((p) => p.bound === null);
  const t = three(calm.map((p) => ({ ts: p.ts, usd: p.bound ?? 0 })));
  return { stop: without.length === 0 && t.a <= BAR, perMonth: t.a, sum: t.all, largest: t.largest, without: without.length };
}

/// What is left of a round trip after gas. All in dollars, gas in units of the chain's own gas price.
export function net({ profitUsd, gasUnits, gasPriceWei, l1FeeWei = 0, financingUsd = 0, ethUsd }) {
  const gasUsd = ((gasUnits * gasPriceWei + l1FeeWei) / 1e18) * ethUsd;
  return { gasUsd, netUsd: profitUsd - financingUsd - gasUsd };
}

/// The most that a round trip can pay at any size, from a few sizes that were really tried: [size, profit]. What a cycle pays is concave in its size and
/// zero at size zero, so between two tried sizes it stays under the lines through their neighbours. Infinity when it still grows at the largest size.
export function most(tried) {
  const p = [[0, 0], ...[...tried].sort((x, y) => x[0] - y[0])], slope = (i) => (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]);
  if (p.length < 3 || slope(p.length - 2) > 0) return Infinity;
  let top = Math.max(...p.map((x) => x[1]));
  for (let i = 0; i < p.length - 1; i++) {
    const [[a, fa], [b, fb]] = [p[i], p[i + 1]], left = i > 0 ? slope(i - 1) : Infinity, right = i < p.length - 2 ? slope(i + 1) : -Infinity;
    if (left <= 0 || right >= 0) continue; // it falls already before this part, or does not fall after it
    if (left === Infinity) top = Math.max(top, fb - right * (b - a));
    else if (right === -Infinity) top = Math.max(top, fa + left * (b - a));
    else top = Math.max(top, fa + left * Math.min(b - a, Math.max(0, (fb - fa - right * (b - a)) / (left - right))));
  }
  return top;
}

/// Groups of pools that must share one changing state: same older pool, and evaluation blocks at most near apart from the one before.
export function groups(pools, near = 10) {
  const out = [];
  const last = new Map(); // older pool -> group
  for (const p of [...pools].sort((x, y) => x.at - y.at || x.order - y.order)) {
    const g = p.older.map((o) => last.get(`${p.chain}|${o}`)).find((x) => x && p.at - x.at(-1).at <= near);
    const group = g ?? [];
    if (!g) out.push(group);
    group.push(p);
    for (const o of p.older) last.set(`${p.chain}|${o}`, group);
  }
  return out;
}
/// The ids of trades that come after our own trades against one older pool have used up, within 24 hours, more than it held at the start.
/// trades: { id, ts, pool, token, amount, held }. held is what the pool had of that token before the first of them.
export function usedUp(trades) {
  const out = new Set();
  const by = new Map();
  for (const t of [...trades].sort((x, y) => x.ts - y.ts)) { const k = `${t.pool}|${t.token}`; if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
  for (const l of by.values()) for (let i = 0; i < l.length; i++) {
    const near = l.slice(0, i + 1).filter((x) => l[i].ts - x.ts <= DAY);
    if (near.length > 1 && sum(near.map((x) => x.amount)) > near[0].held) out.add(l[i].id);
  }
  return out;
}
