// The tighter bound of a pool: what trading the new pool against an endless pool at the best older price can win, without the fee of the older pool and
// without gas. The proof is in STUDY.md. It was added after the preliminary result on Robinhood Chain.
import { sqrtAt } from './calc.js';
import { asset } from './rules.js';
import { at } from './simulate.js';
import { RpcError } from './rpc.js';
import { linksAt, otherOf, question, relink, sameToken } from './screen.js';

export const TRIPS = 3; // the most round trips in one transaction that the study tries
/// The ranges of a pool with their liquidity, lowest first: [lower root, upper root, liquidity]. The root is the one of quote tokens for one other token, in
/// raw units, so the same formulas hold for both orders of the tokens.
export function ladder(changes, zeroIsQuote) {
  const open = new Map();
  for (const e of changes) { const [a, b] = zeroIsQuote ? [-e.up, -e.lo] : [e.lo, e.up]; open.set(a, (open.get(a) ?? 0n) + BigInt(e.d)); open.set(b, (open.get(b) ?? 0n) - BigInt(e.d)); }
  const ticks = [...open.keys()].sort((a, b) => a - b), out = [];
  let l = 0n;
  ticks.forEach((t, i) => { l += open.get(t); if (l > 0n && i + 1 < ticks.length) out.push([sqrtAt(t), sqrtAt(ticks[i + 1]), Number(l)]); });
  return out;
}
/// Trades the new pool until its price with its fee is the older price. up: buy the other token there and sell it at `price`. Otherwise buy it at `price` and
/// sell it there. Gives { usd in raw quote tokens, root where the pool stands afterwards }.
export function trade(steps, root, price, fee, up) {
  const keep = 1 - fee, end = Math.sqrt(up ? price * keep : price / keep);
  if (!(keep > 0) || (up ? end <= root : end >= root)) return { won: 0, root };
  let won = 0;
  for (const [lo, hi, l] of steps) {
    const [a, b] = [Math.max(lo, Math.min(root, end)), Math.min(hi, Math.max(root, end))];
    if (!(b > a)) continue;
    const other = l * ((b - a) / (a * b)), quote = l * (b - a);
    won += up ? other * price - quote / keep : quote - (other / keep) * price;
  }
  return { won: Math.max(0, won), root: end };
}
/// The most that up to TRIPS round trips can win, one after another, in raw quote tokens. high: the best price at which an older pool takes the other token,
/// low: the best one at which it gives it. null for a direction that no older pool offers.
export function limit(steps, root, { high, low }, fee) {
  let top = 0;
  for (const first of [true, false]) {
    let at = root, sum = 0, up = first;
    for (let n = 0; n < TRIPS; n++, up = !up) { const p = up ? high : low; if (p === null) break; const t = trade(steps, at, p, fee, up); sum += t.won; at = t.root; if (n === 0 && !t.won) break; }
    top = Math.max(top, sum);
  }
  return top;
}

