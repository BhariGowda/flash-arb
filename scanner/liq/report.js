// Steps 4 to 6: competition, winnable profit, the verdict, and docs/liquidation-study.md.
import { pctRange, range, rangeSection, rangesOf, usdRange } from './ranges.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { WHY } from './filters.js';
import { direct, median, MIN_DELAY, operators, topShare } from './math.js';
import { daysBetween, inCrash, newcomerRows, quantile, sharedSenders, walletOnly } from './newcomers.js';

const DAYS = 60;

export const FAST_BASE = 53_556_127; // 2026-11-05 18:00 UTC
export const sum = (list, f) => list.reduce((s, x) => s + (f(x) ?? 0), 0);
export const groups = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
export const usd = (x) => (x === null || x === undefined ? 'unknown' : Math.abs(x) >= 1000 ? `${x < 0 ? '-' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}` : `${x < 0 ? '-' : ''}$${Math.abs(x).toFixed(2)}`);
export const pct = (x) => (x === null ? 'n/a' : `${(100 * x).toFixed(1)}%`);
export const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? ' ---: |' : ' --- |')).join('')}`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
export const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ');
const NAMES = { ethereum: 'Ethereum', base: 'Base', robinhood: 'Robinhood Chain' };

export const BIGGEST = '0x9cbb82b990ed997d440db1119d07519777c00005'; // kept the most on Base
export const BANDS = [['same block (0)', (d) => d === 0], ['1', (d) => d === 1], ['2', (d) => d === 2], ['3 to 4', (d) => d > 2 && d < 5], ['5 to 49', (d) => d > 4 && d < 50], ['50 to 4,999', (d) => d > 49 && d < 5000], ['5,000 and more', (d) => d >= 5000]];

/// The profit seen in the Transfer logs, or null when the logs cannot tell: the winner paid from a wallet we cannot link,
/// or the transaction did other business too. Nobody earns much more than the full bonus from a liquidation.
/// One name per operator for every table: its address with the most liquidations in the whole window, the lowest one when two are even.
export function labelsOf(events, groups) {
  const n = new Map();
  for (const x of events) if (!x.self) { const a = x.liquidator.toLowerCase(); n.set(a, (n.get(a) ?? 0) + 1); }
  return new Map(groups.flatMap((g) => { const top = [...g].sort((a, b) => (n.get(b) ?? 0) - (n.get(a) ?? 0) || (a < b ? -1 : 1))[0]; return g.map((a) => [a, top]); }));
}
export const nameOf = (res, a) => res.labels?.get(a.toLowerCase()) ?? a.toLowerCase();

export function keptUsd(x) {
  if (x.seenUsd === null || x.seenUsd === undefined || x.bonusUsd === null || x.dark) return null;
  const before = x.seenUsd + (x.bidUsd && !x.paysGas ? 0 : x.gasUsd ?? 0);
  return before < -0.5 * x.bonusUsd - 1 || before > 1.5 * x.bonusUsd + 1 ? null : x.seenUsd;
}

/// The part of the bonus the winners kept, over the events where the kept profit is known. The others are in neither number.
export function keptShare(events) {
  const l = events.filter((x) => keptUsd(x) !== null);
  const bonus = sum(l, (x) => x.bonusUsd);
  return { share: bonus ? sum(l, keptUsd) / bonus : null, left: sum(events, (x) => x.bonusUsd) ? 1 - bonus / sum(events, (x) => x.bonusUsd) : null };
}

/// Kept profit of some events as text. What nobody can tell is said, not shown as zero.
export function keptText(events, f = keptUsd) {
  const dark = events.filter((x) => keptUsd(x) === null).length;
  if (events.length && dark === events.length) return 'unknown';
  return `${usd(sum(events, (x) => (keptUsd(x) === null ? null : f(x))))}${dark ? ` (${dark.toLocaleString('en-US')} unknown)` : ''}`;
}

/// The part of the kept profit that was still collateral after the transaction: nobody had sold it yet, it only has a price.
export const unsold = (events) => sum(events, (x) => (keptUsd(x) ?? 0) * (x.held ?? 0));
const NO_BIDS = '"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.';

/// What the quotes add up to next to what the winners kept, or null when the quotes do not show a loss.
export function quoteGap(events) {
  const l = events.filter((x) => !x.self);
  const quoted = sum(l, (x) => x.netUsd);
  const kept = sum(l, keptUsd);
  const held = unsold(l);
  if (quoted >= 0) return null;
  if (kept <= 0) return `Our quotes add up to ${usd(quoted)}, and the winners kept ${usd(kept)}.`;
  const stock = held > 0 ? `${usd(held)} of that, ${pct(held / kept)}, was unsold collateral at pool prices` : `Unsold collateral at pool prices does not explain it, its part of that adds up to ${usd(held)}`;
  return `Our quotes add up to ${usd(quoted)} although the winners kept ${usd(kept)}. ${stock}.`;
}

/// Everything the verdict and the tables need, from one chain's results.
export function analyse(res) {
  const r = res.ranges?.[res.days ? 'calm' : 'all']; // where it is unclear whose wallet an address is
  const DAYS = res.days ?? 60;
  const all = res.events.filter((x) => !x.self).map((x) => ({ ...x, seenUsd: keptUsd(x) }));
  const known = all.filter((x) => x.netUsd !== null);
  const win = known.filter((x) => x.win).sort((a, b) => b.netUsd - a.netUsd);
  const perMonth = 30 / DAYS;
  const byLiquidator = [...groups(all, (x) => x.liquidator.toLowerCase())].map(([address, l]) => ({
    address, events: l.length, net: sum(l, (x) => x.netUsd), seen: sum(l, (x) => x.seenUsd), unsold: unsold(l), keptText: keptText(l), unsoldText: keptText(l, (x) => unsold([x])), repaid: sum(l, (x) => x.repaidUsd), bonus: sum(l, (x) => x.bonusUsd), winNet: sum(l.filter((x) => x.win), (x) => x.netUsd), last: Math.max(...l.map((x) => x.ts)), first: res.firstSeen[address] ?? Math.min(...l.map((x) => x.ts)),
  })).sort((a, b) => b.net - a.net);
  const active = byLiquidator.filter((x) => x.last >= res.end - 30 * 86_400);
  const fresh = byLiquidator.filter((x) => x.first >= res.start);
  const total = sum(win, (x) => x.netUsd);
  const largest = win[0]?.netUsd ?? 0;
  const top = [1, 3, 10].map((n) => topShare(byLiquidator.map((x) => x.net), n));
  // Our quotes are too low for the big sales of the big bots, so on their own they make the top look smaller than it is.
  const shares = { net: top[1], seen: topShare(byLiquidator.map((x) => x.seen), 3), bonus: topShare(byLiquidator.map((x) => x.bonus), 3) };
  const worst = Object.values(shares).every((x) => x === null) ? null : Math.max(...Object.values(shares).filter((x) => x !== null));
  const freshProfit = fresh.filter((x) => x.net > 0);
  const checks = [
    { ok: (total - largest) * perMonth > 300, text: `winnable profit without the largest event is ${usd((total - largest) * perMonth)} a month (needs more than $300)` },
    { ok: worst !== null && worst < 0.9, text: `the top 3 liquidators take ${pct(top[1])} of profit by our quotes, ${pctRange(res.chain === 'robinhood' ? r?.top3Address : r?.top3) ?? pct(shares.seen)} of the profit kept on chain${r?.top3 && res.chain !== 'robinhood' ? ' by operator' : ''}, unsold collateral included, and ${pct(shares.bonus)} of the gross bonus (the highest of the three must be under 90%)` },
    { ok: freshProfit.length > 0, text: `${freshProfit.length} addresses that started in the last ${DAYS} days are profitable (needs at least one)` },
  ];
  const op = operators(all);
  const byOperator = [...groups(byLiquidator, (x) => op.get(x.address)).values()].map((l) => ({ net: sum(l, (x) => x.net), seen: sum(l, (x) => x.seen), first: Math.min(...l.map((x) => x.first)), winNet: sum(l, (x) => x.winNet) }));
  const quoted = sum(known, (x) => x.netUsd);
  return { quoted, range: r, shares, worst, byOperator, all, known, win, perMonth, byLiquidator, active, fresh, freshActive: active.filter((x) => x.first >= res.start), freshProfit, total, largest, top, checks, go: checks.every((c) => c.ok) };
}

/// Winnable by the time it was profitable, not just possible. One sale for everything seized in a block.
export function repriced(events, days, d = MIN_DELAY.base, delay = 'paidDelay', net = 'paidNet') {
  const l = events.filter((x) => !x.self && x.win && x[delay] >= d && x[net] > 0).sort((x, y) => y[net] - x[net]);
  const total = sum(l, (x) => x[net]);
  return { list: l, n: l.length, total, month: (total * 30) / days, largest: l[0]?.[net] ?? 0, without: ((total - (l[0]?.[net] ?? 0)) * 30) / days, median: median(l.map((x) => x[net])) };
}

export function newcomerStats(rows, f) {
  const v = rows.map(f);
  return { n: v.length, median: median(v), p75: quantile(v, 0.75), best: v.length ? Math.max(...v) : null, lost: v.filter((x) => x < 0).length, won: v.filter((x) => x >= 300).length };
}

/// The verdict that counts for Base. Calm days only, or with the crash to show what the cut does.
export function revised(res, rows, crash = false) {
  const days = daysBetween(res.start, res.end, !crash);
  const w = repriced(crash ? res.events : res.events.filter((x) => !inCrash(x.ts)), days);
  const s = newcomerStats(rows, (r) => (crash ? r.month : r.monthCalm));
  const checks = [
    { ok: w.without > 300, text: `winnable profit, counted from the first profitable block, is ${usd(w.without)} a month without the largest event (needs more than $300)` },
    { ok: s.p75 !== null && s.p75 >= 300, text: `the top 25% of the ${s.n} independent newcomers starts at ${usd(s.p75)} kept a month, unsold collateral included (needs at least $300)` },
  ];
  return { w, s, checks, go: checks.every((c) => c.ok) };
}

/// The deciding conditions with and without the crash, one table per chain. conditions: [name, needed, [value, ok], [value, ok]].
export function crashTable(chains) {
  const cell = ([v, ok]) => `${v}, ${ok === true ? 'holds' : ok === false ? '**fails**' : ok}`;
  return table(['Condition', 'Needed', 'Without December 3 to 5', 'With the crash'], chains.flatMap(({ name, decides, conditions, go }) => [
    ...conditions.map(([t, need, calm, all]) => [`${name}: ${t}`, need, cell(calm), cell(all)]),
    [`**${name}, all conditions**${decides ? `, ${decides}` : ''}`, '', `**${go[0] ? 'GO' : 'NO-GO'}**`, `**${go[1] ? 'GO' : 'NO-GO'}**`],
  ]));
}

/// What the cut does to the verdicts of the Base and Robinhood Chain study.
const COUNTS = { kept: 'kept, unsold collateral included', share: 'realized by the phase 2 formula', cash: 'realized as the Ethereum study defines it' };
/// The newcomer condition of Base counted in other ways, both ends of the range: [[label, calm, with the crash]].
export function otherCounts(fixes, chain = 'base') {
  const at = (k, period) => range(fixes, chain, (x) => x.quarter?.[period]?.[k]);
  return Object.entries(COUNTS).filter(([k]) => at(k, 'crash')).flatMap(([k, t]) => ['low', 'high'].map((end, i) => [`${t}, ${end} end`, at(k, 'calm')[i], at(k, 'crash')[i]]));
}

/// A GO that only holds in one way of counting has to say so.
export function countText(counts, own) {
  if (!counts.length || own < 300) return [];
  const under = counts.filter(([, , v]) => v < 300);
  if (!under.length) return [`The newcomer condition with the crash holds in all ${counts.length} other ways of counting.`, ''];
  const over = counts.filter(([, , v]) => v >= 300);
  return [`**The GO with the crash depends on how profit is counted.** The rule counts what newcomers kept, unsold collateral included, in the main count, and that decides: ${usd(own)}. ${under.length} of the ${counts.length} other ways of counting are under $300: ${under.map(([t, , v]) => `${t} ${usd(v)}`).join('; ')}.${over.length ? ` At $300 or more: ${over.map(([t, , v]) => `${t} ${usd(v)}`).join('; ')}.` : ''} The phase 2 formula takes the share of the collateral that was sold as the share of the profit that was realized. The Ethereum study counts only the cash left over once the unsold collateral is taken out.`, ''];
}

export function crashText(base, robin, rows, fixes) {
  const [calm, all] = [revised(base, rows), revised(base, rows, true)];
  const part = 1 - calm.w.total / all.w.total;
  const two = (r) => [analyse({ ...r, ranges: undefined, events: r.events.filter((x) => !inCrash(x.ts)), days: daysBetween(r.start, r.end, true) }), analyse({ ...r, ranges: undefined })];
  const [rc, ra] = two(robin);
  const month = (a) => usd((a.total - a.largest) * a.perMonth);
  const both = (i, f) => [rc, ra].map((a) => [f(a), a.checks[i].ok]);
  const counts = otherCounts(fixes);
  const mark = (v) => [usd(v), v >= 300 ? '$300 or more' : '**under $300**'];
  const text = [
    '## The crash was cut out after the data was read', '',
    `December 3 to 5 (UTC) is left out of the calm period. That cut was made after the Base data showed that the crash held most of the profit: ${pct(part)} of what the revised rule finds winnable on Base fell on those three days. The revised rule for Base was written at that point too. So the calm verdict is a judgement about ordinary days, not a test that was fixed in advance.`, '',
    crashTable([
      { name: 'Base', decides: 'the first column decides', conditions: [
        ['winnable a month without the largest event', 'more than $300', ...[calm, all].map((r) => [usd(r.w.without), r.checks[0].ok])], ['top 25% of newcomers starts at, a month', 'at least $300', ...[calm, all].map((r) => [usd(r.s.p75), r.checks[1].ok])], ...counts.map(([t, a, b]) => [`the same, not deciding: ${t}`, '', mark(a), mark(b)])], go: [calm.go, all.go] },
      { name: 'Robinhood Chain', decides: 'the second column decides', conditions: [
        ['winnable a month without the largest event', 'more than $300', ...both(0, month)], ['top 3 share, highest measure', 'under 90%', ...both(1, (a) => pct(a.worst))], ['profitable newcomers', 'at least one', ...both(2, (a) => a.freshProfit.length)]], go: [rc.go, ra.go] },
    ]), '',
    all.go && !calm.go ? '**With the crash included, Base passes both conditions of the revised rule.** The NO-GO for Base therefore rests on leaving those days out. The newcomer condition holds only because of what was earned on those three days.' : `With the crash included the revised rule for Base says ${all.go ? 'GO' : 'NO-GO'}, without it ${calm.go ? 'GO' : 'NO-GO'}.`, '',
    ...(all.go ? countText(counts, all.s.p75) : []),
  ];
  return text;
}

/// The same three questions with other assumptions, to see whether the answer hangs on one of them.
export function variants(res, a) {
  const month = (list, f = (x) => x.netUsd) => { const v = list.map(f).sort((x, y) => y - x); return [v.reduce((s, x) => s + x, 0) * a.perMonth, (v.reduce((s, x) => s + x, 0) - (v[0] ?? 0)) * a.perMonth, v.length]; };
  const d = MIN_DELAY[res.chain];
  const rows = [
    ['as defined', ...month(a.win)],
    ['profit kept on chain, unsold collateral included, instead of our quote', ...month(a.all.filter((x) => x.delay >= d && x.seenUsd > 0), (x) => x.seenUsd)],
    ['unknown quotes replaced by the profit kept on chain, unsold collateral included', ...month(a.all.filter((x) => x.delay >= d && (x.netUsd ?? x.seenUsd) > 0), (x) => x.netUsd ?? x.seenUsd)],
    ['delay of at least 1 block', ...month(a.known.filter((x) => x.delay >= 1 && x.netUsd > 0))],
    ['delay of at least 2 blocks', ...month(a.known.filter((x) => x.delay >= 2 && x.netUsd > 0))],
    ['delay of at least 25 blocks', ...month(a.known.filter((x) => x.delay >= 25 && x.netUsd > 0))],
  ];
  // Base made a block every 2 seconds until this one, and every 200 ms since. One slow block is longer than three fast ones.
  if (res.chain === 'base') rows.push(['one block is enough while blocks took 2 seconds', ...month(a.known.filter((x) => x.netUsd > 0 && x.delay >= (x.block < FAST_BASE ? 1 : d)))]);
  if (a.win.some((x) => x.early !== undefined)) rows.push([`already profitable ${d} blocks before it was taken`, ...month(a.win.filter((x) => x.early > 0))]);
  if (a.win.some((x) => x.crowd !== undefined)) rows.push(['everything seized in one block sold as one trade', ...month(a.win.filter((x) => x.crowd > 0), (x) => Math.min(x.crowd, x.netUsd))]);
  return rows;
}

export function chainReport(res, title) {
  const DAYS = res.days ?? 60;
  const a = analyse(res);
  const name = NAMES[res.chain];
  const { all, known, win } = a;
  const out = [];
  const p = (...x) => out.push(...x, '');
  const repaid = sum(all, (x) => x.repaidUsd);

  p(title ?? `## ${name}: ${a.go ? 'GO' : 'NO-GO'}`);
  if (!title) p(a.checks.map((c) => `- ${c.ok ? 'Holds' : '**Fails**'}: ${c.text}.`).join('\n'));

  if (!res.days) p('### Coverage');
  if (!res.days) p(table(['', 'Events'], [
    ['`Liquidate` logs on chain', res.check.chain.toLocaleString('en-US')],
    ['same events returned by the Morpho API', `${res.check.api.toLocaleString('en-US')} (${res.check.onlyChain} missing, ${res.check.onlyApi} extra)`],
    ['random events confirmed field by field on a second RPC', `${res.spot.ok} of ${res.spot.asked}`],
    ...(res.sources?.asked ? [['past state from public endpoints, identical on Alchemy', `${res.sources.ok} of ${res.sources.asked}`]] : []),
    ['left after the market filters', res.keptEvents.toLocaleString('en-US')],
    ['self-liquidations removed', res.events.filter((x) => x.self).length],
    ['measured', `${all.length.toLocaleString('en-US')} (${pct(res.doneRepaidUsd / res.keptRepaidUsd)} of the repaid value)`],
    ['profit unknown, no pool we can quote', `${(all.length - known.length).toLocaleString('en-US')} (${usd(sum(all.filter((x) => x.netUsd === null), (x) => x.repaidUsd))} repaid)`],
  ]));

  p('### What was paid');
  p(table(['', `${DAYS} days`, 'Median per event'], [
    ['Repaid', usd(repaid), usd(median(all.map((x) => x.repaidUsd)))],
    ['Seized, at the oracle price', usd(repaid + sum(all, (x) => x.bonusUsd)), usd(median(all.map((x) => x.repaidUsd + x.bonusUsd)))],
    ['Bonus, at the oracle price', usd(sum(all, (x) => x.bonusUsd)), usd(median(all.map((x) => x.bonusUsd)))],
    ['Bad debt', usd(sum(all, (x) => x.badDebtUsd)), usd(median(all.map((x) => x.badDebtUsd)))],
    ['Gas, all of it', usd(sum(all, (x) => x.gasUsd)), usd(median(all.map((x) => x.gasUsd)))],
    [res.chain === 'base' ? 'of which priority fee' : 'of which above the base fee', usd(sum(all, (x) => x.tipUsd)), usd(median(all.map((x) => x.tipUsd)))],
    ['Auction bids paid by the winners', usd(sum(all, (x) => x.bidUsd)), usd(median(all.map((x) => x.bidUsd ?? 0)))],
    ['Net profit by our quotes, before auction bids', usd(sum(known, (x) => x.netUsd)), usd(median(known.map((x) => x.netUsd)))],
    [`Profit kept on chain after bids, unsold collateral included, ${all.filter((x) => x.seenUsd !== null).length.toLocaleString('en-US')} events where the logs show it`, usdRange(a.range?.kept) ?? usd(sum(all, (x) => x.seenUsd)), usd(median(all.map((x) => x.seenUsd).filter((x) => x !== null)))],
    ['of which unsold collateral at pool prices, not realized in the transaction', usd(unsold(all)), ''],
  ]));
  p(NO_BIDS);

  if (quoteGap(all)) p(`${quoteGap(all)} The section "Why our quotes show a loss" explains it.`);

  p('### How long they were available');
  const rows = BANDS.map(([label, f]) => { const l = all.filter((x) => f(x.delay)); return [label, l.length.toLocaleString('en-US'), pct(l.length / all.length), usd(sum(l, (x) => x.repaidUsd)), pct(sum(l, (x) => x.repaidUsd) / repaid), usd(sum(l, (x) => x.netUsd))]; });
  p(table(['delayBlocks', 'Events', 'Share', 'Repaid', 'Share of value', 'Net profit'], rows));

  p('### What made them liquidatable');
  p(table(['Trigger', 'Events', 'Repaid', 'Landed in the same block', 'Next block', 'Later', 'Net profit'], [...groups(all, (x) => x.trigger)].sort((x, y) => sum(y[1], (z) => z.repaidUsd) - sum(x[1], (z) => z.repaidUsd)).map(([t, l]) => [t, l.length.toLocaleString('en-US'), usd(sum(l, (x) => x.repaidUsd)), l.filter((x) => x.delay === 0).length.toLocaleString('en-US'), l.filter((x) => x.delay === 1).length.toLocaleString('en-US'), l.filter((x) => x.delay > 1).length.toLocaleString('en-US'), usd(sum(l, (x) => x.netUsd))])));
  const o = all.filter((x) => x.trigger === 'oracle');
  const bundled = o.filter((x) => x.delay === 0 && x.sameTx);
  p(`Of the liquidations an oracle update caused, ${pct(sum(o.filter((x) => x.delay === 0), (x) => x.repaidUsd) / sum(o, (x) => x.repaidUsd))} by value landed in the same block as the update and ${pct(sum(o.filter((x) => x.delay === 1), (x) => x.repaidUsd) / sum(o, (x) => x.repaidUsd))} in the next one. In ${bundled.length.toLocaleString('en-US')} of them (${usd(sum(bundled, (x) => x.repaidUsd))}) the price update was inside the liquidator's own transaction.`);

  const stock = all.filter((x) => x.stock);
  if (stock.length) {
    p('### Stock collateral');
    p(table(['NYSE session', 'Events', 'Repaid', 'Net profit', '`oraclePaused()` true', 'Winnable'], [...groups(stock, (x) => x.session)].map(([s, l]) => [s, l.length, usd(sum(l, (x) => x.repaidUsd)), usd(sum(l, (x) => x.netUsd)), l.some((x) => x.paused !== null) ? l.filter((x) => x.paused).length : 'no such function', l.filter((x) => x.win).length])));
  }

  p('### Competition');
  p(table(['', ''], [
    ['Liquidator addresses', a.byLiquidator.length],
    ['of which profitable', a.byLiquidator.filter((x) => x.net > 0).length],
    ['Share of profit, top 1', pct(a.top[0])], ['Share of profit, top 3', pct(a.top[1])], ['Share of profit, top 10', pct(a.top[2])],
    ['Active in the last 30 days', a.active.length],
    [`of which made their first liquidation ever in the last ${DAYS} days`, a.freshActive.length],
    [`Started in the last ${DAYS} days and profitable`, a.freshProfit.length],
    [`Share of profit kept on chain, unsold collateral included, top 3 ${a.range?.top3 ? 'operators' : 'addresses'}`, pctRange(a.range?.top3) ?? pct(a.shares.seen)],
    ['Share of the gross bonus, top 3', pct(a.shares.bonus)],
    ['Operators, when contracts called by the same sender count as one', a.byOperator.length],
    ['Share of profit, top 1 / 3 / 10 operators', [1, 3, 10].map((n) => pct(topShare(a.byOperator.map((x) => x.net), n))).join(' / ')],
    [`Operators with no address older than ${DAYS} days and a profit`, a.byOperator.filter((x) => x.first >= res.start && x.net > 0).length],
  ]));
  const line = (x) => [`\`${x.address}\``, `\`${nameOf(res, x.address).slice(0, 10)}\``, x.events.toLocaleString('en-US'), usd(x.repaid), usd(x.net), x.keptText, x.unsoldText, usd(x.winNet), day(x.first).slice(0, 10)];
  const head = ['Liquidator address', 'Operator', 'Events', 'Repaid', 'Net by our quotes, before bids', 'Kept on chain, after bids', 'of which unsold', 'Winnable part', 'First ever'];
  p(NO_BIDS);
  p(table(head, a.byLiquidator.slice(0, 10).map(line)));
  if (a.freshProfit.length) p(`Best of the ones that started in the last ${DAYS} days:`, '', table(head, a.freshProfit.slice(0, 8).map(line)));

  p('### By market');
  p(table(['Market', 'LLTV', 'Events', 'Repaid', 'Net profit', 'Liquidators', 'Top 1', 'Top 3', 'Top 10', 'Winnable a month'], [...groups(all, (x) => x.market)].sort((x, y) => sum(y[1], (z) => z.repaidUsd) - sum(x[1], (z) => z.repaidUsd)).slice(0, 20).map(([id, l]) => {
    const by = [...groups(l, (x) => x.liquidator.toLowerCase()).values()].map((g) => sum(g, (x) => x.netUsd));
    return [`${l[0].pair} \`${id.slice(0, 8)}\``, l[0].lltv, l.length.toLocaleString('en-US'), usd(sum(l, (x) => x.repaidUsd)), usd(sum(l, (x) => x.netUsd)), by.length, pct(topShare(by, 1)), pct(topShare(by, 3)), pct(topShare(by, 10)), usd(sum(l.filter((x) => x.win), (x) => x.netUsd) * a.perMonth)];
  })));

  p('### Winnable profit');
  p(`Winnable means a net profit above zero and a delay of at least ${MIN_DELAY[res.chain]} blocks.`);
  p(table(['', ''], [
    ['Winnable events', win.length.toLocaleString('en-US')], [`Total in ${DAYS} days`, usd(a.total)], ['A month', usd(a.total * a.perMonth)], ['Median event', usd(median(win.map((x) => x.netUsd)))],
    ['Largest event', `${usd(a.largest)} (${pct(a.total ? a.largest / a.total : null)} of the total)`], ['A month without the largest', usd((a.total - a.largest) * a.perMonth)],
  ]));
  const weeks = [...groups(win, (x) => Math.floor((x.ts - res.start) / 604_800))].sort((x, y) => x[0] - y[0]).map(([w, l]) => [day(res.start + w * 604_800).slice(0, 10), l.length, usd(sum(l, (x) => x.netUsd)), usd(Math.max(...l.map((x) => x.netUsd)))]);
  if (win.length) p(table(['Week starting', 'Winnable events', 'Profit', 'Largest'], weeks));
  if (win.length) p(table(['Largest winnable events', 'Market', 'Repaid', 'Net by our quotes, before bids', 'Kept on chain, after bids', 'of which unsold', 'Delay', 'Trigger', 'Operator'], win.slice(0, 12).map((x) => [`${day(x.ts)} \`${x.tx.slice(0, 12)}\``, x.pair, usd(x.repaidUsd), usd(x.netUsd), keptText([x]), keptText([x], (y) => unsold([y])), x.delay.toLocaleString('en-US'), x.trigger, `\`${nameOf(res, x.liquidator).slice(0, 10)}\``])));
  if (win.length) {
    const days = [...groups(win, (x) => day(x.ts).slice(0, 10))].map(([d, l]) => [d, l.length, sum(l, (x) => x.netUsd)]).sort((x, y) => y[2] - x[2]);
    p(`Winnable profit came on ${days.length} of ${DAYS} days. The best ${Math.min(3, days.length)}: ${days.slice(0, 3).map(([d, n, v]) => `${d} (${n} events, ${usd(v)})`).join(', ')}. Without them it is ${usd((a.total - days.slice(0, 3).reduce((t, x) => t + x[2], 0)) * a.perMonth)} a month.`);
  }
  p('The same question with other assumptions:');
  p(table(['Assumption', 'A month', 'Without the largest', 'Events'], variants(res, a).map(([t, x, y, n]) => [t, usd(x), usd(y), n.toLocaleString('en-US')])));
  return { text: out.join('\n'), a };
}
/// Real tokens among them were not measured, so say how much they could change at most.
/// How many operators the bonus of these markets could lift to $300 a month, if all of it were profit.
function lift(l) {
  const lifted = Math.floor(sum(l, (m) => m.bonusUsd) / (300 * (DAYS / 30)));
  return `That is enough to lift ${lifted ? `at most ${lifted} operator${lifted > 1 ? 's' : ''}` : 'no operator'} to $300 a month.`;
}

