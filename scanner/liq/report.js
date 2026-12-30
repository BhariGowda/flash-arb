// Steps 4 to 6: competition, winnable profit, the verdict, and docs/liquidation-study.md.
import { DAYS } from './study.js';
import { median, MIN_DELAY, topShare } from './math.js';

export const FAST_BASE = 53_556_127; // 2026-11-05 18:00 UTC
const sum = (list, f) => list.reduce((s, x) => s + (f(x) ?? 0), 0);
const groups = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
const usd = (x) => (x === null || x === undefined ? 'unknown' : Math.abs(x) >= 1000 ? `${x < 0 ? '-' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}` : `${x < 0 ? '-' : ''}$${Math.abs(x).toFixed(2)}`);
const pct = (x) => (x === null ? 'n/a' : `${(100 * x).toFixed(1)}%`);
export const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? ' ---: |' : ' --- |')).join('')}`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ');
const NAMES = { base: 'Base', robinhood: 'Robinhood Chain' };

export const BANDS = [['same block (0)', (d) => d === 0], ['1', (d) => d === 1], ['2', (d) => d === 2], ['3 to 4', (d) => d > 2 && d < 5], ['5 to 49', (d) => d > 4 && d < 50], ['50 to 4,999', (d) => d > 49 && d < 5000], ['5,000 and more', (d) => d >= 5000]];

/// Everything the verdict and the tables need, from one chain's results.
export function analyse(res) {
  const all = res.events.filter((x) => !x.self);
  const known = all.filter((x) => x.netUsd !== null);
  const win = known.filter((x) => x.win).sort((a, b) => b.netUsd - a.netUsd);
  const perMonth = 30 / DAYS;
  const byLiquidator = [...groups(all, (x) => x.liquidator.toLowerCase())].map(([address, l]) => ({
    address, events: l.length, net: sum(l, (x) => x.netUsd), seen: sum(l, (x) => x.seenUsd), repaid: sum(l, (x) => x.repaidUsd), winNet: sum(l.filter((x) => x.win), (x) => x.netUsd), last: Math.max(...l.map((x) => x.ts)), first: res.firstSeen[address] ?? Math.min(...l.map((x) => x.ts)),
  })).sort((a, b) => b.net - a.net);
  const active = byLiquidator.filter((x) => x.last >= res.end - 30 * 86_400);
  const fresh = byLiquidator.filter((x) => x.first >= res.start);
  const total = sum(win, (x) => x.netUsd);
  const largest = win[0]?.netUsd ?? 0;
  const top = [1, 3, 10].map((n) => topShare(byLiquidator.map((x) => x.net), n));
  const freshProfit = fresh.filter((x) => x.net > 0);
  const checks = [
    { ok: (total - largest) * perMonth > 300, text: `winnable profit without the largest event is ${usd((total - largest) * perMonth)} a month (needs more than $300)` },
    { ok: top[1] !== null && top[1] < 0.9, text: `the top 3 liquidators take ${pct(top[1])} of profit (needs under 90%)` },
    { ok: freshProfit.length > 0, text: `${freshProfit.length} addresses that started in the last ${DAYS} days are profitable (needs at least one)` },
  ];
  return { all, known, win, perMonth, byLiquidator, active, fresh, freshActive: active.filter((x) => x.first >= res.start), freshProfit, total, largest, top, checks, go: checks.every((c) => c.ok) };
}

/// The same three questions with other assumptions, to see whether the answer hangs on one of them.
export function variants(res, a) {
  const month = (list, f = (x) => x.netUsd) => { const v = list.map(f).sort((x, y) => y - x); return [v.reduce((s, x) => s + x, 0) * a.perMonth, (v.reduce((s, x) => s + x, 0) - (v[0] ?? 0)) * a.perMonth, v.length]; };
  const d = MIN_DELAY[res.chain];
  const rows = [
    ['as defined', ...month(a.win)],
    ['profit really kept on chain instead of our quote', ...month(a.all.filter((x) => x.delay >= d && x.seenUsd > 0), (x) => x.seenUsd)],
    ['unknown quotes replaced by the profit kept on chain', ...month(a.all.filter((x) => x.delay >= d && (x.netUsd ?? x.seenUsd) > 0), (x) => x.netUsd ?? x.seenUsd)],
    ['delay of at least 1 block', ...month(a.known.filter((x) => x.delay >= 1 && x.netUsd > 0))],
    ['delay of at least 2 blocks', ...month(a.known.filter((x) => x.delay >= 2 && x.netUsd > 0))],
    ['delay of at least 25 blocks', ...month(a.known.filter((x) => x.delay >= 25 && x.netUsd > 0))],
  ];
  // Base made a block every 2 seconds until this one, and every 200 ms since. One slow block is longer than three fast ones.
  if (res.chain === 'base') rows.push(['one block is enough while blocks took 2 seconds', ...month(a.known.filter((x) => x.netUsd > 0 && x.delay >= (x.block < FAST_BASE ? 1 : d)))]);
  if (a.win.some((x) => x.early !== undefined)) rows.push([`already profitable ${d} blocks before it was taken`, ...month(a.win.filter((x) => x.early > 0))]);
  return rows;
}

export function chainReport(res) {
  const a = analyse(res);
  const name = NAMES[res.chain];
  const { all, known, win } = a;
  const out = [];
  const p = (...x) => out.push(...x, '');
  const repaid = sum(all, (x) => x.repaidUsd);

  p(`## ${name}: ${a.go ? 'GO' : 'NO-GO'}`);
  p(a.checks.map((c) => `- ${c.ok ? 'Holds' : '**Fails**'}: ${c.text}.`).join('\n'));

  p('### Coverage');
  p(table(['', 'Events'], [
    ['`Liquidate` logs on chain', res.check.chain.toLocaleString('en-US')],
    ['same events returned by the Morpho API', `${res.check.api.toLocaleString('en-US')} (${res.check.onlyChain} missing, ${res.check.onlyApi} extra)`],
    ['random events confirmed field by field on a second RPC', `${res.spot.ok} of ${res.spot.asked}`],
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
    ['Net profit by our quotes', usd(sum(known, (x) => x.netUsd)), usd(median(known.map((x) => x.netUsd)))],
    ['Net profit kept on chain', usd(sum(all, (x) => x.seenUsd)), usd(median(all.map((x) => x.seenUsd)))],
  ]));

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
  ]));
  const line = (x) => [`\`${x.address}\``, x.events.toLocaleString('en-US'), usd(x.repaid), usd(x.net), usd(x.seen), usd(x.winNet), day(x.first).slice(0, 10)];
  const head = ['Liquidator', 'Events', 'Repaid', 'Net by our quotes', 'Kept on chain', 'Winnable part', 'First ever'];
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
  if (win.length) p(table(['Largest winnable events', 'Market', 'Repaid', 'Net by our quotes', 'Kept on chain', 'Delay', 'Trigger', 'Liquidator'], win.slice(0, 12).map((x) => [`${day(x.ts)} \`${x.tx.slice(0, 12)}\``, x.pair, usd(x.repaidUsd), usd(x.netUsd), usd(x.seenUsd), x.delay.toLocaleString('en-US'), x.trigger, `\`${x.liquidator.slice(0, 10)}\``])));
  p('The same question with other assumptions:');
  p(table(['Assumption', 'A month', 'Without the largest', 'Events'], variants(res, a).map(([t, x, y, n]) => [t, usd(x), usd(y), n.toLocaleString('en-US')])));
  return { text: out.join('\n'), a };
}

export function exclusions(res) {
  const ex = res.markets.filter((m) => m.excluded);
  const rows = [...groups(ex, (m) => m.excluded.why)].map(([why, l]) => [why, l.length, sum(l, (m) => m.events)]);
  const list = ex.sort((x, y) => (x.excluded.why < y.excluded.why ? -1 : x.excluded.why > y.excluded.why ? 1 : y.events - x.events));
  return `${table(['Reason', 'Markets', 'Events'], rows)}\n\n<details><summary>All ${ex.length} excluded markets</summary>\n\n${table(['Market', 'Id', 'Events', 'Reason', 'Detail'], list.map((m) => [m.pair, `\`${m.id.slice(0, 10)}\``, m.events, m.excluded.why, m.excluded.detail]))}\n\n</details>`;
}
