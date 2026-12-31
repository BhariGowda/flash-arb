// Kept profit as a range, where nobody can tell whose wallet an address is that several liquidators pay into. No I/O.
import { pct, table, usd } from './report.js';

/// The ways of counting that make up the two ends. Known vaults, routers and fee contracts are never the winner's in any of them.
/// The published number is not one of them, it is only shown next to the range.
const ENDS = ['shared', 'both', 'known', 'knownTokens'];
const of = (fixes, chain, list = ENDS) => (fixes?.runs ?? []).filter((r) => r.chain === chain && list.includes(r.v));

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

export const WHY = 'It is a range because several liquidators pay into the same address and nobody can tell whether it is the wallet of one owner: the low end leaves every such address out, the high end leaves out only the known vaults, routers and fee contracts.';

/// Ranges in the form the tables of one chain use: all 60 days and the calm period.
export function rangesOf(fixes, chain) {
  if (!of(fixes, chain).length) return undefined;
  const r = (f) => range(fixes, chain, f);
  return {
    all: { kept: r((x) => x.kept60), top3: r((x) => x.share60), biggest: r((x) => x.biggest?.kept60) },
    calm: { kept: r((x) => x.keptCalm), top3: r((x) => x.shareCalm), biggest: r((x) => x.biggest?.keptCalm) },
  };
}

/// Does the verdict, and every condition, come out the same at both ends as published?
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

const NAMES = { base: 'Base', robinhood: 'Robinhood Chain' };
/// The section of the Base and Robinhood Chain study.
export function rangeSection(fixes) {
  const chains = ['robinhood', 'base'].filter((c) => of(fixes, c).length);
  if (!chains.length) return [];
  const was = (c, f) => f(of(fixes, c, ['none'])[0]);
  const rows = chains.flatMap((c) => {
    const row = (t, f, show, show2) => { const r = range(fixes, c, f); return r ? [[`${NAMES[c]}, ${t}`, show(was(c, f)), show2(r)]] : []; };
    return [...row('kept, 60 days', (x) => x.kept60, usd, usdRange), ...row('kept, calm', (x) => x.keptCalm, usd, usdRange), ...row('top 3 of the kept profit, 60 days', (x) => x.share60, pct, pctRange), ...row('top 3 of the kept profit, calm', (x) => x.shareCalm, pct, pctRange),
      ...row('`0x9cBb` kept, 60 days', (x) => x.biggest?.kept60, usd, usdRange), ...row('`0x9cBb` kept, calm', (x) => x.biggest?.keptCalm, usd, usdRange), ...row('newcomers, median a month, calm', (x) => x.median, usd, usdRange), ...row('newcomers, top 25% starts at, calm', (x) => x.p75, usd, usdRange)];
  });
  const say = chains.map((c) => {
    const e = bothEnds(fixes, c);
    const n = e.flips.filter(Boolean).length;
    return `${NAMES[c]}: ${e.same ? `${e.go ? 'GO' : 'NO-GO'} at both ends` : '**the verdict changes inside the range, so it is not settled**'}${n ? `, but ${n} of ${e.flips.length} conditions ${n > 1 ? 'change' : 'changes'}` : ', and every condition comes out the same'}.`;
  }).join(' ');
  const by = fixes.addresses.filter((x) => chains.includes(x.chain));
  return ['## Kept profit is a range', '', `${WHY} Both ends also cover the count that prices every token a winner received and calls the profit unknown when one has no price, so the high end can be a little above the number published first. One number instead of a range means that nothing depends on it.`, '',
    table(['', 'First published', 'Range'], rows), '', `**The verdicts at both ends.** ${say}`, '',
    'Tables that list single liquidators, newcomers or events show the first published count, in which every address that only receives belongs to the winner.', '',
    ...(by.length ? [table(['Shared addresses behind the largest differences', 'What it is', 'Transactions', 'Liquidators', 'Kept profit that depends on it'], by.slice(0, 12).map((x) => [`${NAMES[x.chain]} \`${x.address}\``, `${x.kind}${x.known ? ', not the winner\'s' : ', unclear'}`, x.txs.toLocaleString('en-US'), x.liquidators, usd(x.usd)])), ''] : [])];
}