/// Leaving out what an owner controls is a choice, so say what it could cost and that accepted feeds have owners too.
export function ownerBound(l) {
  const bonus = sum(l, (m) => m.bonusUsd);
  if (!l.length) return '';
  return `**Leaving out markets whose price an owner or role can change is a judgement.** Many price feeds we accept can also be changed by their owners: the owner of a Chainlink feed proxy, a multisig of Chainlink, can point it to another source. We trust some owners and not others. The ${l.length} market${l.length > 1 ? 's' : ''} left out for this reason had a full bonus of ${usd(bonus)} in ${DAYS} days, before any cost. ${lift(l)}`;
}

export function loanBound(l) {
  const bonus = sum(l, (m) => m.bonusUsd);
  const dark = sum(l, (m) => m.unpriced);
  if (!l.length || !bonus) return dark ? ` ${dark} events there have no price, so their size is unknown.` : '';
  return ` These markets were not measured. Their full bonus, before any cost, was ${usd(bonus)} in ${DAYS} days${dark ? `, plus ${dark} events without a price` : ''}. ${lift(l)}`;
}

export function exclusions(res) {
  const ex = res.markets.filter((m) => m.excluded);
  const n = (x) => x.toLocaleString('en-US');
  const none = (l) => sum(l, (m) => m.unpriced);
  const money = (l, f) => (none(l) && !sum(l, f) ? 'unknown' : `${usd(sum(l, f))}${none(l) ? ` (${none(l)} events unknown)` : ''}`);
  const by = [...groups(ex, (m) => m.excluded.why)].sort((x, y) => (x[0] < y[0] ? -1 : 1));
  const out = [table(['Reason', 'Markets', 'Events', 'Repaid', 'Full bonus at the oracle price'], by.map(([why, l]) => [why, l.length, n(sum(l, (m) => m.events)), money(l, (m) => m.repaidUsd), money(l, (m) => m.bonusUsd)])), ''];
  // One borrower who moves large sums in circles would otherwise look like a market that was missed.
  const from = new Map();
  for (const m of ex) for (const [b, v] of Object.entries(m.borrowers ?? {})) from.set(b, (from.get(b) ?? 0) + v);
  const total = sum(ex, (m) => m.repaidUsd);
  const top = [...from].sort((x, y) => y[1] - x[1])[0];
  if (top && total > 0 && top[1] > 0.5 * total) out.push(`${usd(top[1])} of the ${usd(total)} repaid in excluded markets, ${pct(top[1] / total)}, are positions of one borrower, \`${top[0]}\`, in ${ex.filter((m) => m.borrowers?.[top[0]] > 0).length} markets with ${[...new Set(ex.filter((m) => m.borrowers?.[top[0]] > 0).map((m) => m.excluded.why))].join(' or ')}. ${(() => { const l = ex.filter((m) => m.borrowers?.[top[0]] > 0); return `Those markets had ${n(new Set(l.flatMap((m) => Object.keys(m.borrowers))).size)} borrowers in all and hold ${pct(sum(l, (m) => m.repaidUsd) / total)} of the repaid value.`; })()} The bonus is a number at the price of those oracles, not money somebody could earn.`, '');
  const changed = ex.filter((m) => m.excluded.why === WHY.owner);
  const open = ex.filter((m) => m.excluded.why === WHY.unclear);
  const fixed = ex.filter((m) => m.excluded.why === WHY.fixed);
  const short = (m) => `\`${m.id.slice(0, 10)}\``;
  const hidden = changed.filter((m) => /through the proxy|after a delay|the answer Morpho gets/.test(m.excluded.detail));
  const quiet = ex.filter((m) => /No simulated call changed|price\(\) stayed the same/.test(m.excluded.detail));
  const delegate = changed.filter((m) => m.excluded.detail.includes('setDelegate(address)'));
  out.push(`**Can the function really change the price?** A telling name is not enough, so every such function was called in a simulation, right before the last liquidation of the market, by the owner and every other address the contract gives away. Where a call went through and price() stayed the same, it was tried again: through the proxy in front of the contract, with the price read a day later, and with the price as Morpho sees it. In ${changed.length} markets price() changed, or the published source names who may change it.${delegate.length ? ` In ${delegate.length} of them the function is setDelegate(address). There it is no voting or endpoint delegate: it swaps the contract that price() is read from.` : ''} ${fixed.length} markets have a fixed price or no source outside the oracle. ${open.length ? `${open.length} stay unclear, with ${usd(sum(open, (m) => m.repaidUsd))} repaid and a full bonus of ${usd(sum(open, (m) => m.bonusUsd))}${sum(open, (m) => m.bonusUsd) < 100 ? ', too little to matter for any condition' : ''}.` : 'None stays unclear.'} ${hidden.length ? `In ${hidden.length} market${hidden.length > 1 ? 's' : ''} only the second look showed the change: ${hidden.map(short).join(', ')}. ` : ''}${quiet.length ? `In ${quiet.length} (${quiet.map(short).join(', ')}, full bonus ${usd(sum(quiet, (m) => m.bonusUsd))}) no call we could simulate moved the price. ${quiet.length > 1 ? 'They stay' : 'It stays'} out for the reason in the list, not because the function was shown to change the price.` : 'No market is left out for a function that did not move its price in a simulation.'} The check decides the reason, not which markets are left out, so nothing was measured again.`, '');
  out.push(ownerBound(changed), '');
  out.push('A loan token that is not verified by our rule is not a fake. The rule only knows tokens that a market listed by Morpho lends, and real ones such as DAI on Base fall outside it.' + loanBound(ex.filter((m) => m.excluded.why === WHY.loan)), '');
  const list = ex.sort((x, y) => (x.excluded.why < y.excluded.why ? -1 : x.excluded.why > y.excluded.why ? 1 : y.events - x.events));
  out.push(`<details><summary>All ${ex.length} excluded markets</summary>\n\n${table(['Market', 'Id', 'Events', 'Repaid', 'Reason', 'Detail'], list.map((m) => [m.pair, `\`${m.id.slice(0, 10)}\``, m.events, money([m], (y) => y.repaidUsd), m.excluded.why, m.excluded.detail]))}\n\n</details>`);
  return out.join('\n');
}

/// How the row that charges every transaction treats a relay.
export const ownOnce = (events, groups) => { const n = sharedSenders(events, groups); return n ? `${n} senders worked for more than one operator. Their transactions are divided by the liquidations they sent for each, so none is charged twice.` : 'No sender worked for more than one operator.'; };

/// Every join between the addresses of the largest operators, with what proves it.
export function joins(events, grouping, f, what, labels) {
  const of = new Map(grouping.groups.flatMap((l, i) => l.map((a) => [a, i])));
  const by = [...groups(events.filter((x) => !x.self), (x) => of.get(x.liquidator.toLowerCase()))].map(([i, l]) => ({ i, l, v: sum(l, f) })).sort((x, y) => y.v - x.v).slice(0, 10);
  const total = sum([...groups(events.filter((x) => !x.self), (x) => of.get(x.liquidator.toLowerCase())).values()].map((l) => sum(l, f)).filter((v) => v > 0), (v) => v);
  const short = (a) => `\`${a.slice(0, 8)}\``;
  const says = { bytecode: () => 'same bytecode without constants', sender: (e) => `sender \`${e.via}\` called both`, wallet: (e) => `both paid into \`${e.via}\``, funder: (e) => `first funded by \`${e.via}\`` };
  return table(['Operator', what, 'Share', 'Addresses', 'Transactions sent through another contract', 'Evidence for each join'], by.map(({ i, l, v }) => {
    const mine = grouping.groups[i];
    const kinds = groups(grouping.evidence.filter((e) => mine.includes(e.list[0])), (e) => `${e.why}|${[...e.list].sort().join()}`);
    const proof = [...kinds.values()].map((es) => `${es[0].list.map(short).join(', ')}: ${says[es[0].why](es[0]).replace('called both', es[0].list.length > 2 ? 'called all' : 'called both').replace('both paid', es[0].list.length > 2 ? 'all paid' : 'both paid')}${es.length > 1 ? ` and ${es.length - 1} more like it` : ''}`);
    const txs = new Set(l.map((x) => x.tx));
    const far = new Set(l.filter((x) => !direct(x)).map((x) => x.tx));
    return [`\`${labels.get(l[0].liquidator.toLowerCase())}\``, usd(v), pct(total ? v / total : null), mine.length, `${far.size.toLocaleString('en-US')} of ${txs.size.toLocaleString('en-US')}`, mine.length === 1 ? 'one address, no join' : proof.join('; ')];
  }));
}
export const JOINS = 'A sender joins two liquidators only when it called both itself. Relays, bundlers and shared executors send for many people, so what comes through them joins nobody. A receive-only wallet joins only those that paid it themselves, because pools and routers pay their own fees to addresses that every trader then seems to share. In every table an operator is named after its address with the most liquidations in the 60 days.';

