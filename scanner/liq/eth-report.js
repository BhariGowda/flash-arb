// docs/eth-liquidation-study.md. Every number comes from the saved results.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { calmFigures, operatorShare } from './compare.js';
import { CALM_DAYS, monthly } from './eth.js';
import { agreed, FAILS, finalGate, HOLDS, LIMIT, strip, UNPROVEN } from './eth-gate.js';
import { byShare, nonceCheck, stats } from './eth-newcomers.js';
import { median } from './math.js';
import { daysBetween, inCrash, newcomerRows } from './newcomers.js';
import { atMost, bothEnds, of, pctRange, range, standing, usdRange, WHY } from './ranges.js';
import { chainReport, crashTable, day, exclusions, groups, joins, JOINS, keptShare, keptUsd, keptText, labelsOf, nameOf, ownOnce, pct, repriced, sum, table, unsold, usd, whereItWent } from './report.js';

const NAMES = { ethereum: 'Ethereum', base: 'Base', robinhood: 'Robinhood Chain' };
const n = (x) => x.toLocaleString('en-US');
const share = (v) => (v === null || v === undefined || Number.isNaN(v) ? 'unknown' : pct(v));
const list = (l) => l.map((x) => ({ ts: x.ts, usd: x.paidNet }));

/// The payment at a delay of at least d blocks, stripped of the largest event and the best minute, per month.
export function winnableRow(events, d) {
  const w = repriced(events, CALM_DAYS, d);
  const s = strip(list(w.list));
  return { ...s, events: w.list, month: monthly(s.total), withoutMonth: monthly(s.without), leftMonth: monthly(s.left) };
}

/// Kept more than the whole bonus plus $50, or lost more than $50: the transaction did other business as well, or a wallet is missing.
export const strange = (x) => Number.isFinite(x.seenUsd) && (x.seenUsd > x.bonusUsd + 50 || x.seenUsd < -50);

/// Winnable profit if everything that stood open had been sold at the oracle price for free. Not a result, only a test of how much
/// hangs on the sales we cannot quote.
export function upperBound(events) {
  const l = events.filter((x) => !x.self && x.delay >= 1).map((x) => ({ ts: x.ts, usd: x.bonusUsd - x.gasUsd - (x.payUsd ?? NaN) })).filter((x) => x.usd > 0);
  return monthly(strip(l).left);
}

/// The three conditions over other events: all 60 days, to show what leaving the crash out does.
export function withCrash(res, more) {
  const groups = more.grouping.groups;
  const events = res.events.filter((x) => !x.self);
  const days = daysBetween(res.start, res.end, false);
  const month = (v) => (v * 30) / days;
  const bonus = sum(events, (x) => x.bonusUsd);
  const s = stats(more.rows, (r) => r.month);
  const w = repriced(events, days, 1);
  const shares = { quotes: operatorShare(events, groups, (x) => x.netUsd), kept: operatorShare(events, groups, keptUsd), bonus: operatorShare(events, groups, (x) => x.bonusUsd) };
  const left = month(strip(list(w.list)).left);
  // upperBound() counts a calm month, so it is turned into a month of the whole window.
  const upper = (upperBound(events) * CALM_DAYS) / days;
  const coverage = sum(events.filter((x) => x.usable), (x) => x.bonusUsd) / bonus;
  return { left, coverage, p75: s.p75, ...finalGate({ left, upper, coverage, shares, newcomers: s.n, p75: s.p75 }) };
}

function crashSection(p, d) {
  const all = d.crash;
  const word = (c) => (c.status === HOLDS ? true : c.status === UNPROVEN ? '**not proven**' : false);
  const both = (i, f) => [[f(d.plain.checks[i].value), word(d.checks[i])], [f(all.checks[i].value), word(all.checks[i])]];
  const top3 = d.high ? [['top 3 operators, highest measure, low end, decides', 'under 90%', ...both(1, share)], ['the same at the high end, not deciding', '', ...[d.high, d.highCrash].map((g) => [share(g.checks[1].value), word(g.checks[1])])]] : [['top 3 operators, highest measure', 'under 90%', ...both(1, share)]];
  p('### With and without the crash');
  p(crashTable([{ name: 'Ethereum', decides: 'the first column decides', go: [d.go, all.go], conditions: [
    ['winnable a month, without the largest event and the best minute', 'more than $300', ...both(0, usd)], ...top3, ['top 25% of newcomers starts at, realized a month', 'at least $300', ...both(2, usd)]] }]));
  const c = all.checks[2];
  if (all.coverage < LIMIT.coverage) p(`With the crash only ${pct(all.coverage)} of the bonus has a usable quote, and ${pct(LIMIT.coverage)} is needed. That is why the first two conditions are not proven there.`);
  p(`Leaving the crash out ${d.go === all.go ? 'does not change this verdict' : '**changes this verdict**'}. ${c.status === HOLDS ? 'With it included the newcomer condition holds.' : `Even with it included the top 25% of newcomers starts at ${usd(c.value)} a month realized, and ${usd(LIMIT.month)} is needed.`}`);
}

/// A quote that exists is not a good quote. Said with the numbers next to it.
export function quotesWeak(d) {
  const quoted = sum(d.calm, (x) => x.netUsd);
  const kept = sum(d.calm, keptUsd);
  return `**${pct(d.coverage)} quote coverage means that a quote exists, not that it is good.** Our quotes for the calm liquidations add up to ${usd(quoted)}, while the winners kept ${usd(kept)}. ${quoted < 0 && kept > 0 ? 'Quotes that show a loss where the winners made a profit are too low for large sales, so the shares and winnable amounts that rest on them are weak evidence.' : 'Shares and winnable amounts that rest on our quotes are only as good as those quotes.'}`;
}

/// Part of the bonus that left through somebody else, next to the part the winners kept.
const elsewhere = (w) => `Another ${usd(w.pools + w.others)}, ${pct((w.pools + w.others) / w.bonus)} of the bonus, went through pools, market makers or addresses nobody can identify. Some of those may belong to the winners, so their true share could be higher.`;

