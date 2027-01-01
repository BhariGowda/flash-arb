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
import { better, prices, tight } from './tight.js';

const json = (f) => (existsSync(new URL(f, import.meta.url)) ? JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')) : null);
/// The bound that counts in the second verdict: the tighter one when its prices are known, and never more than the first one.
export const second = (p, t) => (t?.usd == null ? p.bound : p.bound === null ? t.usd : Math.min(p.bound, t.usd));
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
  const look = (id, block, olds, opt) => once([id, block, olds.length, [...(opt.refusing ?? [])].sort(), (opt.before ?? []).map((t) => [t.amountIn, t.old, t.way])], () => prices(c, chain, P.get(id), olds, links, block, { ...opt, before: (opt.before ?? []).map((t) => ({ legs: t.legs, amountIn: BigInt(t.amountIn) })) }));
  const test = { pools: 0, below: [], notRead: 0, smallestRatio: null }, out = {};
  await each(paid, async (x) => {
    const p = P.get(x.id), r = by.get(x.id), t = tight(p, r.block, r.sqrt, await look(x.id, r.block, p.older, {}), r.quoteUsd);
    test.pools++;
    if (t.usd === null) { test.notRead++; return; }
    if (t.usd < r.grossUsd) test.below.push({ id: x.id, gross: r.grossUsd, tight: t.usd });
    test.smallestRatio = Math.min(test.smallestRatio ?? Infinity, t.usd / r.grossUsd);
  });
  console.log(JSON.stringify(test));
  if (only === 'test') return;
  await each(res.filter((x) => x.cls === 'UNKNOWN'), async (x) => {
    const p = P.get(x.id), r = by.get(x.id), refusing = new Set((hooks[x.id]?.older ?? []).map((o) => `${o.pool}|${o.zeroForOne ? 0 : 1}`));
    let v = await look(x.id, r.block, p.older, { refusing });
    if (x.alone && !v.why) {
      const first = earlier({ id: x.id, ts: x.ts }, new Set(r.trades.map((t) => t.old)), winners), before = first.flatMap((w) => w.trades);
      const now = before.length ? await look(x.id, r.block, p.older, { refusing, before }) : null;
      if (now && !now.why) v = { ...v, ...better(v, now) };
      // An earlier trade that does not work again at this block leaves no mark there. Then the older pool is read at the block of that trade, after it.
      if (now?.beforeProfit.some((y) => BigInt(y) < 0n)) for (const w of first) {
        const olds = p.older.filter((o) => w.trades.some((t) => t.old === o.pool)), then = await look(x.id, w.block, olds, { before: w.trades });
        if (then.why || then.beforeProfit.some((y) => BigInt(y) < 0n)) v = { ...v, why: then.why ?? 'an earlier trade of ours could not be repeated' }; else v = { ...v, ...better(v, then) };
      }
      if (now?.why) v = { ...v, why: now.why };
    }
    out[x.id] = tight(p, r.block, r.sqrt, v, r.quoteUsd);
  });
  const ids = Object.keys(out).sort(), read = ids.filter((k) => out[k].usd !== null);
  writeFileSync(new URL(`bounds-${chain}.json`, import.meta.url), `${JSON.stringify({ chain, testOnPoolsThatPay: test, unknown: ids.length, tighter: read.length, pools: Object.fromEntries(ids.map((k) => [k, out[k]])) }, null, 1)}\n`);
  console.log(`${ids.length} unknown pools, ${read.length} with a tighter bound, their sum is $${read.reduce((s, k) => s + out[k].usd, 0).toFixed(2)}, ${read.filter((k) => out[k].usd >= 5).length} of them at $5 or more`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('4', `tighter bounds on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2], process.argv[3]));