const METHOD = `## Method

1. **Events.** Every \`Liquidate\` log of Morpho Blue in the window, read from the chain and compared with Morpho's GraphQL API. Blockscout sits behind a browser check on both chains and was not used.
2. **Bonus.** \`min(1.15, 1 / (0.3 * LLTV + 0.7))\`, checked against the price the oracle returned on chain.
3. **When it became liquidatable.** One call at a past block first accrues the interest, then reads the market, the position and the oracle price, and applies Morpho's own health check. Blocks B-1 to B-6 are checked one by one, then the search doubles its step and closes in on the first unhealthy block. \`delayBlocks\` is the liquidation block minus that block, so 0 means the position was still healthy at the end of the block before. An oracle that reverts counts as not liquidatable.
4. **Trigger.** Oracle if the price moved between the last healthy and the first unhealthy block, interest if only the debt grew, user if the borrower changed the position. For a delay of 0 the price comes from the liquidation itself.
5. **Net profit by our quotes.** The seized collateral sold at the block before, with the scanner's own quoters, straight or through one other token, split over routes from $5,000 up, minus the debt repaid and the gas the winner paid. Auction bids are not subtracted. No pool means unknown, not zero.
6. **Kept on chain.** What the winner's addresses had more of afterwards, from the Transfer logs, minus the auction bid and gas. Bids come from the event of the auction contract. ETH that was wrapped or unwrapped is followed through native balances. Collateral that was kept, as a balance or as a new Morpho position, counts at what the pools paid for $1,000 of it at the end of the block, or at the oracle price where they gave no usable quote. So kept profit is not the same as realized profit: "unsold" is the kept profit times the share of the seized collateral the winner still held after the transaction, and what it brought later is not known. It decides the newcomer condition of the revised Base verdict, not the profit in the others.
7. **Share of profit** counts only liquidators with a profit by our quotes. **First ever** is the first liquidation of that address since Morpho was deployed on that chain.
8. A month is the total times 30 divided by the days covered: ${DAYS}, or 57 in the calm period. For a newcomer it is the days since its first liquidation, at least 30.

Checked by hand during the study, not repeated by the script:

- Morpho Blue has code and answers \`owner()\` at both addresses. USDG at \`0x5fc5...d168\` is Global Dollar with 6 decimals. A copy at \`0x8C86...3988796\` is excluded.
- The bonus formula matches the oracle price of 14 Robinhood Chain liquidations to within 2 parts in a billion.
- The delays were tested a second way, by simulating Morpho's own \`liquidate()\` at the blocks around the first unhealthy one: 28 of 28 on Base and 16 of 16 on Robinhood Chain agree. The sample holds the largest winnable events and the largest ones with a delay of 0.
- Several oracles read Chainlink SVR feeds, which auction the right to act on a new price before anyone else. That fits the many liquidations in the same block, often in the same transaction, as the price update. Bids are read from the event of the auction contract, and the winner is the liquidator in the \`Liquidate\` log, because a relay sends the transaction.`;