export function decide(res, more) {
  const groups = more.grouping.groups;
  const calm = res.events.filter((x) => !x.self && !inCrash(x.ts));
  const look = (events, kept, rows) => {
    const bonus = sum(events, (x) => x.bonusUsd);
    const coverage = bonus ? sum(events.filter((x) => x.usable), (x) => x.bonusUsd) / bonus : null;
    const w = winnableRow(events, 1);
    const fig = calmFigures({ ...res, events }, groups, 1, kept);
    const s = stats(rows, (r) => r.monthCalm);
    return { bonus, coverage, w, fig, s, ...finalGate({ left: w.leftMonth, upper: upperBound(events), coverage, shares: fig.shares, newcomers: s.n, p75: s.p75 }) };
  };
  const gate = look(calm, keptUsd, more.rows);
  // The strange events counted at exactly what was measured, and not at all. Newcomers stay newcomers without them.
  const raw = (f) => (x) => (strange(x) ? x[f] : keptUsd(x) === null ? null : x[f]);
  const by = (f) => newcomerRows(res, groups, more.calls, f);
  const withThem = look(calm, raw('seenUsd'), by(raw('realUsd')));
  const without = look(calm.filter((x) => !strange(x)), keptUsd, by((x) => (strange(x) || keptUsd(x) === null ? null : x.realUsd)));
  const top = more.high ? decide(more.high.res, more.high) : null; // the other end of the kept profit
  const high = top?.plain ?? null;
  const keptOf = (l) => sum(l, keptUsd);
  const calmHigh = more.high?.res.events.filter((x) => !x.self && !inCrash(x.ts));
  const ends = (f) => (high ? [f(gate), f(high)].sort((a, b) => a - b) : null);
  const ranges = high && { kept: [keptOf(calm), keptOf(calmHigh)].sort((a, b) => a - b), top3: ends((g) => g.fig.shares.kept), worst: ends((g) => g.checks[1].value), p75: ends((g) => g.s.p75), median: ends((g) => g.s.median) };
  return { calm, crash: withCrash(res, more), ...gate, plain: gate, withThem, without, high, highCrash: top?.crash, ranges, keptHigh: calmHigh,
    // The low end decides every condition. A GO still needs the same answer at the high end.
    checks: agreed([gate, withThem, without]).checks, go: agreed([gate, withThem, without, ...(high ? [high] : [])]).go };
}

/// Status of a condition. Where the two ends of the kept profit disagree it names both.
export function endsText(d, i, word = (s) => s) {
  const [a, b] = [d.checks[i].status, d.high?.checks[i].status ?? d.checks[i].status];
  return a === b ? word(a) : `${word(a)} at the low end, ${word(b)} at the high end`;
}

/// What the high end of the kept profit does to the verdict and to each condition.
export function endsSentence(d) {
  const flips = d.checks.flatMap((c, i) => (c.status !== d.high.checks[i].status ? [i] : []));
  const verdict = d.plain.go === d.high.go ? `The verdict is ${d.plain.go ? 'GO' : 'NO-GO'} at both ends` : '**The verdict changes inside the range, so it is not settled**';
  const name = ['winnable profit', 'the top 3 share', 'the top 25% of newcomers'];
  return flips.length ? `${verdict}, but ${flips.length} of 3 conditions ${flips.length > 1 ? 'do' : 'does'} not come out the same: ${flips.map((i) => `${name[i]} ${endsText(d, i, says)}`).join('; ')}. The gate uses the low end.` : `${verdict}, and every condition comes out the same.`;
}
const says = (s) => ({ [HOLDS]: 'holds', [FAILS]: 'fails', [UNPROVEN]: 'is not proven' })[s];

const gateText = (d) => ({
  winnable: `winnable profit without the largest event and the best remaining minute is ${usd(d.w.leftMonth)} a month (needs more than $300)`,
  top3: `the top 3 operators hold ${share(d.fig.shares.quotes)} by our quotes, ${pctRange(d.ranges?.top3) ?? share(d.fig.shares.kept)} of the profit kept on chain and ${share(d.fig.shares.bonus)} of the gross bonus (the highest must be under 90%)`,
  newcomers: `the top 25% of all ${d.s.n} independent newcomers starts at ${usd(d.s.p75)} a month, realized, after failed gas (needs at least $300)`,
});
const NOT = ' (NOT PROVEN)';
const mark = (d) => (d.checks[0].status === UNPROVEN ? NOT : '');
const openQuestion = (d) => {
  const l = d.calm.filter((x) => x.delay >= 1);
  const far = l.filter((x) => !x.usable);
  return `${n(far.length)} of the ${n(l.length)} calm liquidations that stood open for a block or more are in collateral we cannot quote, so we do not know whether anybody could have sold it at a profit`;
};
const whyUnproven = (d, c) => (c.status !== UNPROVEN ? '' : c.flips ? ' It does not come out the same in every way of counting shown below.' : c.id === 'winnable' && d.coverage >= LIMIT.coverage ? ` The number only covers what we can quote. ${openQuestion(d)}.` : c.id === 'newcomers' ? ` Fewer than ${LIMIT.newcomers} independent newcomers.` : d.coverage < LIMIT.coverage ? ` Only ${pct(d.coverage)} of the calm gross bonus has a usable quote, 70% is needed.` : ' A share could not be measured.');

export function stage1Text(s, stage2) {
  const why = [...groups(s.markets.filter((m) => s.excluded[m.marketId]), (m) => s.excluded[m.marketId].why)];
  const self = s.rows.filter((x) => x.self);
  return [
    '## Stage 1: pre-screen', '',
    `${s.gate.go ? 'Passed' : '**Not passed**'}. This is not a verdict on its own, because the gross bonus is counted before payments to builders, gas and slippage.`, '',
    table(['Gate, calm period', 'Result', 'Needed', ''], [
      ['Gross bonus a month', usd(s.gate.checks[0].value), 'more than $1,000', s.gate.checks[0].ok ? 'holds' : '**fails**'],
      ['Top 3 share of the gross bonus, the higher of the next two', pct(s.gate.checks[1].value), 'under 90%', s.gate.checks[1].ok ? 'holds' : '**fails**'],
      ['by address', pct(s.shares.address), '', ''], ['by operator, links that are visible for free', pct(s.shares.operator), '', ''],
    ]), '',
    table(['Coverage', 'Events'], [
      ['`Liquidate` logs on chain, whole window', n(s.check.chain)], ['same events from the Morpho API', `${n(s.check.api)} (${s.check.onlyChain} missing, ${s.check.onlyApi} extra)`],
      ...s.complete.rows.map((r) => [`random range ${n(r.from)} to ${n(r.to)}, read again from another endpoint`, `${r.chain} on chain, ${r.api} from the API (${r.missing} missing, ${r.extra} extra)`]),
      ['random events confirmed field by field', `${s.spot.ok} of ${s.spot.asked}`],
      ['in excluded markets', n(s.all.filter((x) => s.excluded[x.market]).length)], ['self-liquidations left out', self.length], ['left, of which calm', `${n(s.rows.length - self.length)}, ${n(s.calm.length)}`],
    ]), '',
    `Morpho Blue at \`0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb\` has ${n(s.morpho.size)} bytes of code and answers \`owner()\` with \`${s.morpho.owner}\`. Left out: ${why.map(([k, l]) => `${l.length} markets for ${k}`).join(', ')}. The full list is at the end.${self.length ? ` Self-liquidations: ${self.map((x) => `\`${x.tx.slice(0, 12)}\` (${x.m.collateralAsset.symbol}/${x.m.loanAsset.symbol}, ${usd(x.repaidUsd)} repaid)`).join(', ')}.` : ''}`, '',
    ...(stage2 ? [] : ['Stage 2 was not started.', '']),
  ].join('\n');
}

