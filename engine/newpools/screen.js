// Stage 1 to 3. Looks at one new pool and its older pools on the real state at the end of a block, and runs the round trips there, all in one eth_call.
import { asset } from './rules.js';
import { ZERO } from './chains.js';
import { holdings, sqrtOf } from './calc.js';
import { isEth } from './pools.js';
import { at, leg, LOWEST, outOf } from './simulate.js';
import { viem } from './rpc.js';

export const MAX_OLDER = 40; // older pools in one call
const E = 10 ** 15; // wei that are about a dollar or two
/// A small amount of a quote token in its raw units: about a dollar, and about ten cents.
export const unitOf = (t, c) => (c.quotes[t]?.usd ? 10n ** BigInt(c.quotes[t].decimals) : BigInt(E) / 2n);
export const minOf = (t, c) => unitOf(t, c) / 10n;

const same = (a, b, c) => asset(a, c) === asset(b, c);
const sideOf = (p, token, c) => (same(p.c0, token, c) ? p.c0 : same(p.c1, token, c) ? p.c1 : null);
const otherSide = (p, token, c) => (same(p.c0, token, c) ? p.c1 : p.c0);

/// The legs that change token `from` into `to` over the chain's best known pools. links: pools that are used only for this. null when there is no way.
export function change(from, to, links, c) {
  if (same(from, to, c)) return [];
  const direct = links.find((p) => sideOf(p, from, c) && sideOf(p, to, c));
  if (direct) return [leg(direct, sideOf(direct, from, c))];
  for (const a of links) {
    if (!sideOf(a, from, c)) continue;
    const mid = otherSide(a, from, c);
    const b = links.find((p) => p !== a && sideOf(p, mid, c) && sideOf(p, to, c));
    if (b) return [leg(a, sideOf(a, from, c)), leg(b, sideOf(b, mid, c))];
  }
  return null;
}
/// The two round trips of a new pool and an older one: buy new and sell old, buy old and sell new. They start and end with the quote token of the new pool.
export function roundTrips(pool, old, links, c) {
  const y = otherSide(old, pool.other, c), x = sideOf(old, pool.other, c);
  const [back, there] = [change(y, pool.quote, links, c), change(pool.quote, y, links, c)];
  if (!back || !there) return null;
  return { buyNew: [leg(pool, pool.quote), leg(old, x), ...back], buyOld: [...there, leg(old, y), leg(pool, pool.other)] };
}

/// Dollars per raw token, for the quote tokens and for every token that a link connects to them. sqrt: pool -> square root of its price.
export function dollars(links, sqrt, c) {
  const usd = new Map();
  for (const [t, q] of Object.entries(c.quotes)) if (q.usd) usd.set(t, q.usd / 10 ** q.decimals);
  for (let n = 0; n < 3; n++) for (const p of links) {
    const s = sqrt.get(p.pool);
    if (!(s > 0)) continue;
    const [a, b] = [asset(p.c0, c), asset(p.c1, c)], price = s * s; // raw token1 for one raw token0
    if (usd.has(b) && !usd.has(a)) usd.set(a, usd.get(b) * price);
    if (usd.has(a) && !usd.has(b)) usd.set(b, usd.get(a) / price);
  }
  return usd;
}
/// A pool works as an older route when a swap of about a dollar goes through completely in one direction at least.
export const usable = (s) => Boolean(s?.ok) && ((s.buyTook > 0n && s.buyOut > 0n && s.buyTook >= s.want) || (s.sellTook > 0n && s.sellOut > 0n && s.sellTook >= s.sellIn));

const gasAbi = {
  robinhood: viem.parseAbi(['function getPricesInWei() view returns (uint256,uint256,uint256,uint256,uint256,uint256)']),
  base: viem.parseAbi(['function getL1FeeUpperBound(uint256) view returns (uint256)']),
};
const gasCall = (chain) => (chain === 'robinhood' ? { to: '0x000000000000000000000000000000000000006C', abi: gasAbi.robinhood } : { to: '0x420000000000000000000000000000000000000F', abi: gasAbi.base, args: [900n] });