const SUPERSEDED = `This was the first verdict for Base. It does not count any more and is kept for the record. It was replaced for three reasons:

- It started the clock when a position became unhealthy. Bots act when it becomes profitable, so an event could look open for a long time while nobody could earn anything.
- It quoted liquidations in the same block one by one, though they all sell into the same pools.
- Most of its profit came from the crash of December 3 to 5.

The profit kept on chain was also wrong in the first draft: auction bids are paid in ETH, which leaves no Transfer log, so they were counted as profit. All numbers here are corrected.`;

const LIMITS = `## Unknowns and limits

- **Winnable is a ceiling, not a forecast.** It says a liquidation stood open for some blocks. It does not say a newcomer would have beaten the address that took it, or the others who tried and failed.
- **The gas is the winner's.** Outbidding them costs more. Failed attempts are charged only in the newcomer tables of the revised Base verdict, from a sample.
- **Quotes are too low for big trades and too high in a crowd.** We only know the pools the scanner covers (Uniswap V2 to V4 without hooks, PancakeSwap, SushiSwap, Aerodrome concentrated), the best six per pair, listed as of the end of the window. Winners also use other venues and their own stock, so large sales look worse here than they were. The other way round, liquidations in one block are each quoted as if they were alone. The row "sold as one trade" corrects that.
- **Base changed its block time.** Blocks took 2 seconds until block 53,556,127 (2026-11-05 18:00 UTC) and 200 ms since. The 3 block rule means 6 seconds before that and 0.6 seconds after.
- **A new address is not always a new operator.** Old ones deploy new contracts, so the newcomer numbers are an upper limit. The revised Base verdict groups addresses by operator, but two contracts of one person with no link on chain still count as two, and only the busiest sender of each liquidator was traced to its first funder.
- **NYSE session** uses the regular calendar.
- **Alchemy CU** are counted from the published price of each call, not read from the bill.`;

