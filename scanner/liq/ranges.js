// Kept profit as a range, where nobody can tell whose wallet an address is that several liquidators pay into. No I/O.
import { pct, table, usd } from './report.js';

/// The ways of counting that make up the two ends. Known vaults, routers and fee contracts are never the winner's in any of them.
/// The main count, the one the verdict uses, is not one of them. It is only shown next to the range.
const ENDS = ['shared', 'both', 'known', 'knownTokens'];
export const of = (fixes, chain, list = ENDS) => (fixes?.runs ?? []).filter((r) => r.chain === chain && list.includes(r.v));

/// Failed transactions were only read on Base, so elsewhere what newcomers kept is an upper limit.
export const atMost = (x, text) => (x.limit ? `at most ${text}` : text);

/// Lowest and highest value of f over the ways of counting, or null when they were not measured.
export function range(fixes, chain, f) {
  const v = of(fixes, chain).map(f).filter((x) => x !== null && x !== undefined);
  return v.length ? [Math.min(...v), Math.max(...v)] : null;
}

const short = (x) => { const a = Math.abs(x); return `${x < 0 ? '-' : ''}$${a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1000 ? `${(a / 1000).toFixed(1)}K` : a.toFixed(2)}`; };
const span = (r, one, both = one) => (r === null || r === undefined ? null : one(r[0]) === one(r[1]) || both(r[0]) === both(r[1]) ? one(r[1]) : `${both(r[0])} to ${both(r[1])}`);
/// "$13.5K to $37.8K", or a single number when both ends read the same.
export const usdRange = (r) => span(r, usd, short);
export const pctRange = (r) => span(r, pct);

export const WHY = 'It is a range because several liquidators pay into the same address and nobody can tell whether it is the wallet of one owner: the low end leaves the money out and the address joins nobody, the high end takes it for the wallet of one owner, counts the money and joins everybody who is credited with it. Known vaults, routers and fee contracts count in neither.';

/// Ranges in the form the tables of one chain use: all 60 days and the calm period.
export function rangesOf(fixes, chain) {
  if (!of(fixes, chain).length) return undefined;
  const r = (f) => range(fixes, chain, f);
  return {
    all: { kept: r((x) => x.kept60), top3: r((x) => x.share60), top3Address: r((x) => x.byAddress?.[0]), biggest: r((x) => x.biggest?.kept60) },
    calm: { kept: r((x) => x.keptCalm), top3: r((x) => x.shareCalm), top3Address: r((x) => x.byAddress?.[1]), biggest: r((x) => x.biggest?.keptCalm) },
  };
}

/// Does the verdict, and every condition, come out the same at both ends as in the main count?
export function bothEnds(fixes, chain) {
  const list = of(fixes, chain);
  if (!list.length) return null;
  const first = of(fixes, chain, ['none'])[0];
  const flips = first.checks.map((c, i) => list.some((r) => r.checks[i] !== c));
  return { same: list.every((r) => r.go === first.go), go: first.go, flips };
}

/// Results of another way of counting. Only the kept profit differs, when a liquidation became profitable comes from the first run.
export function withDelays(other, first) {
  const key = (x) => `${x.tx}|${x.logIndex}`;
  const was = new Map(first.events.map((x) => [key(x), x]));
  return { ...other, events: other.events.map((x) => { const o = was.get(key(x)); return { ...x, paidDelay: o.paidDelay, paidNet: o.paidNet, openDelay: o.openDelay, openNet: o.openNet }; }) };
}

/// The study's own events with what was realized. Both runs must agree on the kept profit, otherwise they do not belong together.
export function withRealized(res, again) {
  const key = (x) => `${x.tx}|${x.logIndex}`;
  const other = new Map(again.events.map((x) => [key(x), x]));
  return { ...res, events: res.events.map((x) => {
    const o = other.get(key(x));
    if (!x.self && ((o.seenUsd === null) !== (x.seenUsd === null) || Math.abs(o.seenUsd - x.seenUsd) > 0.01)) throw new Error(`the kept profit of ${x.tx} is not the one of the study`);
    return { ...x, realUsd: o.realUsd };
  }) };
}

const NAMES = { base: 'Base', robinhood: 'Robinhood Chain' };
/// What a shared address is taken for, in the same words in both reports.
export function standing(x) {
  if (x.known) return `${x.kind}, not the winner's, joins nobody`;
  if (x.joins) return `${x.kind}, unclear, joins ${x.joins} liquidators in the main count`;
  return `${x.kind}, unclear, joins nobody in the main count${x.busy ? ' (a contract or too busy for one person)' : ''}`;
}

