// Stage 1 to 3. Looks at one new pool and its older pools on the real state at the end of a block: a real swap of $5 through every older pool, the round
// trips and the search for the best size, all in one eth_call. Pools with too many older ones for one call take several, and the best result counts.
import { asset } from './rules.js';
import { bound as boundOf, holdings, most, sqrtOf } from './calc.js';
import { at, attempts, leg, LOWEST as FAILED, outOf } from './simulate.js';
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

/// Repeats a search that had too little gas with less and less work: the older pools that paid together, then each one alone, then each one alone with one
/// round trip. look gives null when that was still too much. alone tells how many were searched on their own: their round trips were not combined.
export async function smaller(olds, look) {
  if (!olds.length) return null;
  const all = await look(olds, 3n);
  if (all) return all;
  const found = [];
  for (const p of olds) { const x = (olds.length > 1 ? await look([p], 3n) : null) ?? await look([p], 1n); if (!x) return null; found.push(x); }
  return { ...found.reduce((a, b) => (b.grossUsd > a.grossUsd ? b : a)), alone: found.length };
}

const STEPS = [10n, 23n, 55n, 128n]; // tenths of the smallest size. With the four sizes of each call this gives 16 sizes, each 2.3 times the one before
/// For a search that has too little gas even for one pool, because swaps of some sizes walk over thousands of empty ticks. Every round trip that paid in the
/// first look is tried at 16 fixed sizes, and its gas is measured at the smallest one. The answer counts only when the most that each of them can pay at any
/// size is less than that gas: then no round trip pays. Otherwise null, and the pool stays open.
export async function bySizes(c, endpoint, pool, used, t, links, part, block, count) {
  const gasWei = part.gas && Number(part.gas[5] ?? NaN), min = minOf(pool.quote, c), trades = [];
  if (!Number.isFinite(gasWei) || !Number.isFinite(part.ethUsd) || !Number.isFinite(part.quoteUsd)) return null;
  const ways = used.flatMap((p, i) => ['buyNew', 'buyOld'].filter((w) => t.seen[i] && t.seen[i][w] > 0n).map((way) => ({ p, way })));
  let atMost = 0;
  for (const { p, way } of ways) {
    const legs = roundTrips(pool, p, links, c)[way], tried = [];
    for (const s of STEPS) {
      count(1);
      const first = min * s / 10n, got = await quiet(() => at(c, endpoint, block, [{ on: 'Scout', fn: 'search', args: [{ routes: [legs], min: [first], beforeLegs: [], beforeIn: [], rounds: 0n }] }]));
      got?.[0]?.quick[0].forEach((x, k) => { if (x !== FAILED) tried.push([first * 30n ** BigInt(k), x]); });
    }
    if (!tried.length) return null;
    tried.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    const best = tried.reduce((a, b) => (b[1] > a[1] ? b : a)), limit = most(tried.map(([a, b]) => [Number(a), Number(b)])) * part.quoteUsd;
    count(1);
    const [small, large] = await quiet(() => attempts(c, endpoint, block, [{ legs, amountIn: tried[0][0] }, { legs, amountIn: best[0] }])) ?? [];
    if (!small?.gas || !large?.gas || !(limit < (small.gas * gasWei / 1e18) * part.ethUsd)) return null;
    atMost += limit;
    trades.push({ old: p.pool, way, in_: large.in_.toString(), amountIn: best[0].toString(), usd: Number(large.profit) * part.quoteUsd, inUsd: Number(large.in_) * part.quoteUsd, gas: large.gas, legs });
  }
  if (!trades.length) return null;
  const top = trades.reduce((a, b) => (b.usd > a.usd ? b : a));
  return { trades: [top], grossUsd: top.usd, gasUnits: top.gas, atMost };
}
/// For a new pool whose older pools all failed, some because a swap ran out of its 30,000,000 gas or because the pool for changing a token did not work.
/// Tries the smallest round trip through each older pool alone, in both directions, with all the gas of the call, and with every pool that changes the token.
/// lost: every one of them loses, so larger ones lose too. Or it needs more than 400,000,000 gas, which is over the limit of a transaction on both chains.
export async function unlimited(c, endpoint, pool, olds, links, block, count) {
  const amountIn = minOf(pool.quote, c), near = linksAt(links, block, c), out = { tried: 0, lost: 0, tooLarge: 0 };
  for (const p of olds) {
    const y = otherSide(p, pool.other, c), others = links.filter((l) => l.block < block && !same(y, pool.quote, c) && sideOf(l, y, c));
    const sets = others.length ? others.map((l) => [l, ...near.filter((x) => !sideOf(x, y, c))]) : [near];
    let some = false;
    for (const set of sets) {
      const trip = roundTrips(pool, p, set, c);
      if (!trip) continue;
      some = true;
      for (const legs of [trip.buyNew, trip.buyOld]) {
        count(1);
        const [x] = await quiet(() => attempts(c, endpoint, block, [{ legs, amountIn }])) ?? [];
        out.tried++;
        if (x && x.profit <= 0n || x?.error === EMPTY) out.lost++; else if (x?.error === '0xffffffff') out.tooLarge++; else (out.other ??= []).push(x?.error ?? (x ? 'pays' : 'no answer'));
      }
    }
    if (!some) (out.other ??= []).push('no way');
  }
  return out;
}
const EMPTY = '0x7c9c6e8f'; // PriceLimitAlreadyExceeded: an emptied V4 pool with its price at the end, so it has nothing to sell in this direction
/// null instead of an error when a node refuses a call. The limit of the meter is never hidden.
async function quiet(f) { try { return await f(); } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; return null; } }