const share = (l, f) => pct(l.length ? l.filter(f).length / l.length : null);
function habits(rows) {
  const l = rows.flatMap((r) => r.calm);
  const pairs = [...groups(l, (x) => x.pair)].map(([k, v]) => [k, sum(v, (x) => keptUsd(x)), v.length]).sort((x, y) => y[1] - x[1]).slice(0, 5);
  return [rows.length, l.length, usd(median(l.map((x) => x.repaidUsd))), share(l, (x) => x.bidUsd > 0), share(l, (x) => x.trigger === 'oracle'), share(l, (x) => x.trigger === 'interest'), share(l, (x) => x.trigger === 'user'), share(l, (x) => x.delay === 0), usd(median(l.map((x) => x.gasUsd))), pairs.map(([k, v, n]) => `${k} ${usd(v)} (${n})`).join(', ')];
}

/// Where the gross bonus went. The parts add up to the bonus, `rest` is what does not.
export function whereItWent(events) {
  const l = events.filter((x) => !x.self && x.bonusUsd !== null && x.seenUsd !== undefined);
  const gas = (x) => (x.paysGas ? x.gasUsd : 0);
  const unread = l.filter((x) => keptUsd(x) === null);
  const read = l.filter((x) => keptUsd(x) !== null);
  const parts = {
    bonus: sum(l, (x) => x.bonusUsd), bids: sum(read, (x) => x.bidUsd), pools: sum(read, (x) => x.pools), gap: sum(read, (x) => x.gap), gas: sum(read, gas),
    others: sum(read, (x) => x.others), kept: sum(read, (x) => x.seenUsd), unsold: unsold(read), unread: sum(unread, (x) => x.bonusUsd),
  };
  parts.rest = sum(read, (x) => x.rest);
  return parts;
}

/// One row per sale: everything one transaction seized of one collateral for one loan token. Sales with an unknown quote are left out.
export function sales(events) {
  const l = [...groups(events.filter((x) => !x.self), (x) => `${x.tx}|${x.collateral}|${x.pair.split('/')[1]}`).values()];
  return l.filter((s) => s.every((x) => x.netUsd !== null && x.bonusUsd !== null)).map((s) => {
    const f = (k) => sum(s, (x) => x[k]);
    // What selling costs compared with the oracle price: by our quotes, and in the pools the winner really used.
    return { pair: s[0].pair, held: s[0].held, swaps: s[0].swaps, value: f('repaidUsd') + f('bonusUsd'), net: f('netUsd'), quoted: f('bonusUsd') - f('netUsd') - f('gasUsd'), paid: f('pools'), kept: sum(s, keptUsd), unsold: unsold(s) };
  });
}