/// The joins that rest only on a shared wallet, and what the figures are without them. wallets: chain -> walletOnly().
function walletText(fixes, chains, wallets) {
  const short = (a) => `\`${a.slice(0, 8)}\``;
  const usdOf = (c, w) => fixes.addresses.find((x) => x.chain === c && x.address === w)?.usd;
  const list = chains.flatMap((c) => (wallets[c] ?? []).map((x) => [NAMES[c], `\`${x.wallet}\``, x.list.map(short).join(', '), x.apart, usdOf(c, x.wallet) === undefined ? 'under $0.01' : usd(usdOf(c, x.wallet))]));
  if (!list.length) return [];
  const run = (c, v) => of(fixes, c, [v])[0];
  const rows = chains.flatMap((c) => [['none', 'main count, with those joins'], ['unjoined', 'main count without those joins, the money still counted'], ['shared', 'low end: no joins, no money'], ['known', 'high end: joins and money for every unclear address']].filter(([v]) => run(c, v)).map(([v, t]) => {
    const x = run(c, v);
    const q = (k) => atMost(x, usd(x.quarter[k].kept));
    return [`${NAMES[c]}, ${t}`, x.operators, x.newcomers, q('calm'), q('crash'), pct(x.shareCalm), pct(x.share60)];
  }));
  return ['### Joins that rest only on a shared wallet', '', `A wallet that several liquidators pay into can join them to one operator and can also be the place where their profit went. Both follow from the same guess about who owns it, so a way of counting has to make that guess once. ${list.length} wallets join liquidators that nothing else ties together:`, '',
    table(['Chain', 'Wallet', 'Liquidators that paid it themselves', 'Operators without it', 'Kept profit that depends on it'], list), '',
    table(['', 'Operators', 'Newcomers', 'Newcomers, top 25% from, calm', 'The same with the crash', 'Top 3 operators, kept, calm', 'The same, 60 days'], rows), '',
    ...(chains.includes('robinhood') ? ['"At most" on Robinhood Chain, because failed transactions were not measured there and their gas is not taken off.', ''] : [])];
}

/// The section of the Base and Robinhood Chain study.
export function rangeSection(fixes, wallets = {}) {
  const chains = ['robinhood', 'base'].filter((c) => of(fixes, c).length);
  if (!chains.length) return [];
  const was = (c, f) => f(of(fixes, c, ['none'])[0]);
  const rows = chains.flatMap((c) => {
    const row = (t, f, show, show2) => { const r = range(fixes, c, f); return r ? [[`${NAMES[c]}, ${t}`, show(was(c, f)), show2(r)]] : []; };
    const limit = (text) => atMost(of(fixes, c, ['none'])[0], text);
    return [...row('kept, 60 days', (x) => x.kept60, usd, usdRange), ...row('kept, calm', (x) => x.keptCalm, usd, usdRange), ...row('top 3 operators, share of the kept profit, 60 days', (x) => x.share60, pct, pctRange), ...row('top 3 operators, share of the kept profit, calm', (x) => x.shareCalm, pct, pctRange),
      ...row('`0x9cBb` kept, 60 days', (x) => x.biggest?.kept60, usd, usdRange), ...row('`0x9cBb` kept, calm', (x) => x.biggest?.keptCalm, usd, usdRange), ...row('newcomers, median a month, calm', (x) => x.median, (v) => limit(usd(v)), (r) => limit(usdRange(r))), ...row('newcomers, top 25% starts at, calm', (x) => x.p75, (v) => limit(usd(v)), (r) => limit(usdRange(r)))];
  });
  const say = chains.map((c) => {
    const e = bothEnds(fixes, c);
    const n = e.flips.filter(Boolean).length;
    return `${NAMES[c]}: ${e.same ? `${e.go ? 'GO' : 'NO-GO'} at both ends` : '**the verdict changes inside the range, so it is not settled**'}${n ? `, but ${n} of ${e.flips.length} conditions ${n > 1 ? 'change' : 'changes'}` : ', and every condition comes out the same'}.`;
  }).join(' ');
  const by = fixes.addresses.filter((x) => chains.includes(x.chain));
  return ['## Kept profit is a range', '', `${WHY} Both ends also cover the count that prices every token a winner received and calls the profit unknown when one has no price, so the high end can be a little above the main count. One number instead of a range means that nothing depends on it.`, '',
    table(['', 'Main count', 'Range'], rows), '', `**The verdicts at both ends.** ${say}`, '',
    'The verdict and the tables that list single liquidators, newcomers or events use the main count. In it every address that only receives belongs to the winner, but it joins two liquidators only when both paid it themselves and it is neither a contract nor too busy for one person. So for the addresses marked "joins nobody in the main count" the main count is not consistent, while both ends of the range are. The main count can lie outside the range, because joins also change who is a newcomer.', '',
    ...walletText(fixes, chains, wallets),
    ...(by.length ? [table(['Shared addresses behind the largest differences', 'What it is', 'Transactions', 'Liquidators', 'Kept profit that depends on it'], by.slice(0, 12).map((x) => [`${NAMES[x.chain]} \`${x.address}\``, standing(x), x.txs.toLocaleString('en-US'), x.liquidators, usd(x.usd)])), ''] : [])];
}
