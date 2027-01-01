// The tighter bound for every UNKNOWN pool, and its test on every pool that pays.
//
//   node --max-old-space-size=4000 engine/newpools/bounds.js robinhood        # after results.js. Needs the meter. Writes bounds-<chain>.json
//   node --max-old-space-size=4000 engine/newpools/bounds.js robinhood test   # only the test
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DAY } from './calc.js';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { DIR, spent } from './rpc.js';
import { results } from './run.js';
import { saved } from './results.js';
import { cap, money } from './holds.js';
import { better, prices, tight } from './tight.js';

const json = (f) => (existsSync(new URL(f, import.meta.url)) ? JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')) : null);
/// The bound that counts in the second verdict: the tighter one when its prices are known, and never more than the first one.
export const second = (p, t) => (t?.usd == null ? p.bound : p.bound === null ? t.usd : Math.min(p.bound, t.usd));
/// The bound that counts in the third verdict: also never more than what the pools hold.
export const third = (p, t) => { const x = second(p, t), h = t?.holds?.usd ?? null; return h === null ? x : x === null ? h : Math.min(x, h); };
/// What our own earlier trades paid into the older pools, in raw quote tokens. null when a third token went in, because then its amount is not known.
export const paidIn = (trades) => trades.reduce((s, t) => (t.way !== 'buyOld' || s === null ? s : t.legs.length === 2 ? s + Number(t.in_) : null), 0);
/// The round trips of earlier new pools within 24 hours that used one of the older pools of this one.
export function earlier(p, mine, winners) {
  return winners.filter((w) => w.id !== p.id && (w.ts < p.ts || (w.ts === p.ts && w.id < p.id)) && p.ts - w.ts <= DAY).map((w) => ({ ...w, trades: w.trades.filter((t) => mine.has(t.old)) })).filter((w) => w.trades.length);
}
async function main(chain, only) {
  const c = CHAINS[chain], { pools, links } = candidates(chain), P = new Map(pools.map((p) => [p.id, p])), by = new Map(results(chain, 'L').map((r) => [r.id, r])), hooks = json(`hooks-${chain}.json`)?.pools ?? {};
  const aged = join(DIR, 'scout', `${chain}-L-aged.jsonl`);
  if (existsSync(aged)) for (const l of readFileSync(aged, 'utf8').split('\n').filter(Boolean)) { const { r } = JSON.parse(l); by.set(r.id, r); }
  const res = saved(chain).pools, paid = res.filter((p) => p.cls === 'PROFITABLE' || p.alone), winners = paid.map((p) => ({ id: p.id, ts: p.ts, block: by.get(p.id).block, trades: by.get(p.id).trades.slice(0, p.alone?.count ?? p.count) }));
  const file = join(DIR, 'scout', `${chain}-bounds.jsonl`), kept = new Map(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { const x = JSON.parse(l); return [x.key, x.v]; }) : []);
  const once = async (key, f) => { const k = createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0, 24); if (!kept.has(k)) { const v = await f(); kept.set(k, v); appendFileSync(file, `${JSON.stringify({ key: k, v })}\n`); } return kept.get(k); };
  const each = async (list, f) => { let i = 0; await Promise.all(Array.from({ length: 4 }, async () => { while (i < list.length) await f(list[i++]); })); };
  const look = (id, block, olds, opt) => once(['payers', id, block, olds.length, [...(opt.refusing ?? [])].sort(), (opt.before ?? []).map((t) => [t.amountIn, t.old, t.way])], () => prices(c, chain, P.get(id), olds, links, block, { ...opt, before: (opt.before ?? []).map((t) => ({ legs: t.legs, amountIn: BigInt(t.amountIn) })) }));
  // The limit on what the pools hold, in dollars. looks: every look at the older prices that counts, v: the prices together, before: our own earlier trades.
  const holds = async (x, looks, v, before = []) => {
    const p = P.get(x.id), r = by.get(x.id), no = (why) => ({ usd: null, why }), unpaid = looks.find((l) => l.unpaid)?.unpaid, added = paidIn(before);
    if (unpaid) return no(unpaid);
    if (r.quoteHeldUsd == null || !Number.isFinite(r.quoteUsd)) return no('what the new pool holds is not known');
    if (added === null) return no('an earlier trade of ours paid a third token into an older pool');
    const of = new Map(p.older.map((o) => [o.pool, o])), best = new Map();
    for (const y of looks.flatMap((l) => l.payers)) best.set(y.pool, { ...y, worth: Math.max(y.worth, best.get(y.pool)?.worth ?? 0) });
    const payers = [...best.values()].sort((a, b) => (a.pool < b.pool ? -1 : 1)), m = await once(['money 2', x.id, r.block, payers], () => money(c, chain, payers.map((y) => ({ p: of.get(y.pool), token: y.token, worth: y.worth })), r.block));
    if (m.sum === null) return no(m.why);
    const old = (m.sum + added) * r.quoteUsd;
    return { usd: cap(r.quoteHeldUsd, old, v), why: null, newPool: r.quoteHeldUsd, olderPools: old };
  };
  const test = { pools: 0, below: [], notRead: 0, smallestRatio: null, holds: { below: [], notRead: 0, smallestRatio: null } }, out = {};
  await each(paid, async (x) => {
    const p = P.get(x.id), r = by.get(x.id), v = await look(x.id, r.block, p.older, {}), t = tight(p, r.block, r.sqrt, v, r.quoteUsd), h = await holds(x, [v], v);
    test.pools++;
    if (h.usd === null) test.holds.notRead++; else {
      if (h.usd < r.grossUsd) test.holds.below.push({ id: x.id, gross: r.grossUsd, holds: h.usd });
      test.holds.smallestRatio = Math.min(test.holds.smallestRatio ?? Infinity, h.usd / r.grossUsd);
    }
    if (t.usd === null) { test.notRead++; return; }
    if (t.usd < r.grossUsd) test.below.push({ id: x.id, gross: r.grossUsd, tight: t.usd });
    test.smallestRatio = Math.min(test.smallestRatio ?? Infinity, t.usd / r.grossUsd);
  });
  console.log(JSON.stringify(test));
  if (only === 'test') return;
  await each(res.filter((x) => x.cls === 'UNKNOWN'), async (x) => {
    const p = P.get(x.id), r = by.get(x.id), refusing = new Set((hooks[x.id]?.older ?? []).map((o) => `${o.pool}|${o.zeroForOne ? 0 : 1}`));
    let v = await look(x.id, r.block, p.older, { refusing }), mine = [];
    const looks = [v];
    if (x.alone) {
      const first = earlier({ id: x.id, ts: x.ts }, new Set(r.trades.map((t) => t.old)), winners), before = first.flatMap((w) => w.trades);
      mine = before;
      const now = before.length ? await look(x.id, r.block, p.older, { refusing, before }) : null;
      if (now) looks.push(now);
      if (now && !now.why) v = { ...v, ...better(v, now) };
      // An earlier trade that does not work again at this block leaves no mark there. Then the older pool is read at the block of that trade, after it.
      if (now?.beforeProfit.some((y) => BigInt(y) < 0n)) for (const w of first) {
        const olds = p.older.filter((o) => w.trades.some((t) => t.old === o.pool)), then = await look(x.id, w.block, olds, { before: w.trades });
        looks.push(then);
        if (then.why || then.beforeProfit.some((y) => BigInt(y) < 0n)) v = { ...v, why: then.why ?? 'an earlier trade of ours could not be repeated' }; else v = { ...v, ...better(v, then) };
      }
      if (now?.why) v = { ...v, why: v.why ?? now.why };
    }
    out[x.id] = { ...tight(p, r.block, r.sqrt, v, r.quoteUsd), holds: await holds(x, looks, v, mine) };
  });
  const ids = Object.keys(out).sort(), read = ids.filter((k) => out[k].usd !== null);
  writeFileSync(new URL(`bounds-${chain}.json`, import.meta.url), `${JSON.stringify({ chain, testOnPoolsThatPay: test, unknown: ids.length, tighter: read.length, limited: ids.filter((k) => out[k].holds.usd !== null).length, pools: Object.fromEntries(ids.map((k) => [k, out[k]])) }, null, 1)}\n`);
  console.log(`${ids.length} unknown pools, ${read.length} with a tighter bound, their sum is $${read.reduce((s, k) => s + out[k].usd, 0).toFixed(2)}, ${read.filter((k) => out[k].usd >= 5).length} of them at $5 or more`);
  const l = ids.filter((k) => out[k].holds.usd !== null);
  console.log(`${l.length} with a limit on what the pools hold, their sum is $${l.reduce((s, k) => s + out[k].holds.usd, 0).toFixed(2)}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('4', `tighter bounds on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2], process.argv[3]));