/// Why the quotes add up to a loss, what depends on them, and whether better ones could change a verdict.
export function whyNegative(base, robin, grouping, calls) {
  const out = [];
  const p = (...x) => out.push(...x, '');
  const all = sales(base.events);
  const calm = sales(base.events.filter((x) => !inCrash(x.ts)));
  const m = (v) => `${v < 0 ? '-' : ''}$${(Math.abs(v) / 1e6).toFixed(2)}M`;
  const total = (l, k) => sum(l, (x) => x[k]);
  const kept = (x) => x.held >= 0.9;
  const sold = (x) => x.held !== null && x.held < 0.1;
  const rows = [['Collateral kept (90% or more)', kept], ['of these, worth $100,000 or more', (x) => kept(x) && x.value >= 1e5], ['Collateral partly kept', (x) => x.held >= 0.1 && x.held < 0.9], ['Collateral sold (under 10% kept)', sold],
    ['of these, only through pools we quote', (x) => sold(x) && x.swaps[0] > 0 && !x.swaps[1]], ['of these, through at least one pool we do not quote', (x) => sold(x) && x.swaps[1] > 0], ['All sales with a quote', () => true]];
  p('## Why our quotes show a loss while the winners kept millions');
  p(`On Base our quotes add up to ${m(total(all, 'net'))} in 60 days, while the logs show ${m(sum(base.events.filter((x) => !x.self), keptUsd))} kept. Of that, ${m(unsold(base.events.filter((x) => !x.self)))} was collateral not sold in the liquidation transaction, valued at pool prices. The quotes ask what a seller would have got by selling everything at once, one block earlier, in the pools we know. Most of the value was not sold that way in the liquidation transaction.`);
  p(table(['Sales on Base', 'Number', 'Value', 'Net by our quotes, before bids', 'Selling cost, our quotes', 'Selling cost, really paid', 'Kept on chain, after bids', 'of which unsold', 'Net by our quotes, before bids, calm'], rows.map(([t, f]) => { const l = all.filter(f); return [t, l.length.toLocaleString('en-US'), m(total(l, 'value')), m(total(l, 'net')), m(total(l, 'quoted')), m(total(l, 'paid')), m(total(l, 'kept')), m(total(l, 'unsold')), m(total(calm.filter(f), 'net'))]; })));
  p(`${NO_BIDS} The bids on these sales were ${m(sum(base.events.filter((x) => !x.self && x.netUsd !== null), (x) => x.bidUsd))}.`);
  p('A sale is what one transaction seized of one collateral. Selling cost is what is lost against the oracle price in fees, slippage and pools that pay less. Collateral moved into the winner\'s own Morpho position counts as kept. Sales without a quote are left out, so the last row keeps slightly less than the total above.');
  const [k, s] = [all.filter(kept), all.filter(sold)];
  const big = k.filter((x) => x.value >= 1e5);
  const xrp = k.filter((x) => x.pair === 'cbXRP/USDC');
  const miss = s.filter((x) => x.swaps[1] > 0);
  const over = total(s, 'quoted') - total(s, 'paid');
  const overMiss = total(miss, 'quoted') - total(miss, 'paid');
  p([
    `1. **Collateral kept instead of sold.** This is the main cause. Sales where the winner held on to the collateral account for ${m(total(k, 'net'))}. Everything else adds up to ${m(total(all, 'net') - total(k, 'net'))}. The quotes charge those sales ${m(total(k, 'quoted'))} of selling cost, the winners paid ${m(total(k, 'paid'))} in the same transaction. Their profit there is a valuation. What they lost later, when they sold, is not in the logs of the liquidation.`,
    `2. **Large sales.** Size turns that into a loss. ${big.length} kept sales of $100,000 or more make up ${m(total(big, 'net'))}. By our quotes the known pools cannot take millions of dollars of cbBTC in one block. cbXRP is worse, because the few pools we know for it are thin: ${m(total(xrp, 'net'))} on ${m(total(xrp, 'value'))} of kept cbXRP.`,
    `3. **Pools we do not cover.** This is real but small. Where the winners did sell, our quotes put the cost at ${m(total(s, 'quoted'))} and they paid ${m(total(s, 'paid'))}, so the quotes are ${m(over)} too pessimistic. ${m(overMiss)} of that comes from the ${miss.length.toLocaleString('en-US')} sales that used at least one pool outside our list. We take the best six pools per pair, routes of at most three hops, no V4 pools with hooks, and not every fee tier. The rest is probably routing and prices that moved within the block, which we did not separate.`,
  ].join('\n'));
  p('**What rests on what**');
  p(table(['Result', 'Our quotes', 'On-chain profit'], [
    ['Winnable profit, original and revised rule', 'yes', 'no'], ['`profitableDelay`', 'yes', 'no'], ['Top 3 share', 'one of three measures', 'one of three measures, the third is the gross bonus'],
    ['Profitable newcomers, original rule', 'yes', 'no'], ['What newcomers kept, the second condition of the revised verdict', 'only the price of kept collateral, from a $1,000 sale', 'yes'], ['Where the bonus went, `0x9cBb`', 'only the price of kept collateral', 'yes'],
  ]));
  const p75 = (f, c) => newcomerStats(newcomerRows(base, grouping.groups, c, f), (x) => x.monthCalm).p75;
  const oracle = p75((x) => (keptUsd(x) === null ? null : keptUsd(x) + (x.gap ?? 0)), calls);
  const free = p75((x) => (x.bonusUsd ?? 0) - (x.bidUsd ?? 0) - (x.paysGas ? x.gasUsd : 0), calls);
  const late = robin.events.filter((x) => !x.self && x.delay >= MIN_DELAY.robinhood).map((x) => x.bonusUsd ?? 0).sort((x, y) => y - x);
  const bound = sum(late, (x) => x) / 2;
  const ra = analyse(robin);
  p('**Could better quotes change a verdict?**');
  p([
    `- **Base, revised: no.** More pools and routes can only raise winnable profit, and that condition already holds. The condition that fails uses on-chain profit. With unsold collateral at the full oracle price the top 25% of newcomers would start at ${usd(oracle)} a month, and if every newcomer had sold everything at the oracle price for free, at ${usd(free)}. Both are far below $300.`,
    `- **Base, original (superseded): no.** It is a GO already, and the share of the top 3 operators is ${pctRange(base.ranges?.all.top3) ?? pct(analyse(base).worst)} by its highest measure, which does not come from the quotes.`,
    `- **Robinhood Chain: no.** The top 3 operators kept ${pctRange(robin.ranges?.all.top3) ?? pct(ra.shares.seen)} of the on-chain profit (${usd(unsold(robin.events.filter((x) => !x.self)))} of all of it was unsold collateral), over the 90% limit, and more pools would not change that. The winnable amount could look better: the gross bonus of all ${late.length} liquidations that stood open for ${MIN_DELAY.robinhood} blocks or more is ${usd(bound)} a month, or ${usd(bound - (late[0] ?? 0) / 2)} without the largest. That is a ceiling before any selling cost, and the second figure is the one the rule tests against $300.`,
  ].join('\n'));
  return out.join('\n');
}