const METHOD = `## Method

The method of the Base and Robinhood Chain study (docs/liquidation-study.md) with these changes:

1. **Payments to the builder.** Every ETH transfer of a liquidation block, internal ones included, was read from Alchemy's transfer index. A payment is ETH, WETH or a priced token that reached the fee recipient of any studied block, inside the liquidation, as a separate transfer, or in another transaction of the same sender in that block. The payment is a cost like gas. It is zero only when all of that was read and nothing was found. If anything is missing, the payment and every profit of that event are unknown.
2. **Kept profit** follows ETH transfer by transfer instead of through balances, so two transactions in one block cannot be mixed up. Collateral that was kept and that no known pool prices makes the kept profit unknown.
3. **Realized** is the cash left right after the liquidation transaction, without collateral still held. "Unsold" means not sold in that transaction. What happened to it later is not known. If the cash is negative but the held collateral covers it, realized is zero. If the total is a loss, it is that loss. The kinder formula of phase 2 (kept profit times the share sold) is shown next to it.
4. **Usable quote.** Our quoter answered for the sale, and a sale of $1,000 at the same moment paid within 10% of the oracle price. Otherwise the pool is dead or the token trades somewhere we do not look.
5. **profitableDelay** is the liquidation block minus the first block at whose end the liquidation paid after swap costs, gas and the payment the real winner made. Everything seized in one block with the same collateral and loan token is one sale. Winnable means a profit and a delay of at least 1.
6. **Loan tokens.** Mainnet has many small markets in real tokens that Morpho does not list. A loan token is genuine when a listed market uses it, or when Morpho does not mark it as unrecognized and DefiLlama prices exactly that address with a confidence of 0.9 or more.
7. **Failed transactions** come from the whole window of SQD's archive, not from a sample. Failed attempts inside a bundle never reach a block and cost nothing.`;

/// fixes: phase 2 measured again in a copy with the two corrections of the kept profit, one list per chain, the first row without them.
function fixesText(p, fixes) {
  if (!fixes) return;
  p('## The two kept-profit fixes and the older study');
  p('Two mistakes were fixed for Ethereum: a token that nobody prices counted as nothing instead of making the profit unknown, and an address that several operators pay into counted as the winner\'s wallet. **Both only run for Ethereum.** That is why the Base and Robinhood Chain study came out identical, it does not show that the fixes have no effect there. So they were switched on in a copy. The numbers of that study were not replaced, it now gives the kept profit as the range below.');
  const name = { none: 'main count of that study', unjoined: 'main count, without joins that rest only on a wallet', tokens: 'unpriced tokens', shared: 'shared addresses', both: 'both', known: 'only known contracts left out', knownTokens: 'the same, and unpriced tokens' };
  p(table(['60 days', 'Fix', 'Events with another kept profit', 'Now unknown', 'Kept, 60 days', 'Kept, calm', 'Top 3 by kept profit, calm', 'Newcomers, median', 'Top 25% from', 'Best', 'Verdict'], fixes.runs.map((x) => [NAMES[x.chain], name[x.v], `${n(x.changed)} of ${n(x.events)}`, n(x.nowUnknown), usd(x.kept60), usd(x.keptCalm), share(x.shares.kept), atMost(x, usd(x.median)), atMost(x, usd(x.p75)), atMost(x, usd(x.best)), x.go ? 'GO' : 'NO-GO'])));
  p('"At most" on Robinhood Chain, because failed transactions were not measured there and their gas is not taken off.');
  const flips = fixes.runs.filter((x) => { const b = fixes.runs.find((y) => y.chain === x.chain && y.v === 'none'); return x.go !== b.go || x.checks.some((c, i) => c !== b.checks[i]); });
  p(flips.length ? `**A condition of the older study changes** with: ${flips.map((x) => `${NAMES[x.chain]}, ${name[x.v]}`).join('; ')}.` : 'No condition of the older study changes with any of them, so both verdicts stay NO-GO.');
  p(`Is the shared-address fix right there? ${WHY} A contract is known when it is a token or a vault, or when its source is published and is not a wallet. Everything else stays unclear.`);
  p(table(['Shared addresses that only receive', 'What it is', 'Transactions', 'Liquidators', 'Kept profit that depends on it'], fixes.addresses.slice(0, 16).map((x) => [`${NAMES[x.chain]} \`${x.address}\``, standing(x), n(x.txs), n(x.liquidators), usd(x.usd)])));
  p(table(['Kept profit that depends on shared addresses, 60 days', 'Known contracts', 'Unclear'], ['base', 'robinhood'].map((c) => { const l = fixes.addresses.filter((x) => x.chain === c); return [NAMES[c], usd(sum(l.filter((x) => x.known), (x) => x.usd)), usd(sum(l.filter((x) => !x.known), (x) => x.usd))]; })));
  p(table(['Range over all of it', 'Kept, 60 days', 'Kept, calm', 'Top 3 by kept profit, calm, operators', '`0x9cBb` kept, 60 days', '`0x9cBb` kept, calm', 'Newcomers, top 25% from', 'Verdict at both ends'], ['base', 'robinhood'].map((c) => { const [r2, e] = [(f) => range(fixes, c, f), bothEnds(fixes, c)]; return [NAMES[c], usdRange(r2((x) => x.kept60)), usdRange(r2((x) => x.keptCalm)), pctRange(r2((x) => x.shares.kept)), usdRange(r2((x) => x.biggest?.kept60)) ?? '', usdRange(r2((x) => x.biggest?.keptCalm)) ?? '', atMost(of(fixes, c, ['none'])[0], usdRange(r2((x) => x.p75))), e.same ? (e.go ? 'GO' : 'NO-GO') : '**not the same**']; })));
}

