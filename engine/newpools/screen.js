// Stage 1 to 3. Looks at one new pool and its older pools on the real state at the end of a block: a real swap of $5 through every older pool, the round
// trips and the search for the best size, all in one eth_call. Pools with too many older ones for one call take several, and the best result counts.
import { asset } from './rules.js';
import { bound as boundOf, holdings, sqrtOf } from './calc.js';
import { at, leg, outOf } from './simulate.js';
import { RpcError, viem } from './rpc.js';

export const MOST = 400; // older pools in one call at the start
export const FIVE = 5; // dollars of the swap that decides whether an older pool is usable
const LOWEST = -(2n ** 127n);
const same = (a, b, c) => asset(a, c) === asset(b, c);
const sideOf = (p, token, c) => (same(p.c0, token, c) ? p.c0 : same(p.c1, token, c) ? p.c1 : null);
const otherSide = (p, token, c) => (same(p.c0, token, c) ? p.c1 : p.c0);
/// About ten cents of a quote token in its raw units, the smallest round trip that is tried.
export const minOf = (t, c) => (c.quotes[t].usd ? 10n ** BigInt(c.quotes[t].decimals) / 10n : 5n * 10n ** 13n);

/// The pools for changing tokens that count at a block: one for each pair, created before it, and the one that was measured nearest to it.
export function linksAt(links, block, c) {
  const best = new Map();
  for (const l of links) {
    if (l.block >= block) continue;
    const k = [asset(l.c0, c), asset(l.c1, c)].sort().join(), was = best.get(k);
    if (!was || Math.abs((l.at ?? 0) - block) < Math.abs((was.at ?? 0) - block)) best.set(k, l);
  }
  return [...best.values()];
}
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

const gasAbi = {
  robinhood: viem.parseAbi(['function getPricesInWei() view returns (uint256,uint256,uint256,uint256,uint256,uint256)']),
  base: viem.parseAbi(['function getL1FeeUpperBound(uint256) view returns (uint256)']),
};
const gasCall = (chain) => (chain === 'robinhood' ? { to: '0x000000000000000000000000000000000000006C', abi: gasAbi.robinhood } : { to: '0x420000000000000000000000000000000000000F', abi: gasAbi.base, args: [900n] });

/// One older pool as one word, see Packed in test/newpools/NewPools.sol.
export const pack = (p, x, y) => BigInt(p.kind) << 232n | BigInt(x) << 224n | BigInt(y) << 208n | BigInt(p.fee ?? 0) << 184n | (BigInt(p.spacing ?? 0) & 0xffffffn) << 160n | BigInt(p.kind === 0 ? p.hooks : p.pool);
/// What the contract is asked. olds without a way to the quote token are left out, and how many is told.
export function question(pool, olds, links, c, { before = [], rounds = 3n } = {}) {
  const dollar = Object.keys(c.quotes).find((t) => c.quotes[t].usd), isDollar = Boolean(c.quotes[pool.quote].usd);
  const usd = isDollar ? [] : change(dollar, pool.quote, links, c);
  if (!usd) throw new Error('no pool for ETH and dollars');
  const xs = same(pool.other, c.weth, c) ? ['0x0000000000000000000000000000000000000000', c.weth] : [pool.other];
  const ys = [], there = [], back = [], index = new Map();
  const add = (y) => { if (!index.has(y)) { const [a, b] = [change(pool.quote, y, links, c), change(y, pool.quote, links, c)]; if (!a || !b) index.set(y, -1); else { index.set(y, ys.length); ys.push(y); there.push(a); back.push(b); } } return index.get(y); };
  add(c.weth); // its price is needed for the gas
  const used = [], words = [];
  for (const p of olds) { const x = sideOf(p, pool.other, c), y = add(otherSide(p, pool.other, c)); if (y < 0) continue; used.push({ ...p, y }); words.push(pack(p, xs.indexOf(x), y)); }
  return { used, left: olds.length - used.length, ys, ask: { pool: leg(pool, pool.quote), usd, five: BigInt(FIVE) * 10n ** BigInt(c.quotes[isDollar ? pool.quote : dollar].decimals), xs, ys, there, back, olds: words, min: minOf(pool.quote, c), rounds, beforeLegs: before.map((b) => b.legs), beforeIn: before.map((b) => b.amountIn) } };
}