export function baseExtra(res, rows, grouping, calls) {
  const out = [];
  const p = (...x) => out.push(...x, '');
  const r = revised(res, rows);
  const calmDays = daysBetween(res.start, res.end, true);
  const calm = res.events.filter((x) => !inCrash(x.ts));
  p(`## Base, revised verdict: ${r.go ? 'GO' : 'NO-GO'}`);
  p('Calm period only: the 60 days without December 3 to 5 (UTC). This is the verdict that counts.');
  p(r.checks.map((c) => `- ${c.ok ? 'Holds' : '**Fails**'}: ${c.text}.`).join('\n'));
  p('### Winnable from the first profitable block');
  p('`profitableDelay` is the liquidation block minus the first block at whose end the liquidation would have paid after swap fees, slippage, the gas and L1 fee of the real winner, and its priority fee. Everything seized in one block with the same collateral and loan token is one sale.');
  const line = (t, l, d, a, b) => { const w = repriced(l, d, 3, a, b); return [t, w.n.toLocaleString('en-US'), usd(w.total), usd(w.month), usd(w.largest), usd(w.without), usd(w.median)]; };
  const old = (t, l, d) => { const w = repriced(l, d, 3, 'delay', 'netUsd'); return [t, w.n.toLocaleString('en-US'), usd(w.total), usd(w.month), usd(w.largest), usd(w.without), usd(w.median)]; };
  p(table(['', 'Events', 'Total', 'A month', 'Largest', 'A month without it', 'Median'], [
    old('All 60 days, original rule', res.events, 60), line('All 60 days, revised rule', res.events, 60), line('All 60 days, only positions already open share the sale', res.events, 60, 'openDelay', 'openNet'),
    old('Calm, original rule', calm, calmDays), line('**Calm, revised rule**', calm, calmDays), line('Calm, only positions already open share the sale', calm, calmDays, 'openDelay', 'openNet'),
  ]));
  const was = (l) => l.filter((x) => !x.self && x.win);
  p(table(['Originally winnable events by `profitableDelay`', 'All 60 days', 'Calm'], [['never profitable before the block it was taken', (x) => !(x.paidDelay > 0)], ['1 or 2 blocks', (x) => x.paidDelay === 1 || x.paidDelay === 2], ['3 to 9', (x) => x.paidDelay > 2 && x.paidDelay < 10], ['10 to 99', (x) => x.paidDelay > 9 && x.paidDelay < 100], ['100 and more', (x) => x.paidDelay > 99]].map(([t, f]) => [t, was(res.events).filter(f).length, was(calm).filter(f).length])));
  if (r.w.n) p(table(['Largest calm events, revised rule', 'Market', 'Repaid', 'Net', 'delayBlocks', 'profitableDelay', 'Trigger', 'Operator'], r.w.list.slice(0, 10).map((x) => [`${day(x.ts)} \`${x.tx.slice(0, 12)}\``, x.pair, usd(x.repaidUsd), usd(x.paidNet), x.delay, x.paidDelay, x.trigger, `\`${nameOf(res, x.liquidator).slice(0, 10)}\``])));

  if (r.w.n) {
    const minutes = [...groups(r.w.list, (x) => day(x.ts))].map(([t, l]) => [t, l.length, sum(l, (x) => x.paidNet)]).sort((x, y) => y[2] - x[2]);
    const [t, n, v] = minutes[0];
    const rest = repriced(calm.filter((x) => day(x.ts) !== t), calmDays);
    p(`The first condition leans on one moment. ${pct(v / r.w.total)} of the calm profit (${usd(v)}, ${n} events) fell in the minute ${t} UTC. Without that minute it is ${usd(rest.month)} a month, or ${usd(rest.without)} without the largest event that is left.`);
  }
  p('### Where the bonus went');
  const [w60, wc] = [whereItWent(res.events), whereItWent(calm)];
  const part = (t, k) => [t, usd(w60[k]), pct(w60[k] / w60.bonus), usd(wc[k]), pct(wc[k] / wc.bonus)];
  p(table(['', 'All 60 days', 'Share', 'Calm', 'Share'], [part('Gross bonus at the oracle price', 'bonus'), part('Auction bids', 'bids'), part('Swap fees, slippage and pools paying less than the oracle price', 'pools'), part('Stock kept, worth less in the pools than at the oracle price', 'gap'), part('Gas', 'gas'), part('Went to another address that is not clearly the winner\'s', 'others'), [...['**Kept by the winners, unsold collateral included**', usdRange(res.ranges?.all.kept) ?? usd(w60.kept), pctRange(res.ranges?.all.kept?.map((v) => v / w60.bonus)) ?? pct(w60.kept / w60.bonus), usdRange(res.ranges?.calm.kept) ?? usd(wc.kept), pctRange(res.ranges?.calm.kept?.map((v) => v / wc.bonus)) ?? pct(wc.kept / wc.bonus)]], part('of which unsold collateral at pool prices, not realized in the transaction', 'unsold'), part('Events whose logs do not show the profit', 'unread'), part('Does not add up', 'rest')]));
  const op = [...groups(res.events.filter((x) => !x.self), (x) => x.liquidator.toLowerCase())].map(([k, l]) => ({ k, bonus: sum(l, (x) => x.bonusUsd), bid: sum(l, (x) => x.bidUsd), kept: sum(l, keptUsd), unsold: unsold(l), calm: sum(l.filter((x) => !inCrash(x.ts)), keptUsd), events: l.length })).sort((x, y) => y.kept - x.kept);
  const all = sum(op.filter((x) => x.kept > 0), (x) => x.kept);
  p(table(['Kept the most, by address', 'Operator', 'Events', 'Gross bonus', 'Bids', 'Kept', 'of which unsold', 'Share of all kept', 'Kept, calm'], op.slice(0, 8).map((x) => [`\`${x.k}\``, `\`${nameOf(res, x.k).slice(0, 10)}\``, x.events.toLocaleString('en-US'), usd(x.bonus), usd(x.bid), (x.k === BIGGEST && usdRange(res.ranges?.all.biggest)) || usd(x.kept), usd(x.unsold), pct(x.kept / all), (x.k === BIGGEST && usdRange(res.ranges?.calm.biggest)) || usd(x.calm)])));
  p('The first line is a shell. `0x51c72848c68a965f66fa7a88855f9f7784502a7f` pays its debt and its bids and takes the collateral, so the shell itself ends with about a dollar. An early draft counted the bids as its profit, a second one missed the other address. Its profit is stock, not cash: collateral valued at what the pools paid for $1,000 of it at the end of the block. Selling all of it would have brought less.');

  p('### What newcomers really kept');
  const g = grouping;
  p(`${rows.length} independent operators have no address older than the window. ${[...groups(res.events.filter((x) => !x.self), (x) => x.liquidator)].length} liquidator addresses form ${g.groups.length} operators, joined by the same bytecode (${g.links.bytecode} joins), the same sender (${g.links.sender}), the same receive-only wallet (${g.links.wallet}) or the same first funder (${g.links.funder}). A first funder that is a contract or sent more than 2,000 transactions is taken for an exchange or a bridge and joins nobody (${g.funders.service} of ${g.funders.found}).`);
  p(JOINS);
  p('The ten operators that kept the most in the calm period:');
  p(joins(calm, g, keptUsd, 'Kept, calm', res.labels));
  p('Profit is what stayed with the operator after auction bids, gas and failed transactions, per month since its first liquidation. Nobody with less than 30 days is projected upwards.');
  const mine = rows.flatMap((x) => x.events);
  const mineCalm = rows.flatMap((x) => x.calm);
  p(`Not all of it was realized in the liquidation transaction. Before failed transactions, ${usd(unsold(mine))} of the ${usd(sum(mine, keptUsd))} newcomers kept in 60 days was unsold collateral valued at pool prices, and ${usd(unsold(mineCalm))} of ${usd(sum(mineCalm, keptUsd))} in the calm period.`);
  const realized = newcomerRows(res, grouping.groups, calls, (x) => (keptUsd(x) === null ? null : keptUsd(x) * (1 - (x.held ?? 0))));
  const col = (rows2, f) => { const s = newcomerStats(rows2, f); return [s.n, usd(s.median), usd(s.p75), usd(s.best), s.lost, s.won]; };
  const active = rows.filter((x) => x.calm.length);
  const alone = newcomerRows(res, [...new Set(res.events.filter((x) => !x.self).map((x) => x.liquidator.toLowerCase()))].map((a) => [a]), calls, keptUsd);
  // Transactions that are not a known liquidation, at the average fee of the calls in the sample.
  const fee = sum(rows, (x) => x.calls) / (sum(rows, (x) => x.nCalls) || 1);
  const spent = (x) => Math.max(0, (x.sent?.calm ?? 0) - new Set(x.calm.filter((y) => !(y.bidUsd > 0)).map((y) => y.tx)).size) * (x.nCalls ? x.calls / x.nCalls : fee);
  p(table(['Kept a month, unsold collateral included', 'Operators', 'Median', 'Top 25% starts at', 'Best', 'Lost money', 'At least $300'], [
    ['All 60 days', ...col(rows, (x) => x.month)], ['**Calm**', ...col(rows, (x) => x.monthCalm)],
    ['Calm, only those with a calm liquidation', ...col(active, (x) => x.monthCalm)],
    ['Calm, only those with 5 or more calm liquidations', ...col(active.filter((x) => x.calm.length > 4), (x) => x.monthCalm)],
    ['Calm, unsold collateral not counted', ...col(realized, (x) => x.monthCalm)],
    ['Calm, every address on its own instead of grouped', ...col(alone, (x) => x.monthCalm)],
    ['Calm, failed transactions not charged', ...col(rows, (x) => x.monthCalm + (x.failedCalm * 30) / Math.max(30, daysBetween(x.start, res.end, true)))],
    ['Calm, every transaction their senders sent is charged', ...col(rows, (x) => x.monthCalm + ((x.failedCalm - spent(x)) * 30) / Math.max(30, daysBetween(x.start, res.end, true)))],
    ['Calm, gas of their other calls charged too', ...col(rows, (x) => x.monthCalm - (x.otherCalm * 30) / Math.max(30, daysBetween(x.start, res.end, true)))],
  ]));
  p('Only the bold row decides. The row with 5 or more liquidations picks operators by how well they did, so it describes those who got in, not the chance of getting in.');
  p(`Failed transactions: about ${Math.round(sum(rows, (x) => x.nFailed)).toLocaleString('en-US')}, ${usd(sum(rows, (x) => x.failed))} of gas (${usd(sum(rows, (x) => x.failedCalm))} in the calm period). This is scaled up from a sample of 94 slices of 15 minutes (longer in the first 5 days), because no free source lists them all. Failures come in bursts, so the sample says little about any single operator. The row that charges every transaction uses exact counts from the nonces and the average fee in the sample. ${ownOnce(res.events, grouping.groups)} The logs do not show the profit of ${sum(rows, (x) => x.unknown).toLocaleString('en-US')} of ${sum(rows, (x) => x.events.length).toLocaleString('en-US')} newcomer events (${sum(rows, (x) => x.unknownCalm).toLocaleString('en-US')} calm). Those count as zero.`);
  const good = rows.filter((x) => x.monthCalm >= 300);
  p(`### The ${good.length} independent newcomers that kept $300 a month or more in the calm period`);
  p(`Unsold collateral counts here. It is ${usd(unsold(good.flatMap((x) => x.calm)))} of the ${usd(sum(good.flatMap((x) => x.calm), keptUsd))} they kept.`);
  if (good.length) {
    const age = (x) => (res.end - x.start) / 86_400;
    const auc = (x) => x.calm.filter((y) => y.bidUsd > 0).length / (x.calm.length || 1);
    p(`Median age at the end of the window ${Math.round(median(good.map(age)))} days (${Math.round(Math.min(...good.map(age)))} to ${Math.round(Math.max(...good.map(age)))}). ${good.filter((x) => auc(x) > 0.5).length} won mostly in auctions, ${good.filter((x) => auc(x) > 0 && auc(x) <= 0.5).length} sometimes, ${good.filter((x) => auc(x) === 0).length} never. ${good.filter((x) => x.calm.length < 5).length} of them had fewer than 5 calm liquidations. In ${good.filter((x) => Math.max(...x.calm.map((y) => keptUsd(y) ?? 0)) > x.quiet / 2).length} a single liquidation made more than half of the profit. With a liquidation in the last 14 days: ${good.filter((x) => x.calm.some((y) => y.ts > res.end - 14 * 86_400)).length}.`);
    p(table(['Operator', 'Addresses', 'Age in days', 'Calm events', 'Kept a month', 'Unsold share', 'Median repaid', 'Largest event', 'Auctions', 'Markets', 'Last calm event'], good.map((x) => [`\`${nameOf(res, x.addresses[0])}\``, x.addresses.length, Math.round(age(x)), x.calm.length, usd(x.monthCalm), pct(unsold(x.calm) / sum(x.calm, keptUsd)), usd(median(x.calm.map((y) => y.repaidUsd))), usd(Math.max(...x.calm.map((y) => keptUsd(y) ?? 0))), pct(auc(x)), [...groups(x.calm, (y) => y.pair)].sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([k]) => k).join(', '), day(Math.max(...x.calm.map((y) => y.ts))).slice(0, 10)])));
  }
  p('### What the best calm-period newcomers do');
  const cut = Math.max(1, Math.round(active.length / 4));
  const cols = [habits(rows.slice(0, 10)), habits(active.slice(0, cut)), habits(active.slice(cut))];
  p(table(['Calm period', 'Best 10', 'Top quarter', 'The rest'], ['Operators', 'Liquidations', 'Median repaid', 'Won in an auction', 'Oracle trigger', 'Interest trigger', 'User trigger', 'Same block as it became possible', 'Median gas', 'Markets by profit kept, unsold included (events)'].map((t, i) => [t, ...cols.map((c) => c[i])])));
  p(table(['Best newcomers, calm', 'Addresses', 'Since', 'Events', 'Kept', 'of which unsold', 'A month', 'Failed', 'Median repaid', 'Auctions', 'Unknown'], rows.slice(0, 12).map((x) => [`\`${nameOf(res, x.addresses[0])}\``, x.addresses.length, day(x.start).slice(0, 10), x.calm.length, usd(x.quiet), usd(unsold(x.calm)), usd(x.monthCalm), usd(x.failedCalm), usd(median(x.calm.map((y) => y.repaidUsd))), share(x.calm, (y) => y.bidUsd > 0), x.unknownCalm])));
  return { text: out.join('\n'), r };
}

