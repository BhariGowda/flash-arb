// Reads what `npm run watch` logged: how long gaps live, and which ones we could have reached.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { histogram, median, mergeGaps, unsized } from './gaps.js';

const DIR = join(process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), 'data'), 'watch');
const rows = (existsSync(DIR) ? readdirSync(DIR) : []).filter((f) => f.endsWith('.jsonl')).sort()
  .flatMap((f) => readFileSync(join(DIR, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
if (!rows.length) console.log('nothing logged yet, start with: npm run watch');

const sum = (xs) => +xs.reduce((a, b) => a + b, 0).toFixed(2);
const line = (gaps) => {
  const paying = gaps.filter((g) => g.netUsd > 0);
  return {
    gaps: gaps.length,
    ...histogram(gaps),
    'median reaction': median(gaps.map((g) => g.reactionBlocks)),
    'paper net $': sum(paying.map((g) => g.netUsd)),
    'REACHABLE net $': sum(gaps.map((g) => g.reachableNet)),
    'still paid when quoted $': sum(paying.map((g) => Math.max(0, g.netAtReaction ?? 0))),
  };
};

for (const chain of new Set(rows.map((r) => r.chain))) {
  const mine = rows.filter((r) => r.chain === chain);
  const raw = mine.filter((r) => r.type === 'gap');
  const gaps = mergeGaps(raw);
  const hb = mine.filter((r) => r.type === 'hb');
  const total = (k) => hb.reduce((n, r) => n + (r[k] ?? 0), 0);
  const open = gaps.filter((g) => g.lifetimeBlocks > 0);
  const missed = open.filter((g) => g.netUsd === undefined).length;
  console.log(`\n${chain}: ${(total('seconds') / 60).toFixed(1)} minutes, ${total('logs')} logs, ${raw.length} routes merged into ${gaps.length} distinct gaps (${total('discarded')} routes thrown away while still open)`);
  console.log(`${open.length} gaps outlived their opening block, ${open.length - missed} of them were sized and ${missed} were not`);
  const table = { 'all gaps': line(gaps), 'net above zero': line(gaps.filter((g) => g.netUsd > 0)) };
  for (const s of ['regular', 'extended', 'closed', 'unknown']) {
    const g = gaps.filter((x) => x.session === s);
    if (g.length) table[`stocks, NYSE ${s}`] = line(g);
  }
  console.table(table);
  const why = unsized(raw);
  if (Object.keys(why).length) { console.log('Not sized, by reason'); console.table(why); }
  const lost = mine.filter((r) => r.type === 'discarded');
  if (lost.length) {
    const row = (xs, blocks) => ({ routes: xs.length, sized: xs.filter((g) => g.netUsd !== undefined).length, 'net above zero': xs.filter((g) => g.netUsd > 0).length, 'best net $': Math.max(...xs.map((g) => g.netUsd ?? -Infinity)), 'median blocks': median(xs.map((g) => g[blocks])) });
    console.log('Thrown away against kept, before merging. For the thrown away ones the lifetime is a minimum.');
    console.table({ kept: row(raw, 'lifetimeBlocks'), ...Object.fromEntries([...new Set(lost.map((g) => g.why))].map((w) => [`thrown away: ${w}`, row(lost.filter((g) => g.why === w), 'livedAtLeast')])) });
  }
  const top = gaps.filter((g) => g.netUsd > 0).sort((a, b) => b.netUsd - a.netUsd).slice(0, 10);
  if (top.length) console.table(top.map((g) => ({ route: g.route, openBlock: g.openBlock, lifetime: g.lifetimeBlocks, reaction: g.reactionBlocks, sizeUsd: g.sizeUsd, netUsd: g.netUsd, netAtReaction: g.netAtReaction, reachable: g.reachableNet > 0 })));
}
console.log('\nLifetimes are in blocks (Base 200 ms, Robinhood about 100 ms). Net is a paper number: no competition, no failed transactions.');