const spot = (p, price) => (p.kind >= 2 ? Math.sqrt(Number(price & (2n ** 128n - 1n)) / Number(price >> 128n)) : sqrtOf(price));
/// Turns the answer of one call into numbers in dollars. No network.
export function summary(chain, c, pool, q, t, gas, block) {
  const usdOf = (raw) => FIVE / Number(raw); // dollars for one raw token
  const quoteUsd = t.five > 0n ? usdOf(t.five) : null, ethUsd = t.fives[0] > 0n ? usdOf(t.fives[0]) * 1e18 : null;
  const s = sqrtOf(t.sqrtPriceX96);
  const [h0, h1] = s > 0 ? holdings(pool.changes.filter((e) => e.b <= block), s) : [null, null];
  const [quote, other] = pool.zeroIsQuote ? [h0, h1] : [h1, h0];
  const perOther = (p, root, yUsd) => (!(root > 0) || !yUsd ? null : same(p.c0, pool.other, c) ? root * root * yUsd : yUsd / (root * root));
  const n = { looked: Number(t.looked), passBuy: 0, passSell: 0, wentThrough: 0, outOfGas: 0, noLink: 0 };
  const sells = t.buy > 0n; // sales were tried, because the new pool pays the other token
  let price = null, priceFrom = null;
  const dead = new Set(q.ys.map((_, i) => i).filter((i) => t.fives[i] === 0n || t.backs[i] === 0n));
  q.used.slice(0, n.looked).forEach((p, i) => {
    const { price: raw, flags } = t.seen[i];
    if (flags & 1n) n.passBuy++;
    if (flags & 2n) n.passSell++;
    if (flags & 12n) n.wentThrough++;
    if (flags & 48n) n.outOfGas++;
    if (!(flags & 3n)) { if (dead.has(p.y)) n.noLink++; return; }
    if (!(flags & 2n) && sells) return; // nothing can be sold there, so its price is no price for the tokens of the new pool
    const x = perOther(p, spot(p, raw), t.fives[p.y] > 0n ? usdOf(t.fives[p.y]) : null);
    if (x !== null && !(x <= price)) [price, priceFrom] = [x, p.pool];
  });
  const way = (r) => (r % 2n === 0n ? 'buyNew' : 'buyOld');
  const trades = t.found.map((f) => { const old = q.used[Number(f.route / 2n)], i = q.ys.indexOf(q.ys[old.y]); const x = sideOf(old, pool.other, c), y = otherSide(old, pool.other, c); return { old: old.pool, way: way(f.route), in_: f.in_.toString(), amountIn: f.amountIn.toString(), usd: Number(f.profit) * quoteUsd, inUsd: Number(f.in_) * quoteUsd, gas: Number(f.gasUsed), legs: way(f.route) === 'buyNew' ? [leg(pool, pool.quote), leg(old, x), ...q.ask.back[i]] : [...q.ask.there[i], leg(old, y), leg(pool, pool.other)] }; });
  const quoteHeldUsd = quote === null || quoteUsd === null ? null : quote * quoteUsd;
  return {
    sqrt: t.sqrtPriceX96.toString(), quoteUsd, ethUsd, quoteHeldUsd, otherHeld: other, ownPrice: perOther(pool, s, quoteUsd), bestOlderPrice: price, priceFrom,
    bound: boundOf({ quote: quoteHeldUsd ?? NaN, quoteUsd: 1, other: other ?? NaN, price: price ?? (sells && n.passBuy ? 0 : NaN) }),
    ...n, paysOther: t.buy > 0n, paysQuote: t.sell > 0n, bought: t.bought > 0n, soldBack: t.soldBack > 0n, ...(t.sellError !== '0x00000000' && { sellError: t.sellError }),
    failed: t.searchFailed, trades, grossUsd: trades.reduce((x, f) => x + f.usd, 0), gasUnits: Number(t.totalGas), beforeProfit: t.beforeProfit.map(String), gas: gas === null ? null : [gas].flat().map(String),
  };
}
/// Puts the answers of several calls about one pool together. The best result counts, and its round trips are the only ones that are kept.
export function together(parts) {
  const sum = (k) => parts.reduce((s, p) => s + p[k], 0);
  const best = parts.reduce((a, b) => (b.grossUsd > a.grossUsd ? b : a));
  const top = parts.reduce((a, b) => ((b.bestOlderPrice ?? -1) > (a.bestOlderPrice ?? -1) ? b : a));
  const bounds = parts.map((p) => p.bound).filter((x) => x !== null);
  const sold = parts.find((p) => p.bought) ?? best;
  return { ...best, looked: sum('looked'), passBuy: sum('passBuy'), passSell: sum('passSell'), wentThrough: sum('wentThrough'), outOfGas: sum('outOfGas'), noLink: sum('noLink'), bestOlderPrice: top.bestOlderPrice, priceFrom: top.priceFrom, bound: bounds.length ? Math.max(...bounds) : null, bought: sold.bought, soldBack: sold.soldBack, sellError: sold.sellError, failed: parts.some((p) => p.failed) };
}

