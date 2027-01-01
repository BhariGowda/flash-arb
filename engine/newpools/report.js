// The verdict and the numbers of the report from the saved results. No network, so it gives the same answer every time.
//
//   node --max-old-space-size=6000 engine/newpools/report.js      # writes verdict.json and the part of STUDY.md below the line "## Results"
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { CLASSES, counted, earlyStop, gate, isCalm, MIN_BOUND, OPEN, perMonth, three } from './calc.js';
import { CHAINS } from './chains.js';
import { REASONS } from './rules.js';

const here = (f) => new URL(f, import.meta.url);
const json = (f) => (existsSync(here(f)) ? JSON.parse(readFileSync(here(f), 'utf8')) : null);
const gz = (f) => (existsSync(here(f)) ? JSON.parse(gunzipSync(readFileSync(here(f)))) : null);
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
export const usd = (x) => (x === null || x === undefined ? 'none' : !Number.isFinite(x) ? 'no limit' : `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const int = (x) => x.toLocaleString('en-US');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? ' ---: ' : ' --- ')).join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

/// The nine numbers that the task asks for, for one list of pools.
export function aggregate(pools) {
  const won = pools.filter((p) => p.cls === 'PROFITABLE').map((p) => ({ ts: p.ts, usd: counted(p) })), calm = won.filter((e) => isCalm(e.ts)), t = three(calm), all = three(won);
  const open = pools.filter((p) => OPEN.includes(p.cls));
  return {
    pools: pools.length, classes: Object.fromEntries(CLASSES.map((c) => [c, pools.filter((p) => p.cls === c).length])), events: all.events, net: all.all, largest: all.largest, rest: all.rest,
    november: sum(won.filter((e) => new Date(e.ts * 1000).getUTCMonth() === 10), (e) => e.usd), december: sum(won.filter((e) => new Date(e.ts * 1000).getUTCMonth() === 11), (e) => e.usd),
    calm: { events: t.events, net: t.all, largest: t.largest, rest: t.rest, perMonth: t.a, november: t.b, december: t.c },
    open: open.length, openWithoutBound: open.filter((p) => p.bound === null).length, openBounds: sum(open, (p) => p.bound ?? 0), dropped: pools.filter((p) => p.cls === 'DROPPED').length, droppedBounds: sum(pools.filter((p) => p.cls === 'DROPPED'), (p) => p.bound),
  };
}
/// The verdict from the saved pools of both chains. With `alone` the rule on shared liquidity is left out.
export function verdict(chains, { alone = false } = {}) {
  const pools = chains.flatMap((c) => c.pools).map((p) => (alone && p.alone ? { ...p, ...p.alone } : p));
  return { gate: gate(pools), both: aggregate(pools), chains: Object.fromEntries(chains.map((c) => [c.chain, aggregate(pools.filter((p) => p.chain === c.chain))])) };
}
/// Net profit of the calm pools, without the largest, when gas costs `times` as much or a part of the profit goes to somebody else.
export function sensitivity(pools, { gas = 1, share = 0, fee = 0 }) {
  return three(pools.filter((p) => p.calm && p.gross !== undefined).map((p) => ({ ts: p.ts, usd: (p.gross - gas * p.gasUsd - fee * sum(p.trades ?? [], (t) => t.inUsd)) * (1 - share) })));
}
export { gz, here, int, json, perMonth, REASONS, sum, table, MIN_BOUND, CHAINS, earlyStop, createHash, pathToFileURL, writeFileSync };
