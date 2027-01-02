// Stage 0 and 1. The pools that pass every rule that can be checked without a call, with their older pools, and the reason for every pool that does not.
import { existsSync, readFileSync } from 'node:fs';
import { rows } from './census.js';
import { CHAINS } from './chains.js';
import { holdings, sqrtOf } from './calc.js';
import { events } from './pool-events.js';
import { olderBase } from './base-older.js';
import { older } from './older.js';
import { asPool, Index, joined } from './pools.js';
import { asset } from './rules.js';
import { change } from './screen.js';

const LINKS = new URL('links.json', import.meta.url);
export const linksOf = (chain) => (existsSync(LINKS) ? JSON.parse(readFileSync(LINKS, 'utf8'))[chain] ?? [] : []);
const ETH_USD = 1560; // only for the order in which pools are looked at, never for a result

export function changesByPool(chain) {
  const m = new Map();
  for (const e of events(chain)) { if (!m.has(e.p)) m.set(e.p, []); m.get(e.p).push(e); }
  return m;
}
/// The larger side of the first deposit at the pool's own first price. It sets the order of the work and is reported as the first deposit, nothing more.
export function deposit(r, c) {
  const s = sqrtOf(r.sqrt);
  const [a, b] = holdings([r.first], s);
  const q = c.quotes[r.quote], usd = (q.usd ?? ETH_USD) / 10 ** q.decimals;
  const [quote, other, price] = r.zeroIsQuote ? [a, b, 1 / (s * s)] : [b, a, s * s];
  return { quote, other, quoteUsd: quote * usd, otherUsd: other * price * usd };
}
/// { pools, links, reasons: pool ID -> reason }. extra: pools that are not in the events of the window.
export function candidates(chain, { extra = chain === 'robinhood' ? older() : olderBase(), changes = changesByPool(chain), forLinks = false } = {}) {
  const c = CHAINS[chain], links = linksOf(chain);
  const index = new Index(c);
  for (const p of extra) index.add(p);
  for (const r of rows(chain)) if (!r.bad) index.add(asPool(r));
  const quotes = new Set(Object.keys(c.quotes).map((t) => asset(t, c)));
  const reasons = new Map(), pools = [];
  const count = { noOlder: 0, noRoute: 0 };
  const wanted = new Map(); // tokens that are no quote asset -> how many new pools have an older pool against it
  const ways = new Map(); // whether the links change one token into another, asked once for each pair
  const hasRoute = (y, quote) => { const k = `${y}|${quote}`; if (!ways.has(k)) ways.set(k, Boolean(change(y, quote, links, c) && change(quote, y, links, c))); return ways.get(k); };
  const otherOf = (p, r) => asset(asset(p.c0, c) === asset(r.other, c) ? p.c1 : p.c0, c);
  // When both sides are quote assets, every pool of ETH would be an older pool of the other token. Only those of the same pair count then.
  const both = (p) => quotes.has(asset(p.c0, c)) && quotes.has(asset(p.c1, c));
  const olderOf = (r) => { const l = index.older(r.other, r.first.b, r.id); return both(r) ? l.filter(both) : l; };
  for (const r of joined(chain, c, changes)) {
    if (r.reason) { reasons.set(r.id, r.reason); continue; }
    if (r.first.b + 2 * c.wait > c.last) { reasons.set(r.id, 'late'); continue; }
    const olds = olderOf(r);
    if (!olds.length) { reasons.set(r.id, 'noOlder'); count.noOlder++; continue; }
    if (forLinks) { for (const y of new Set(olds.map((p) => asset(asset(p.c0, c) === asset(r.other, c) ? p.c1 : p.c0, c)))) if (!quotes.has(y)) wanted.set(y, (wanted.get(y) ?? 0) + 1); continue; }
    if (!olds.some((p) => hasRoute(otherOf(p, r), asset(r.quote, c)))) { reasons.set(r.id, 'noRoute'); count.noRoute++; continue; }
    const d = deposit(r, c);
    // The lists of older pools are long and mostly the same, so they are made again when they are needed.
    const get = () => olderOf(r).filter((p) => hasRoute(otherOf(p, r), asset(r.quote, c)));
    pools.push({ ...r, kind: 0, pool: r.id, get older() { return get(); }, olderAll: olds.length, deposit: d, size: Math.max(d.quoteUsd, d.otherUsd) });
  }
  if (forLinks) return { index, quotes, wanted: [...wanted].sort((x, y) => y[1] - x[1]).map(([t]) => t) };
  pools.sort((x, y) => y.size - x.size || x.first.b - y.first.b || (x.id < y.id ? -1 : 1));
  return { pools, links, reasons, count };
}