export function writeEthReport({ s1, res, more, others, fixes, cu, file }) {
  const out = [];
  const p = (...x) => out.push(...x, '');
  const d = res ? decide(res, more) : null;
  if (d) { res.labels = labelsOf(res.events, more.grouping.groups); d.labels = res.labels; }
  const go = d?.go ?? false;
  p('# Could a new Morpho Blue liquidator earn $300 a month on Ethereum?');
  p(`Read-only study of the liquidations between ${day(s1.start)} and ${day(s1.end)} UTC (60 days). Written by \`npm run liq-study-eth\`. The calm period is that window without December 3 to 5, 2026 (${CALM_DAYS} days). December 3 to 5 was cut out after the Base data had been read and showed that the crash held most of the profit there. The limits below were written down before the Ethereum results were known, with that cut already in them. One status, NOT PROVEN for winnable profit that hangs on unquoted collateral, was added after the results were known.`);
  p(`**Ethereum: ${go ? 'GO' : 'NO-GO'}.** ${d ? d.checks.map((c, i) => { const t = endsText(d, i, (s) => (s === UNPROVEN ? 'not proven' : says(s))); return `${t[0].toUpperCase()}${t.slice(1)}: ${gateText(d)[c.id]}.${d.high && d.high.checks[i].status !== c.status ? ' The gate uses the low end.' : ''}${whyUnproven(d, c)}`; }).join(' ') : 'The pre-screen did not pass.'}`);
  if (d) {
    p(table(['Final gate, calm period', 'Result', 'Status'], [
      ['Winnable a month, without the largest event and the best minute', usd(d.w.leftMonth), endsText(d, 0)], ['Top 3 operators, highest of three measures', pctRange(d.ranges?.worst) ?? share(d.checks[1].value), endsText(d, 1)],
      ['Top 25% of all independent newcomers starts at, realized', usd(d.s.p75), endsText(d, 2)], ['Calm gross bonus with a usable quote', pct(d.coverage), d.coverage >= LIMIT.coverage ? 'enough' : 'under 70%'],
    ]));
    p(`GO needs all three. NOT PROVEN counts as a no.${mark(d) && d.coverage >= LIMIT.coverage ? ' By the rule written down before the Ethereum results, 70% of the bonus quoted, the first condition was a plain fail. It was moved to NOT PROVEN after the results were known, because the answer hangs on collateral we cannot quote. That does not change the verdict.' : ''}`);
    crashSection(p, d);
    p(`${quotesWeak(d)}`);
    if (res.stopped) p(`**Incomplete** (${res.stopped}): ${pct(res.doneRepaidUsd / res.keptRepaidUsd)} of the repaid value measured, calm period first.`);
    strangeText(p, d);
    rangeText(p, d);
    compare(p, d, others, fixes);
  }
  out.push(stage1Text(s1, !!d));
  if (d) stage2Text(p, res, more, d);
  if (d) fixesText(p, fixes);
  p('## Excluded markets');
  p(exclusions(res ?? { markets: s1.markets.map((m) => { const ev = s1.all.filter((x) => x.market === m.marketId); return { id: m.marketId, pair: `${m.collateralAsset?.symbol}/${m.loanAsset.symbol}`, events: ev.length, excluded: s1.excluded[m.marketId] ?? null }; }) }));
  p(METHOD);
  if (d) p(limits(res, more, d, cu));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${out.join('\n').trimEnd()}\n`);
  return { go, d };
}

function strangeText(p, d) {
  const l = d.calm.filter(strange).sort((a, b) => Math.abs(b.seenUsd) - Math.abs(a.seenUsd));
  const out = l.filter((x) => keptUsd(x) === null);
  p('### Events whose kept profit the liquidation cannot explain');
  p(`In ${l.length} calm events the winner kept more than the bonus plus $50, or lost more than $50. ${out.length} of them were already unknown in the gate, because the profit is outside -50% to 150% of the bonus or a token has no price. Counted there as measured: ${l.length - out.length}. The whole gate again, with all ${l.length} at what was measured and with none of them:`);
  const row = (t, g) => [t, usd(g.w.leftMonth), g.checks[0].status, share(g.fig.shares.kept), share(g.checks[1].value), g.checks[1].status, usd(g.s.p75), g.checks[2].status, pct(g.coverage), g.go ? 'GO' : 'NO-GO'];
  p(table(['Calm', 'Winnable, stripped', '', 'Top 3 by kept profit', 'Top 3, highest measure', '', 'Newcomers, top 25% from', '', 'Usable quotes', 'Verdict'], [row('**As the gate defines it**', d.plain), row('With all of them', d.withThem), row('Without them', d.without)]));
  const flips = d.plain.checks.filter((c, i) => [d.withThem, d.without].some((g) => g.checks[i].status !== c.status));
  p(flips.length ? `${flips.length} condition${flips.length > 1 ? 's change' : ' changes'}, so ${flips.length > 1 ? 'they are' : 'it is'} NOT PROVEN.` : 'All three rows count the low end of the kept profit, described below. Between them every condition and the verdict stay the same.');
  p(table(['Event', 'Market', 'Bonus', 'Paid to the builder', 'Kept, as measured', 'In the gate', 'Operator'], l.map((x) => [`${day(x.ts)} \`${x.tx.slice(0, 12)}\``, x.pair, usd(x.bonusUsd), usd(x.payUsd), usd(x.seenUsd), keptUsd(x) === null ? 'unknown' : 'as measured', `\`${nameOf(d, x.liquidator).slice(0, 10)}\``])));
}

function rangeText(p, d) {
  if (!d.high) return;
  p('### Kept profit as a range');
  p(`${WHY} The gates use the low end.`);
  const row = (t, g) => [t, usd(monthly(sum(g === d.high ? d.keptHigh : d.calm, keptUsd))), share(g.fig.shares.kept), g.checks[1].status, usd(g.s.median), usd(g.s.p75), g.checks[2].status, usd(g.w.leftMonth), g.checks[0].status, g.go ? 'GO' : 'NO-GO'];
  p(table(['Calm', 'Kept a month', 'Top 3 by kept profit', '', 'Newcomers, median', 'Top 25% from', '', 'Winnable, stripped', '', 'Verdict'], [row('**Low end**, every shared address left out', d.plain), row('High end, only known contracts left out', d.high)]));
  p(endsSentence(d));
}