/// The six older pools whose small round trips paid most, the same ones that the contract picks.
export function paying(used, seen) {
  const best = (x) => Math.max(Number(x.buyNew), Number(x.buyOld));
  return used.map((p, i) => ({ p, b: seen[i] ? best(seen[i]) : 0 })).filter((x) => x.b > 0).sort((x, y) => y.b - x.b).slice(0, 6).map((x) => x.p);
}

/// pool: { ..., quote, other, changes }, older: list of pools, links: pools for changing tokens. before: { legs, amountIn } of trades that come first.
export async function screen(chain, c, endpoint, pool, older, links, block, options = {}) {
  const near = linksAt(links, block, c), parts = [];
  let rest = older, size = MOST, left = 0, calls = 0, notLooked = 0, error;
  do {
    const some = rest.slice(0, size), q = question(pool, some, near, c, options);
    let got;
    calls++;
    try { got = await at(c, endpoint, block, [{ on: 'Scout', fn: 'scout', args: [q.ask] }, gasCall(chain)]); if (!got[0]) error = 'the contract gave up'; } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; error = e.message; }
    if (!got?.[0]) { // too much work for one call, or the node refused it
      if (size > 1 && some.length > 1) { size = Math.max(1, Math.floor(Math.min(size, some.length) / 4)); continue; }
      notLooked += some.length; rest = rest.slice(some.length); continue;
    }
    const t = got[0], done = Number(t.looked);
    const part = summary(chain, c, pool, q, t, got[1], block);
    if (part.failed) { // the older pools left too little gas for the search, so it runs again with only the ones that paid in the first look
      const few = question(pool, paying(q.used, t.seen), near, c, options);
      calls++;
      try { const [again, g] = await at(c, endpoint, block, [{ on: 'Scout', fn: 'scout', args: [few.ask] }, gasCall(chain)]); if (again && !again.searchFailed) { const x = summary(chain, c, pool, few, again, g, block); Object.assign(part, { failed: false, trades: x.trades, grossUsd: x.grossUsd, gasUnits: x.gasUnits }); } } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; }
    }
    parts.push(part);
    left += q.left;
    rest = done === q.used.length ? rest.slice(some.length) : [...q.used.slice(done), ...rest.slice(some.length)];
  } while (rest.length);
  return { calls, noWay: left, notLooked, ...(notLooked && { error }), ...(parts.length && together(parts)) };
}
export { outOf };
