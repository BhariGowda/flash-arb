// The same calm-period figures for every chain, for the table that compares them. The study of Base and Robinhood Chain is
// only read: LIQ_READONLY keeps this process from adding anything to its folder.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strip } from './eth-gate.js';
import { MIN_DELAY, topShare } from './math.js';
import { addTo, callsTo, daysBetween, group, inCrash, newcomerRows, quantile, samples } from './newcomers.js';
import { analyse, groups as by, keptUsd, repriced, revised, sum, unsold, whereItWent } from './report.js';
import { DIR, Rpc } from './rpc.js';

const low = (a) => a.toLowerCase();
/// Top 3 operators by a measure, over the events given.
export function operatorShare(events, groups, f) {
  const of = new Map(groups.flatMap((g, i) => g.map((a) => [a, i])));
  return topShare([...by(events, (x) => of.get(low(x.liquidator)))].map(([, l]) => sum(l, f)), 3);
}

/// groups is a list of address lists. Without one every address stands for itself.
export function calmFigures(res, groups, delay = MIN_DELAY[res.chain], kept = keptUsd) {
  const days = daysBetween(res.start, res.end, true);
  const month = (v) => (v * 30) / days;
  const calm = res.events.filter((x) => !x.self && !inCrash(x.ts));
  const g = groups ?? [...new Set(calm.map((x) => low(x.liquidator)))].map((a) => [a]);
  const s = strip(repriced(calm, days, delay).list.map((x) => ({ ts: x.ts, usd: x.paidNet })));
  const bonus = sum(calm, (x) => x.bonusUsd);
  const shares = { quotes: operatorShare(calm, g, (x) => x.netUsd), kept: operatorShare(calm, g, kept), bonus: operatorShare(calm, g, (x) => x.bonusUsd) };
  return { chain: res.chain, delay, events: calm.length, bonus: month(bonus), paid: sum(calm, (x) => x.bidUsd) / bonus, kept: month(sum(calm, keptUsd)), unsold: month(unsold(calm)), quoted: sum(calm.filter((x) => x.netUsd !== null), (x) => x.bonusUsd) / bonus,
    elsewhere: (() => { const w = whereItWent(calm); return { usd: w.pools + w.others, share: (w.pools + w.others) / w.bonus }; })(),
    sameBlock: sum(calm.filter((x) => x.delay === 0), (x) => x.bonusUsd) / bonus, winnable: month(s.total), without: month(s.without), left: month(s.left), shares, operators: groups ? new Set(calm.map((x) => g.findIndex((l) => l.includes(low(x.liquidator))))).size : null, addresses: new Set(calm.map((x) => low(x.liquidator))).size };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const load = (c) => JSON.parse(readFileSync(join(DIR, `results-${c}.json`)));
  const [robin, base] = [load('robinhood'), load('base')];
  const rpc = new Rpc('base');
  const grouping = await group(rpc, await addTo(rpc, base), base.lastBlock);
  const fresh = [...new Set(base.events.map((x) => low(x.liquidator)))].filter((a) => base.firstSeen[a] >= base.start).sort();
  const calls = await callsTo(fresh, fresh, samples(base.firstBlock, base.lastBlock));
  const rows = newcomerRows(base, grouping.groups, calls, keptUsd);
  const real = newcomerRows(base, grouping.groups, calls, (x) => (keptUsd(x) === null ? null : keptUsd(x) * (1 - (x.held ?? 0))));
  // Failed transactions were never read on Robinhood Chain, so only the number of newcomers is known there.
  const robinGroups = (await group(new Rpc('robinhood'), await addTo(new Rpc('robinhood'), robin), robin.lastBlock)).groups;
  const p75 = (l) => quantile(l.map((r) => r.monthCalm), 0.75);
  console.log(JSON.stringify([
    { ...calmFigures(base, grouping.groups), newcomers: rows.length, p75Kept: p75(rows), p75Real: p75(real), go: revised(base, rows).go },
    { ...calmFigures(robin, robinGroups), newcomers: newcomerRows(robin, robinGroups, [], keptUsd).length, p75Kept: null, p75Real: null, go: analyse(robin).go },
  ]));
}