const robinWorst = (res, g) => {
  const l = res.events.filter((x) => !x.self);
  const of = new Map(g.groups.flatMap((list, i) => list.map((a) => [a, i])));
  return Math.max(...[(x) => x.netUsd, keptUsd, (x) => x.bonusUsd].map((f) => topShare([...groups(l, (x) => of.get(x.liquidator.toLowerCase())).values()].map((v) => sum(v, f)), 3)));
};

/// Robinhood Chain by operator. The verdict there counts addresses, as its rule was written.
function robinhoodJoins(res, g) {
  const l = res.events.filter((x) => !x.self);
  const of = new Map(g.groups.flatMap((list, i) => list.map((a) => [a, i])));
  const top = (f) => pct(topShare([...groups(l, (x) => of.get(x.liquidator.toLowerCase())).values()].map((v) => sum(v, f)), 3));
  const alone = (f) => pct(topShare([...groups(l, (x) => x.liquidator.toLowerCase()).values()].map((v) => sum(v, f)), 3));
  const row = (t, f) => [t, alone(f), top(f)];
  return ['', '### Who belongs together', '', `${g.groups.flat().length} addresses form ${g.groups.length} operators (${g.links.bytecode} joins by bytecode, ${g.links.sender} by sender, ${g.links.wallet} by wallet, ${g.links.funder} by first funder). ${JOINS} The verdict counts addresses. The table shows both ways, and ${pct(robinWorst(res, g))} is the highest top 3 share by operator, against a limit of 90%.`, '',
    table(['Top 3 share', 'By address', 'By operator'], [row('of the profit by our quotes', (x) => x.netUsd), row('of the profit kept on chain', keptUsd), row('of the gross bonus', (x) => x.bonusUsd)]), '',
    'The ten operators that kept the most:', '', joins(l, g, keptUsd, 'Kept, 60 days', res.labels), ''].join('\n');
}

const reasons = (checks) => checks.map((c) => `${c.ok ? 'Holds' : '**Fails**'}: ${c.text}`).join('. ');
/// The first verdict for Base, which was replaced.
const history = (a) => [`## History: the first verdict for Base was ${a.go ? 'GO' : 'NO-GO'} and is superseded`, '', SUPERSEDED, '', 'What the original rule said, over all 60 days:', '', a.checks.map((c) => `- ${c.ok ? 'Holds' : '**Fails**'}: ${c.text}.`).join('\n'), ''];

export function writeReport(results, file, extra, fixes) {
  const res = results[0];
  const base = results.find((r) => r.chain === 'base');
  base.ranges = rangesOf(fixes, 'base');
  if (extra) for (const [r, g] of [[base, extra.grouping], [results.find((x) => x.chain === 'robinhood'), extra.robin]]) if (r && g) r.labels = labelsOf(r.events, g.groups);
  const more = extra && baseExtra(base, extra.rows, extra.grouping, extra.calls);
  const calm = { ...base, events: base.events.filter((x) => !inCrash(x.ts)), days: daysBetween(base.start, base.end, true) };
  for (const r of [...results, calm]) r.ranges = rangesOf(fixes, r.chain);
  const parts = results.map((r) => ({ r, ...chainReport(r) }));
  for (const x of parts) if (x.r.chain === 'base' && more) x.text = [more.text, 'The tables below follow the original rule, in which a liquidation counts from the block the position became unhealthy. They describe the market and do not decide.', '', chainReport(base, '## Base, all 60 days').text, chainReport(calm, '## Base, calm period (without December 3 to 5)').text].join('\n');
  for (const x of parts) if (x.r.chain === 'robinhood' && extra?.robin) x.text += robinhoodJoins(x.r, extra.robin);
  const partial = results.filter((r) => r.stopped).map((r) => `**${NAMES[r.chain]} is incomplete** (${r.stopped}): ${pct(r.doneRepaidUsd / r.keptRepaidUsd)} of the repaid value measured, largest blocks first.`);
  const text = [
    '# Could a new Morpho Blue liquidator win anything?', '',
    `Read-only study of the liquidations between ${day(res.start)} and ${day(res.end)} UTC (${DAYS} days). Written by \`npm run liq-study\`.`, '',
    table(['Chain', 'Final verdict', 'Period that decides', 'Why'], parts.map(({ r, a }) => (r.chain !== 'base' ? [NAMES[r.chain], `**${a.go ? 'GO' : 'NO-GO'}**`, `all ${DAYS} days`, reasons(a.checks)] : more ? ['Base', `**${more.r.go ? 'GO' : 'NO-GO'}**`, 'calm period, without December 3 to 5', reasons(more.r.checks)] : ['Base', '**not decided**', '', 'the newcomers were not measured']))), '',
    'Robinhood Chain needs all three: more than $300 a month without the largest event, a top 3 share under 90% by every measure we have, and at least one profitable address that started inside the window. Base follows a revised rule with two conditions. An earlier GO for Base is in the section "History".', '',
    ...(more ? crashText(base, results.find((r) => r.chain === 'robinhood'), extra.rows, fixes) : []),
    `**Kept is not the same as realized.** Where this document says winners or newcomers kept a profit, collateral they did not sell in the liquidation transaction counts at pool prices. That is what "unsold" means here. What happened to it later is not known. On Base the unsold part is ${usd(unsold(base.events.filter((x) => !x.self)))} of ${usdRange(base.ranges?.all.kept) ?? usd(sum(base.events.filter((x) => !x.self), keptUsd))} in 60 days and ${usd(unsold(calm.events.filter((x) => !x.self)))} of ${usdRange(base.ranges?.calm.kept) ?? usd(sum(calm.events.filter((x) => !x.self), keptUsd))} in the calm period.`, '',
    ...rangeSection(fixes, extra && { base: walletOnly(extra.grouping), robinhood: walletOnly(extra.robin) }),
    ...partial.flatMap((x) => [x, '']),
    ...parts.map((x) => x.text),
    ...(more ? [whyNegative(base, results.find((r) => r.chain === 'robinhood'), extra.grouping, extra.calls)] : []),
    ...(more ? history(parts.find((x) => x.r.chain === 'base').a) : []),
    '## Excluded markets', '',
    ...parts.flatMap(({ r }) => [`### ${NAMES[r.chain]}`, '', exclusions(r), '']),
    METHOD, '', LIMITS, '',
  ].join('\n');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  const out = parts.map(({ r, a }) => ({ chain: more && r.chain === 'base' ? 'base, original rule (superseded)' : r.chain, go: a.go, checks: a.checks }));
  if (more) out.push({ chain: 'base, revised, calm period', go: more.r.go, checks: more.r.checks });
  return out;
}