const RETURNS = 0xcn; // flags of a hook that changes the amounts of a swap itself. Then the price of the pool says nothing about what a swap pays
const unreadable = (p) => p.kind === 3 || (p.kind === 0 && (BigInt(p.hooks) & RETURNS) !== 0n);
const ratio = (p, raw) => { if (p.kind >= 2) { const [a, b] = [Number(raw >> 128n), Number(raw & (2n ** 128n - 1n))]; return a > 0 ? b / a : null; } const s = Number(raw) / 2 ** 96; return s > 0 ? s * s : null; };
/// The best older prices at a block, in raw quote tokens for one raw other token. An older pool counts in a direction when a real swap of $5 went through
/// there, or when it is in `refusing`, which holds `pool|0` and `pool|1` for the directions in which its hook refused only us. why: a price that is not known.
/// payers: the older pools that take the other token, with the token they pay and what one raw token of it is worth at most. unpaid: one whose token has no price.
export async function prices(c, endpoint, pool, older, links, block, { before = [], refusing = new Set() } = {}) {
  const out = { high: null, low: null, beforeProfit: [], dollar: null, why: null, payers: [], unpaid: null };
  let left = links, todo = older, quit = false;
  while (todo.length && !quit) {
    const near = linksAt(left, block, c), dead = new Set();
    let rest = todo, size = 400;
    while (rest.length) {
      const some = rest.slice(0, size), q = question(pool, some, near, c, { before, rounds: 0n });
      let t = null;
      try { [t] = await at(c, endpoint, block, [{ on: 'Scout', fn: 'scout', args: [q.ask] }]); } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; }
      if (!t) { if (some.length === 1) { out.why ??= 'an older pool could not be looked at'; out.unpaid ??= out.why; rest = rest.slice(1); } else size = Math.max(1, Math.min(size, some.length) >> 2); continue; }
      out.beforeProfit = t.beforeProfit.map(String);
      out.dollar = Number(t.five) / 5;
      const n = Number(t.looked), five = Number(t.five);
      q.ys.forEach((y, i) => { if ((t.fives[i] === 0n || t.backs[i] === 0n) && !sameToken(y, pool.quote, c)) dead.add(asset(y, c)); });
      q.used.slice(0, n).forEach((p, i) => {
        const { flags, price } = t.seen[i], zero = sameToken(p.c0, pool.other, c); // whether the other token is its first token
        const sells = Boolean(flags & 2n) || refusing.has(`${p.pool}|${zero ? 0 : 1}`), buys = Boolean(flags & 1n) || refusing.has(`${p.pool}|${zero ? 1 : 0}`);
        if (!sells && !buys) return;
        const y = p.y, direct = sameToken(otherOf(p, pool.other, c), pool.quote, c);
        // What the token on its other side is worth: at least what $5 of it bring, at most what it costs to buy them.
        const most = direct ? 1 : five / Number(t.fives[y]), least = direct ? 1 : Number(t.backs[y]) / Number(t.fives[y]);
        const known = most > 0 && Number.isFinite(most), again = dead.has(asset(otherOf(p, pool.other, c), c)) && !refusing.size; // again: other pools that change its token are tried next
        if (sells && known) out.payers.push({ pool: p.pool, token: otherOf(p, pool.other, c), worth: most });
        if (sells && !known && !again) out.unpaid ??= `what the other token of ${p.pool} is worth is not known`;
        if (unreadable(p)) { out.why ??= `the price of ${p.pool} cannot be read`; return; }
        const r = ratio(p, price);
        if (r === null || !known || !(least > 0)) { if (!again) out.why ??= `the price of ${p.pool} cannot be read`; return; }
        const each = zero ? r : 1 / r;
        if (sells) out.high = Math.max(out.high ?? 0, each * most);
        if (buys) out.low = Math.min(out.low ?? Infinity, each * least);
      });
      rest = n === q.used.length ? rest.slice(some.length) : [...q.used.slice(n), ...rest.slice(some.length)];
    }
    const next = dead.size ? relink([...dead], left, pool, older, block, c) : null;
    if (next) { left = next.links; todo = next.some; } else quit = true;
  }
  return out;
}
/// The better of two older prices for us, in both directions.
export const better = (a, b) => ({ high: a.high === null ? b.high : Math.max(a.high, b.high ?? 0), low: a.low === null ? b.low : Math.min(a.low, b.low ?? Infinity) });
/// { usd, why }. usd is null when a price is not known: then the first bound stays. sqrt: the root of the pool at the block as the chain keeps it.
export function tight(pool, block, sqrt, p, quoteUsd) {
  if (p.why) return { usd: null, why: p.why };
  const s = Number(BigInt(sqrt)) / 2 ** 96;
  if (!(s > 0) || !Number.isFinite(quoteUsd)) return { usd: null, why: 'the price of the new pool is not known' };
  const won = limit(ladder(pool.changes.filter((e) => e.b <= block), pool.zeroIsQuote), pool.zeroIsQuote ? 1 / s : s, p, pool.fee / 1e6) * quoteUsd;
  return Number.isFinite(won) ? { usd: won, why: null } : { usd: null, why: 'the sum is no number' };
}