/// pool: { ..., quote, other, changes }, older: list of pools, links: pools for changing tokens. before: [legs, amountIn] that come first.
export async function screen(chain, c, endpoint, pool, older, links, block, { before = [], rounds = 3n } = {}) {
  const trips = older.map((o) => roundTrips(pool, o, links, c));
  const routes = trips.flatMap((t, i) => (t ? [{ i, way: 'buyNew', legs: t.buyNew }, { i, way: 'buyOld', legs: t.buyOld }] : []));
  const looks = [pool, ...older, ...links];
  // Each pool is looked at from the side of its quote token. Where that is no quote asset, a dollar of it is not known before the call, and any small number does.
  const from = looks.map((p, i) => (i === 0 ? pool.quote : i <= older.length ? otherSide(p, pool.other, c) : p.c0 in c.quotes && c.quotes[p.c0].usd ? p.c0 : p.c1 in c.quotes ? p.c1 : p.c0));
  const units = from.map((t) => (t in c.quotes ? unitOf(t, c) : 10n ** 18n));
  const [states, found, gas] = await at(c, endpoint, block, [
    { on: 'Looker', fn: 'states', args: [looks.map((p, i) => leg(p, from[i])), units] },
    { on: 'Driver', fn: 'search', args: [{ routes: routes.map((r) => r.legs), min: routes.map(() => minOf(pool.quote, c)), beforeLegs: before.map((b) => b.legs), beforeIn: before.map((b) => b.amountIn), rounds }] },
    gasCall(chain),
  ]);
  if (!states) throw new Error(`${pool.id}: the pools could not be read at block ${block}`);
  states.forEach((s, i) => { s.want = units[i]; });
  return summary(chain, c, { pool, older, links, block, trips, routes, states, found, gas });
}

const sqrtOfState = (p, s) => (!s?.ok ? NaN : p.kind >= 2 ? Math.sqrt(Number(s.reserve1) / Number(s.reserve0)) : sqrtOf(s.sqrtPriceX96));
export function summary(chain, c, { pool, older, links, block, trips, routes, states, found, gas }) {
  const own = states[0];
  const sqrt = new Map(links.map((p, i) => [p.pool, sqrtOfState(p, states[1 + older.length + i])]));
  const usd = dollars(links, sqrt, c);
  const quoteUsd = usd.get(asset(pool.quote, c)) ?? null;
  const s = sqrtOfState(pool, own);
  const [h0, h1] = Number.isFinite(s) ? holdings(pool.changes.filter((e) => e.b <= block), s) : [null, null];
  const [quote, other] = pool.zeroIsQuote ? [h0, h1] : [h1, h0];
  const perOther = (p, x) => { const q = sqrtOfState(p, x), y = usd.get(asset(otherSide(p, pool.other, c), c)); if (!(q > 0) || y === undefined) return null; return same(p.c0, pool.other, c) ? q * q * y : y / (q * q); };
  const olds = older.map((p, i) => { const x = states[1 + i]; return { pool: p.pool, ok: usable(x), liquid: p.kind >= 2 ? x.reserve0 > 0n : x.liquidity > 0n, route: Boolean(trips[i]), price: usable(x) ? perOther(p, x) : null, ...(p.kind >= 2 && { heldUsd: Number(same(p.c0, pool.other, c) ? x.reserve1 : x.reserve0) * (usd.get(asset(otherSide(p, pool.other, c), c)) ?? NaN) }), ...(x.error !== '0x00000000' && { error: x.error }) }; });
  const prices = olds.filter((o) => o.ok && o.route && o.price !== null).map((o) => o.price);
  const best = prices.length ? Math.max(...prices) : null;
  const ownPrice = perOther(pool, own);
  const dollarsOf = (raw) => (quoteUsd === null ? null : Number(raw) * quoteUsd);
  return {
    block, ethUsd: (usd.get(c.weth) ?? NaN) * 1e18, sqrt: own.ok ? own.sqrtPriceX96.toString() : null, liquidity: own.ok ? own.liquidity.toString() : null,
    quoteUsd, quoteHeldUsd: quote === null ? null : quote * quoteUsd, otherHeld: other, ownPrice, bestOlderPrice: best, olds,
    bound: quote === null || quoteUsd === null || (other > 0 && best === null) ? null : Math.max(quote * quoteUsd, other > 0 ? other * best : 0),
    failed: found === null,
    quick: (found?.quick ?? []).map((q, k) => ({ old: older[routes[k].i].pool, way: routes[k].way, usd: q.map((x) => (x === LOWEST ? null : dollarsOf(x))), ...(found.errors[k] !== '0x00000000' && { error: found.errors[k] }) })),
    trades: (found?.found ?? []).map((f) => { const r = routes[Number(f.route)]; return { old: older[r.i].pool, way: r.way, in_: f.in_.toString(), amountIn: f.amountIn.toString(), profit: f.profit.toString(), usd: dollarsOf(f.profit), inUsd: dollarsOf(f.in_), gas: Number(f.gasUsed), legs: r.legs }; }),
    first: (found?.first ?? []).map((f) => { const r = routes[Number(f.route)]; return { old: older[r.i].pool, way: r.way, usd: dollarsOf(f.profit), inUsd: dollarsOf(f.in_) }; }),
    grossUsd: (found?.found ?? []).reduce((x, f) => x + dollarsOf(f.profit), 0), gasUnits: Number(found?.totalGas ?? 0n),
    beforeProfit: (found?.beforeProfit ?? []).map(String), gas: gas === null ? null : [gas].flat().map(String),
  };
}
export { isEth, outOf, ZERO };