function compare(p, d, others, fixes) {
  const eth = { ...d.fig, newcomers: d.s.n, p75Real: d.s.p75, p75Kept: null, go: d.go };
  const all = [eth, ...others];
  // Kept profit by operator, at both ends.
  const both = (x, own, f) => (x.chain === 'ethereum' ? own : range(fixes, x.chain, f));
  const row = (t, f) => [t, ...all.map(f)];
  const na = (v, f) => (v === null || v === undefined ? 'not measured' : f(v));
  p('## Ethereum, Base and Robinhood Chain');
  p(table(['Calm period', ...all.map((x) => NAMES[x.chain])], [
    row('Verdict', (x) => `**${x.go ? 'GO' : 'NO-GO'}**`), row('Liquidations', (x) => n(x.events)), row('Gross bonus a month', (x) => usd(x.bonus)), row('Paid to builders or auctions, share of the bonus', (x) => share(x.paid)),
    row('Bonus taken in the same block it became possible', (x) => share(x.sameBlock)), row('Kept by the winners a month, unsold collateral included', (x) => usdRange(both(x, d.ranges?.kept.map((v) => monthly(v)), (y) => monthly(y.keptCalm))) ?? usd(x.kept)), row('Bonus that went through pools, market makers or unidentified addresses', (x) => (x.elsewhere ? `${usd(x.elsewhere.usd)}, ${pct(x.elsewhere.share)}` : 'not measured')), row('Kept share of the bonus, a lower limit, only events where both are known', (x) => pctRange(both(x, [d.calm, d.keptHigh ?? d.calm].map((l) => keptShare(l).share).sort((a, b) => a - b), (y) => y.ofBonus.share)) ?? 'not measured'),
    row('Bonus of the events left out there, kept profit unknown', (x) => pctRange(both(x, [d.calm, d.keptHigh ?? d.calm].map((l) => keptShare(l).left).sort((a, b) => a - b), (y) => y.ofBonus.left)) ?? 'not measured'), row('Bonus with any quote', (x) => share(x.quoted)),
    row('Winnable needs a delay of at least', (x) => `${x.delay} blocks`.replace(/^1 blocks/, '1 block')), ...[['Winnable a month', 'winnable'], ['without the largest event', 'without'], ['and without the best remaining minute', 'left']].map(([t, k]) => row(t, (x) => usd(x[k]) + (x.chain === 'ethereum' ? mark(d) : ''))),
    row('Top 3 share by our quotes', (x) => share(x.shares.quotes)), row('Top 3 share of kept profit', (x) => pctRange(both(x, d.ranges?.top3, (y) => y.shares.kept)) ?? share(x.shares.kept)), row('Top 3 share of the gross bonus', (x) => share(x.shares.bonus)),
    row('Liquidator addresses', (x) => n(x.addresses)), row('Operators with a calm liquidation', (x) => na(x.operators, n)), row('Independent newcomers, all 60 days', (x) => na(x.newcomers, n)), row('Top 25% of newcomers starts at, realized a month', (x) => (x.chain === 'robinhood' && range(fixes, x.chain, (y) => y.quarter?.calm.share) ? `at most ${usdRange(range(fixes, x.chain, (y) => y.quarter.calm.share))}, failed transactions not measured` : usdRange(both(x, d.ranges?.p75, (y) => y.p75Real)) ?? na(x.p75Real, usd))),
  ]));
  p(`The kept share is a lower limit. On Ethereum: ${elsewhere(whereItWent(d.calm))} The payments to builders are ${pct(d.fig.paid)} of the bonus over all events here. "Where the bonus went" shows a smaller share, because it lists only events with a known profit.`);
  p('Events whose kept profit is unknown add nothing to "kept by the winners", but their bonus is inside the gross bonus. Dividing one by the other makes the kept share too small, so the share is given over the events where both are known.');
  p('Kept profit is a range where nobody can tell whose wallet a shared address is. All figures are for the calm period and were computed again for this table with one method, so some differ from the headline numbers of the older study. The shares count operators on all three chains. The verdict for Robinhood Chain counts addresses instead. Failed transactions were never read there, so what its newcomers realized is an upper limit. Quotes on Ethereum are after the payment to the builder, on Base they are before auction bids. Realized newcomer profit uses the phase 2 formula on Base, which is kinder than the one used for Ethereum. A verdict follows the rules of its own study.');
}