/// pool: { ..., quote, other, changes }, older: list of pools, links: pools for changing tokens. before: { legs, amountIn } of trades that come first.
/// When the pool that changes a token did not work at this block, the older pools against that token are looked at again with the other pools for it.
export async function screen(chain, c, endpoint, pool, older, links, block, options = {}) {
  const out = await pass(chain, c, endpoint, pool, older, links, block, options);
  let now = out, left = links, relinked = 0;
  while (now.dead?.length) {
    const next = relink(now.dead, left, pool, older, block, c);
    if (!next) break;
    left = next.links;
    const { some } = next;
    now = await pass(chain, c, endpoint, pool, some, left, block, options);
    relinked++; out.calls += now.calls; out.notLooked += now.notLooked;
    if (now.looked === undefined) break;
    const { looked, noLink, noWay } = out;
    Object.assign(out, together([out, now]), { looked, noLink: noLink - some.length + now.noLink, noWay });
  }
  delete out.dead;
  const closer = out.looked !== undefined && !out.passBuy && !out.passSell && (out.outOfGas || out.noLink) && older.length <= 40 ? await unlimited(c, endpoint, pool, older, links, block, (n) => { out.calls += n; }) : null;
  return { ...out, ...(relinked && { relinked }), ...(closer && { closer }) };
}
/// Without the pools that did not change the tokens in `dead`: the links that are left, and the older pools against these tokens that have another way now.
export function relink(dead, links, pool, older, block, c) {
  const near = linksAt(links, block, c), bad = new Set(dead.flatMap((y) => [change(y, pool.quote, near, c)?.[0]]).filter(Boolean).map((l) => (l.kind === 0 ? keyOf(l.key) : l.target)));
  const left = links.filter((l) => !bad.has(l.kind === 0 ? keyOf({ currency0: l.c0, currency1: l.c1, fee: l.fee ?? 0, tickSpacing: l.spacing ?? 0, hooks: l.hooks }) : l.pool));
  if (left.length === links.length) return null;
  const now = linksAt(left, block, c), some = older.filter((p) => { const y = otherSide(p, pool.other, c); return dead.includes(asset(y, c)) && change(y, pool.quote, now, c) && change(pool.quote, y, now, c); });
  return some.length ? { links: left, some } : null;
}
export const otherOf = (p, token, c) => otherSide(p, token, c);
export const sameToken = (a, b, c) => same(a, b, c);
const keyOf = (k) => [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks].join();
async function pass(chain, c, endpoint, pool, older, links, block, options) {
  const near = linksAt(links, block, c), parts = [], dead = new Set();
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
      const look = async (olds, rounds) => {
        const few = question(pool, olds, near, c, { ...options, rounds });
        calls++;
        try { const [again, g] = await at(c, endpoint, block, [{ on: 'Scout', fn: 'scout', args: [few.ask] }, gasCall(chain)]); return again && !again.searchFailed ? summary(chain, c, pool, few, again, g, block) : null; } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; return null; }
      };
      const x = await smaller(paying(q.used, t.seen), look) ?? await bySizes(c, endpoint, pool, q.used, t, near, part, block, (n) => { calls += n; });
      if (x) Object.assign(part, { failed: false, trades: x.trades, grossUsd: x.grossUsd, gasUnits: x.gasUnits, ...(x.alone && { alone: x.alone }), ...(x.atMost !== undefined && { atMost: x.atMost }) });
    }
    parts.push(part);
    q.ys.forEach((y, i) => { if (i < t.fives.length && (t.fives[i] === 0n || t.backs[i] === 0n) && !same(y, pool.quote, c)) dead.add(asset(y, c)); });
    left += q.left;
    rest = done === q.used.length ? rest.slice(some.length) : [...q.used.slice(done), ...rest.slice(some.length)];
  } while (rest.length);
  return { calls, noWay: left, notLooked, ...(notLooked && { error }), ...(parts.length && together(parts)), dead: [...dead] };
}
export { outOf };
