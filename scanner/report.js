// Groups raw logs into distinct gaps, so one gap seen for 50 rounds counts once.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), 'data');
const JOIN_MS = 60_000;
const rows = readdirSync(DATA).filter((f) => f.endsWith('.jsonl')).sort()
  .flatMap((f) => readFileSync(join(DATA, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));

for (const chain of new Set(rows.map((r) => r.chain))) {
  const mine = rows.filter((r) => r.chain === chain);
  const hb = mine.filter((r) => r.type === 'hb');
  const open = new Map();
  const gaps = [];
  for (const r of mine.filter((x) => x.type === 'gap')) {
    const t = Date.parse(r.t);
    let g = open.get(r.route);
    if (!g || t - g.last > JOIN_MS) { g = { route: r.route, first: t, last: t, best: r }; open.set(r.route, g); gaps.push(g); }
    g.last = t;
    if (r.netUsd > g.best.netUsd) g.best = r;
  }
  const rounds = hb.reduce((n, r) => n + r.rounds, 0);
  const closest = Math.max(...hb.map((r) => r.bestBps ?? -Infinity));
  console.log(`\n${chain}: ${rounds} rounds, ${hb.reduce((n, r) => n + r.errors, 0)} errors, ${gaps.length} distinct gaps, closest edge ${closest} bps`);
  console.table(gaps.sort((a, b) => b.best.netUsd - a.best.netUsd).slice(0, 15).map((g) => ({
    route: g.route, netUsd: g.best.netUsd, sizeUsd: g.best.sizeUsd, seconds: Math.round((g.last - g.first) / 1000), firstSeen: new Date(g.first).toISOString().slice(0, 19),
  })));
}
console.log('\nnetUsd is a paper number: no competition, no builder tip, no failed transactions.');