function stage2Text(p, res, more, d) {
  const { calm } = d;
  const events = res.events.filter((x) => !x.self);
  p(`## Stage 2: winnable profit${mark(d) && ', NOT PROVEN'}`);
  if (mark(d)) p(`**Winnable profit is NOT PROVEN.** ${openQuestion(d)}. Every winnable amount below covers only what we can quote.`);
  const w2 = winnableRow(res.events.filter((x) => !inCrash(x.ts)), 2);
  const line = (t, w) => [t, n(w.n), usd(w.month), usd(w.largest), usd(w.withoutMonth), w.minute ? `${usd(w.minute.usd)} (${day(w.minute.ts)}, ${w.minute.n} events)` : 'none', usd(w.leftMonth)];
  p(table(['Calm period', 'Events', 'A month', 'Largest event', 'A month without it', 'Best remaining minute', 'A month without both'], [line(`**profitableDelay of at least 1**${mark(d)}`, d.w), line(`profitableDelay of at least 2${mark(d)}`, w2)]));
  p('The next block is still an open auction that every bot can see, so the second row is closer to what somebody slow could take.');
  const at = (l, f) => { const v = l.map((x) => ({ ts: x.ts, usd: f(x) })).filter((x) => x.usd > 0); const s = strip(v); return [n(s.n), usd(monthly(s.total)), usd(monthly(s.without)), usd(monthly(s.left))]; };
  const open = calm.filter((x) => x.delay >= 1);
  const cost = (x) => x.gasUsd + (x.payUsd ?? NaN);
  p('The same question with other assumptions. None of these decides:');
  p(table(['Calm, open for at least 1 block', 'Events', 'A month', 'without the largest', 'and the best minute'], [
    ['our quote one block earlier, nothing paid to the builder', ...at(open.filter((x) => x.netUsd !== null), (x) => x.netUsd + x.payUsd)],
    ['our quote one block earlier, the winner\'s payment', ...at(open.filter((x) => x.netUsd !== null), (x) => x.netUsd)],
    ['ceiling: sold at the oracle price for free, the winner\'s payment and gas', ...at(open, (x) => x.bonusUsd - cost(x))],
    ['of which collateral without a usable quote', ...at(open.filter((x) => !x.usable), (x) => x.bonusUsd - cost(x))],
    ['what the winners realized on these', ...at(open.filter((x) => keptUsd(x) !== null), (x) => x.realUsd)],
  ]));
  const far = open.filter((x) => !x.usable);
  const names = [...groups(far, (x) => x.pair.split('/')[0])].map(([k, l]) => [k, l.length, sum(l, (x) => x.bonusUsd)]).sort((a, b) => b[2] - a[2]).slice(0, 5);
  p(`**Open question, not an opportunity.** The open liquidations without a usable quote are mostly ${names.map(([k, c, b]) => `${k} (${c} events, ${usd(b)} of bonus)`).join(', ')}. That they stood open says nothing about a profit: the token may have had no buyer, a queue or a closed redemption, or an oracle price nobody paid. We did not check which. The bonus is a number at the oracle price, not money somebody left behind. The verdict does not depend on the answer, because the third condition ${d.checks[2].status === HOLDS ? 'is decided separately' : 'fails on its own'}.`);
  const bands = [['0, the same block, or never profitable', (x) => !(x.paidDelay > 0)], ['1', (x) => x.paidDelay === 1], ['2 to 9', (x) => x.paidDelay > 1 && x.paidDelay < 10], ['10 to 99', (x) => x.paidDelay > 9 && x.paidDelay < 100], ['100 and more', (x) => x.paidDelay > 99]];
  p(table(['profitableDelay, calm', 'Events', 'Gross bonus', 'Net by our quotes'], bands.map(([t, f]) => { const l = calm.filter(f); return [t, n(l.length), usd(sum(l, (x) => x.bonusUsd)), usd(sum(l.filter((x) => x.paidDelay > 0), (x) => x.paidNet))]; })));
  if (d.w.n) p(table([`Largest winnable events${mark(d)}`, 'Market', 'Repaid', 'Net by our quotes', 'Paid to the builder', 'delayBlocks', 'profitableDelay', 'Trigger', 'Operator'], d.w.events.slice(0, 10).map((x) => [`${day(x.ts)} \`${x.tx.slice(0, 12)}\``, x.pair, usd(x.repaidUsd), usd(x.paidNet), usd(x.payUsd), n(x.delay), n(x.paidDelay), x.trigger, `\`${nameOf(d, x.liquidator).slice(0, 10)}\``])));

  p('## Where the bonus went');
  const [w60, wc] = [whereItWent(res.events), whereItWent(calm)].map((w) => ({ ...w, net: w.pools + w.others }));
  const part = (t, k) => [t, usd(wc[k]), pct(wc[k] / wc.bonus), usd(w60[k]), pct(w60[k] / w60.bonus)];
  p(table(['', 'Calm', 'Share', 'All 60 days', 'Share'], [part('Gross bonus at the oracle price', 'bonus'), part('Paid to block builders', 'bids'), part('**Through pools, market makers or unidentified addresses, net**', 'net'), part('of which swap fees, slippage and pools paying less than the oracle price', 'pools'), part('of which went to another address that is not clearly the winner\'s', 'others'), part('Stock kept, worth less in the pools than at the oracle price', 'gap'), part('Gas, priority fee included', 'gas'), [...part('**Kept by the winners, unsold collateral included**', 'kept')].map((v, i) => (d.ranges && i === 1 ? usdRange(d.ranges.kept) : d.ranges && i === 2 ? pctRange(d.ranges.kept.map((k) => k / wc.bonus)) : v)), part('of which unsold collateral at pool prices, not realized in the transaction', 'unsold'), part('Events whose profit is unknown', 'unread'), part('Does not add up', 'rest')]));
  p(`**The kept share is a lower limit.** ${elsewhere(wc)} Money that goes through market makers without an event looks like it left to another address and came back from a pool, so only the net of the two parts means something.`);
  const over = calm.filter((x) => x.payUsd > x.bonusUsd);
  const dark = calm.filter((x) => keptUsd(x) === null);
  p(`**Why the builders' share has two values.** The table shows ${pct(wc.bids / wc.bonus)}, the payments of the ${n(calm.length - dark.length)} events with a known profit. All ${n(calm.length)} events together paid ${usd(sum(calm, (x) => x.payUsd))}, ${pct(sum(calm, (x) => x.payUsd) / wc.bonus)}. The difference, ${usd(sum(dark, (x) => x.payUsd))}, was paid in the ${n(dark.length)} events with an unknown profit and sits inside their line. ${over.length} payments are larger than the bonus of their liquidation, by ${usd(sum(over, (x) => x.payUsd - x.bonusUsd))} in total, because the same transaction may include other trades that paid for them.`);
  p(`Realized in cash by the winners in the liquidation transactions, calm: ${usd(sum(calm, (x) => (keptUsd(x) === null ? 0 : x.realUsd)))}.`);

  p('### Costs of a liquidation');
  const cols = (f) => [usd(sum(calm, f)), usd(median(calm.map((x) => f(x) ?? 0))), usd(sum(events, f))];
  p(table(['', 'Calm, total', 'Calm, median', '60 days, total'], [['Base fee', ...cols((x) => x.gasUsd - x.tipUsd)], ['Priority fee', ...cols((x) => x.tipUsd)], ['Paid to the builder inside the transaction', ...cols((x) => (x.payUsd ?? 0) - (x.sideUsd ?? 0))], ['Paid to the builder in another transaction of the block', ...cols((x) => x.sideUsd)]]));
  const lost = (l) => l.filter((x) => !Number.isFinite(x.payUsd));
  const none = calm.filter((x) => x.payUsd === 0);
  const big = calm.filter((x) => x.bonusUsd >= 1000);
  p(table(['Payment to the builder', 'Calm events', 'Gross bonus', '60 days, events', 'Gross bonus'], [['measured and above zero', (x) => x.payUsd > 0], ['confirmed zero', (x) => x.payUsd === 0], ['**unknown**', (x) => !Number.isFinite(x.payUsd)]].map(([t, f]) => [t, n(calm.filter(f).length), usd(sum(calm.filter(f), (x) => x.bonusUsd)), n(events.filter(f).length), usd(sum(events.filter(f), (x) => x.bonusUsd))])));
  p(`${res.replayed.ok} of ${res.replayed.asked} transactions that were also replayed on a public node show the same ETH transfers. Of the ${big.length} calm liquidations with a bonus of $1,000 or more, the median winner gave ${pct(median(big.filter((x) => x.payUsd !== null).map((x) => x.payUsd / x.bonusUsd)))} of the bonus to the builder. ${none.length ? `Confirmed zero cannot rule out a payment from a different wallet of the same winner.` : ''}${lost(events).length ? ` Unknown because: ${[...groups(lost(events), (x) => x.payUnknown)].map(([k, l]) => `${k} (${l.length})`).join(', ')}.` : ''}`);
  p('No event of the auction contract that carries the bids on Base appears on Ethereum. Oracle updates are auctioned here through the builder, so those bids are part of the payments above.');

  p('### Selling the collateral');
  const fate = [['sold in the transaction (under 10% kept)', (x) => x.held !== null && x.held < 0.1], ['partly kept', (x) => x.held >= 0.1 && x.held < 0.9], ['kept (90% or more)', (x) => x.held >= 0.9], ['unknown', (x) => x.held === null || x.held === undefined]];
  p(table(['Collateral, calm', 'Events', 'Gross bonus', 'Selling cost really paid', 'Selling cost by our quotes', 'Kept, unsold included', 'Realized'], fate.map(([t, f]) => { const l = calm.filter(f); const q = l.filter((x) => x.netUsd !== null); return [t, n(l.length), usd(sum(l, (x) => x.bonusUsd)), usd(sum(l, (x) => x.pools)), usd(sum(q, (x) => x.bonusUsd - x.netUsd - x.gasUsd - x.payUsd)), keptText(l), keptText(l, (x) => x.realUsd)]; })));
  p('Our quotes cost more than the winners paid, because they only know Uniswap V2 to V4 without hooks, PancakeSwap and SushiSwap. Large sales on Ethereum also go through Curve, Balancer, Pendle, market makers and redemptions.');
  p('### Quote coverage');
  p(quotesWeak(d));
  p(table(['Collateral, calm', 'Events', 'Gross bonus', 'With a usable quote', 'Any quote'], [...groups(calm, (x) => x.pair.split('/')[0])].sort((a, b) => sum(b[1], (x) => x.bonusUsd) - sum(a[1], (x) => x.bonusUsd)).slice(0, 15).map(([k, l]) => { const b = sum(l, (x) => x.bonusUsd); return [k, n(l.length), usd(b), pct(sum(l.filter((x) => x.usable), (x) => x.bonusUsd) / b), pct(sum(l.filter((x) => x.netUsd !== null), (x) => x.bonusUsd) / b)]; }).concat([['**All**', n(calm.length), usd(d.bonus), `**${pct(d.coverage)}**`, pct(sum(calm.filter((x) => x.netUsd !== null), (x) => x.bonusUsd) / d.bonus)]])));

  newcomerText(p, res, more, d);
  p('## Competition');
  p(table(['Top 3 operators, calm', 'Share'], [['of the profit by our quotes, after payments, weak evidence', share(d.fig.shares.quotes)], ['of the profit kept on chain', pctRange(d.ranges?.top3) ?? share(d.fig.shares.kept)], ['of the gross bonus', share(d.fig.shares.bonus)]]));
  const g = more.grouping;
  p(`${g.groups.flat().length} liquidator addresses form ${g.groups.length} operators, joined by the same bytecode (${g.links.bytecode} joins), sender (${g.links.sender}), receive-only wallet (${g.links.wallet}) or first funder (${g.links.funder}). A first funder that is a contract or sent more than 2,000 transactions joins nobody (${g.funders.service} of ${g.funders.found}).`);
  p(JOINS);
  p(joins(calm, g, (x) => x.bonusUsd, 'Gross bonus, calm', res.labels));
  const of = new Map(g.groups.flatMap((l, i) => l.map((a) => [a, i])));
  p(table(['Largest operators, calm', 'Addresses', 'Events', 'Gross bonus', 'Paid to builders', 'Kept', 'of which unsold', 'Realized', 'First ever'], [...groups(calm, (x) => of.get(x.liquidator.toLowerCase()))].sort((a, b) => sum(b[1], (x) => x.bonusUsd) - sum(a[1], (x) => x.bonusUsd)).slice(0, 12).map(([i, l]) => [`\`${nameOf(res, l[0].liquidator)}\``, g.groups[i].length, n(l.length), usd(sum(l, (x) => x.bonusUsd)), usd(sum(l, (x) => x.payUsd)), keptText(l), keptText(l, (x) => unsold([x])), keptText(l, (x) => x.realUsd), day(Math.min(...g.groups[i].map((a) => res.firstSeen[a] ?? Infinity))).slice(0, 10)])));
  // The tables of the older study, in the words that are true here. Kept profit with unpriced stock is unknown, not a number.
  const events60 = res.events.map((x) => (x.dark ? { ...x, seenUsd: null } : x));
  p(ownWords(chainReport({ ...res, events: events60.filter((x) => !inCrash(x.ts)), days: CALM_DAYS }, '## Ethereum, calm period (without December 3 to 5)').text, d));
  p(ownWords(chainReport({ ...res, events: events60 }, '## Ethereum, all 60 days').text, d));
}

const ownWords = (t, d) => (mark(d) ? t
  .replaceAll('### Winnable profit\n', `### Winnable profit, NOT PROVEN\n\n${openQuestion(d)}. The amounts cover only what we can quote.\n`)
  .replaceAll('Winnable part', `Winnable part${NOT}`).replaceAll('| Winnable a month |', `| Winnable a month${NOT} |`).replaceAll('| Winnable events |', `| Winnable events${NOT} |`)
  .replaceAll('Largest winnable events', `Largest winnable events${NOT}`).replaceAll('Winnable profit came on', `Winnable profit${NOT} came on`) : t)
  .replaceAll('"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.', '"Net by our quotes" and "Kept on chain" are both after the payment to the builder and gas.')
  .replaceAll('before auction bids', 'after payments').replaceAll(', before bids', ', after payments').replaceAll(', after bids', ', after payments').replaceAll('kept on chain after bids', 'kept on chain after payments')
  .replaceAll(' The section "Why our quotes show a loss" explains it.', ' Our quotes do not know the pools and market makers that take large sales here, see "Selling the collateral".')
  .replaceAll('Auction bids paid by the winners', 'Paid to builders by the winners');

function newcomerText(p, res, more, d) {
  const { rows, grouping, calls } = more;
  p('## What newcomers really earned');
  p(`${rows.length} independent operators have no liquidation on Ethereum before the window. Profit is realized cash after builder payments, gas and failed transactions, per month since the first liquidation. Nobody with less than 30 days is projected upwards.`);
  const by = (f) => newcomerRows(res, grouping.groups, calls, (x) => (keptUsd(x) === null ? null : f(x)));
  const active = rows.filter((r) => r.calm.length);
  const col = (l, f) => { const s = stats(l, f); return [s.n, usd(s.median), usd(s.p75), usd(s.best), s.lost, s.won]; };
  const days = (r) => Math.max(30, CALM_DAYS - Math.max(0, (r.start - res.start) / 86_400));
  const fee = sum(rows, (r) => r.calls) / (sum(rows, (r) => r.nCalls) || 1);
  const spent = (r) => Math.max(0, r.sent.calm - new Set(r.calm.map((x) => x.tx)).size) * (r.nCalls ? r.calls / r.nCalls : fee);
  p(table(['A month', 'Operators', 'Median', 'Top 25% starts at', 'Best', 'Lost money', 'At least $300'], [
    ['**Calm, realized**', ...col(rows, (r) => r.monthCalm)], ['Calm, kept, unsold collateral included', ...col(by(keptUsd), (r) => r.monthCalm)], ['Calm, realized by the phase 2 formula', ...col(by(byShare), (r) => r.monthCalm)],
    ['Calm, upper bound: everything sold at the oracle price for free, after payments and gas', ...col(newcomerRows(res, grouping.groups, calls, (x) => x.bonusUsd - x.payUsd - x.gasUsd), (r) => r.monthCalm)],
    ['Calm, realized, only those with a calm liquidation', ...col(active, (r) => r.monthCalm)], ['Calm, realized, failed transactions not charged', ...col(rows, (r) => r.monthCalm + (r.failedCalm * 30) / days(r))],
    ['Calm, realized, every transaction their senders sent is charged', ...col(rows, (r) => r.monthCalm + ((r.failedCalm - spent(r)) * 30) / days(r))], ['All 60 days, realized', ...col(rows, (r) => r.month)], ['All 60 days, kept, unsold collateral included', ...col(by(keptUsd), (r) => r.month)],
  ]));
  p('Only the bold row decides.');
  const c = nonceCheck(rows, calls);
  const quiet = rows.filter((r) => Math.max(...r.events.map((x) => x.ts)) < res.end - 14 * 86_400).length;
  p(`${quiet} of ${rows.length} had no liquidation in the last 14 days. ${rows.filter((r) => !r.calm.length).length} never won one in the calm period. The archive shows ${n(sum(rows, (r) => r.nFailed))} failed transactions to their contracts, ${usd(sum(rows, (r) => r.failed))} of gas, ${usd(sum(rows, (r) => r.failedCalm))} of it calm. By their nonces the senders sent ${n(Math.round(c.sent))} transactions in the calm period, of which ${n(c.landed)} are liquidations. ${ownOnce(res.events, grouping.groups)} The archive has ${n(c.seen)} calm transactions to their contracts${c.more ? `, for ${c.more} operators more than the nonces of the senders we know, so they use other senders too` : ''}. The rest went elsewhere and may include attempts through contracts we do not know. The row that charges all of them is the worst case. ${n(sum(rows, (r) => r.unknownCalm))} of ${n(sum(rows, (r) => r.calm.length))} calm newcomer events have an unknown profit and count as zero, they carry ${usd(sum(rows.flatMap((r) => r.calm).filter((x) => keptUsd(x) === null), (x) => x.bonusUsd))} of gross bonus.`);
  const kept = new Map(by(keptUsd).map((r) => [r.addresses[0], r.quiet]));
  p(table(['Best newcomers, calm, realized', 'Addresses', 'Since', 'Events', 'Gross bonus', 'Paid to builders', 'Kept', 'Realized', 'A month', 'Failed gas', 'Median repaid', 'Markets'], rows.slice(0, 12).map((r) => [`\`${nameOf(res, r.addresses[0])}\``, r.addresses.length, day(r.start).slice(0, 10), r.calm.length, usd(sum(r.calm, (x) => x.bonusUsd)), usd(sum(r.calm, (x) => x.payUsd)), !r.calm.length || r.unknownCalm < r.calm.length ? `${usd(kept.get(r.addresses[0]))}${r.unknownCalm ? ` (${r.unknownCalm} unknown)` : ''}` : 'unknown', r.calm.length && r.unknownCalm === r.calm.length ? 'unknown' : usd(r.quiet), r.calm.length && r.unknownCalm === r.calm.length ? 'unknown' : usd(r.monthCalm), usd(r.failedCalm), usd(median(r.calm.map((x) => x.repaidUsd))), [...groups(r.calm, (x) => x.pair)].sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([k]) => k).join(', ')])));
}

function limits(res, more, d, cu) {
  const events = res.events.filter((x) => !x.self);
  const large = d.calm.filter((x) => x.usable && x.bonusUsd >= 1000);
  return `## Unknowns and limits

- **Winnable profit is ${mark(d) ? 'NOT PROVEN' : 'a ceiling'}.** ${mark(d) ? `${openQuestion(d)}. ` : ''}Where we can quote, it says a liquidation was open and paid at the winner's price. It does not say a newcomer would have beaten the others who saw it.
- **Quotes.** ${pct(1 - d.coverage)} of the calm gross bonus has no usable quote. Those events are not valued at the oracle price anywhere in the gates. A usable quote also does not mean a good one: for large sales our quotes are far below what the winners got, so winnable profit on large liquidations may be too low. Of the ${n(large.length)} calm ones with a bonus of $1,000 or more and a usable quote, ${n(large.filter((x) => x.delay === 0).length)} were taken in the same block, where nothing is winnable.
- **Payments.** ${n(events.filter((x) => !Number.isFinite(x.payUsd)).length)} events have an unknown payment. A payment from a wallet of the winner that did not send the liquidation cannot be seen. An address that only receives counts as the winner's own, so a payment to an unknown third party can look like profit.
- **Wallets.** Pools and other addresses cannot always be told apart, see "Where the bonus went".
- **Mixed transactions.** ${n(d.calm.filter(strange).length)} calm events have a kept profit that the liquidation cannot explain. The section after the verdict shows the gate with and without them.
- **Collateral that was kept.** What it brought later is not known.
- **Operators.** Two contracts of one person with no link on chain count as two. A new address of an old operator with no link counts as a newcomer.
- **Failed bundles** leave no trace, so nobody can say how often the newcomers tried.
- **Public endpoints** served most past states. ${res.sources?.asked ? `${res.sources.ok} of ${res.sources.asked} samples are identical on Alchemy.` : 'The comparison with Alchemy did not finish.'}
- **Alchemy CU**, counted from the published price of each call: ${n(cu.stage1)} in stage 1 and ${n(cu.stage2)} in stage 2.`;
}
