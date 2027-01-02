// The verdict and the numbers of the report from the saved results. No network, so it gives the same answer every time.
//
//   node --max-old-space-size=6000 engine/newpools/report.js      # writes verdict.json and of STUDY.md the summary at the top and everything below the line "## Results"
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { CLASSES, counted, earlyStop, gate, isCalm, MIN_BOUND, OPEN, perMonth, three } from './calc.js';
import { CHAINS } from './chains.js';
import { REASONS } from './rules.js';
import { second, third } from './bounds.js';

const here = (f) => new URL(f, import.meta.url);
const json = (f) => (existsSync(here(f)) ? JSON.parse(readFileSync(here(f), 'utf8')) : null);
const gz = (f) => (existsSync(here(f)) ? JSON.parse(gunzipSync(readFileSync(here(f)))) : null);
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
/// Only bounds are ever over a million, and there the digits mean nothing.
export const usd = (x) => (x === null || x === undefined ? 'none' : !Number.isFinite(x) ? 'no limit' : x > 1_000_000 ? 'over $1 million' : `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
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
export function verdict(chains, { alone = false, bounds = null, rule = second } = {}) {
  const pools = chains.flatMap((c) => c.pools).map((p) => (alone && p.alone ? { ...p, ...p.alone } : p)).map((p) => (bounds?.[p.id] ? { ...p, bound: rule(p, bounds[p.id]) } : p));
  return { gate: gate(pools), both: aggregate(pools), chains: Object.fromEntries(chains.map((c) => [c.chain, aggregate(pools.filter((p) => p.chain === c.chain))])) };
}
/// Net profit of the calm pools, without the largest, when gas costs `times` as much or a part of the profit goes to somebody else.
export function sensitivity(pools, { gas = 1, share = 0, fee = 0 }) {
  return three(pools.filter((p) => p.calm && p.gross !== undefined).map((p) => ({ ts: p.ts, usd: (p.gross - gas * p.gasUsd - fee * sum(p.trades ?? [], (t) => t.inUsd)) * (1 - share) })));
}
/// The bounds as if every pool whose limit cannot be read because of a hook that changes the amounts had a bound of zero.
export const withoutHooks = (bounds) => Object.fromEntries(Object.entries(bounds).map(([k, v]) => [k, /changes the amounts/.test(v.holds?.why ?? '') ? { usd: 0 } : v]));
/// The gate for each chain alone, next to both together. rules: [name, options of verdict]. A chain without results is not in the table.
export function byChain(chains, rules) {
  const sets = [...chains.map((c) => [c.chain, [c]]), ...(chains.length > 1 ? [['both', chains]] : [])];
  return sets.flatMap(([k, list]) => rules.map(([name, o]) => ({ chain: k, name, ...verdict(list, o).gate })));
}
const MARK = '## Results';
const short = (x) => `\`${x.slice(0, 10)}\``;
const money = (o) => [o.events, usd(o.net), usd(o.largest), usd(o.rest)];
const NAMES = { base: CHAINS.base.name, robinhood: CHAINS.robinhood.name, both: 'Both chains' };
/// The pools with the most profit at F + L, and what each of them pays at F and at F + 2L. null when the pool was not simulated there.
export function best(chains, points, n = 20) {
  const at = (p, k) => { const x = points[`${p.chain}-${k}`]?.get(p.id); return !x || x.cls === 'NOT CHECKED' ? null : counted(x); };
  return chains.flatMap((c) => c.pools).filter((p) => p.cls === 'PROFITABLE').sort((x, y) => y.net - x.net || (x.id < y.id ? -1 : 1)).slice(0, n).map((p) => ({ ...p, before: at(p, '0'), after: at(p, '2L') }));
}
function write() {
  const have = ['robinhood', 'base'].filter((c) => existsSync(here(`results-${c}.json.gz`))), chains = have.map((c) => gz(`results-${c}.json.gz`));
  const points = Object.fromEntries(have.flatMap((c) => ['0', '2L'].map((k) => [`${c}-${k}`, gz(`results-${c}-${k}.json.gz`)]).filter(([, b]) => b).map(([k, b]) => [k, new Map(b.pools.map((p) => [p.id, p]))])));
  const census = json('census.json'), v = verdict(chains), w = verdict(chains, { alone: true }), B = Object.fromEntries(have.map((c) => [c, json(`bounds-${c}.json`)]).filter(([, b]) => b)), tighter = Object.keys(B).length ? Object.assign({}, ...Object.values(B).map((b) => b.pools)) : null, u = tighter ? verdict(chains, { bounds: tighter }) : null, h = tighter ? verdict(chains, { bounds: tighter, rule: third }) : null, zero = tighter ? verdict(chains, { bounds: withoutHooks(tighter), rule: third }) : null, all = chains.flatMap((c) => c.pools), done = have.length === 2;
  // The bounds are found by the pool ID alone, so none may belong to an ID that is on both chains.
  const seen = new Set(), both = new Set(); for (const p of all) (seen.has(p.id) ? both : seen).add(p.id);
  for (const id of both) if (tighter?.[id]) throw new Error(`${id}: a bound for a pool ID that is on both chains`);
  const word = (x) => (done ? x : `${x}, preliminary: only ${have.map((c) => NAMES[c]).join(' and ')}`), say = word(v.gate.verdict);
  const open = all.filter((p) => p.calm && OPEN.includes(p.cls) && (p.bound === null || p.bound >= MIN_BOUND));
  const inputs = Object.fromEntries(have.map((c) => [`results-${c}.json.gz`, createHash('sha256').update(gunzipSync(readFileSync(here(`results-${c}.json.gz`)))).digest('hex')]));
  const parts = [['both', v.both], ...have.map((c) => [c, v.chains[c]])], alone = [['both', w.both], ...have.map((c) => [c, w.chains[c]])];
  const whys = new Map(); for (const p of all.filter((x) => OPEN.includes(x.cls) || x.cls === 'DROPPED')) { const k = `${NAMES[p.chain]}|${p.cls}|${p.why}`, o = whys.get(k) ?? { n: 0, calm: 0, none: 0, five: 0 }; o.n++; if (p.calm) o.calm++; if (p.bound === null) o.none++; else if (p.bound >= MIN_BOUND) o.five++; whys.set(k, o); }
  const moment = (k) => have.filter((c) => points[`${c}-${k}`]).map((c) => { const l = [...points[`${c}-${k}`].values()], a = aggregate(l); return [NAMES[c], k === '0' ? 'F' : 'F + 2L', c === 'robinhood' ? 'the zero address (old)' : 'the ordinary sender', l.filter((p) => p.cls !== 'NOT CHECKED').length, chains.find((x) => x.chain === c).pools.filter((p) => (p.bound === null || p.bound >= MIN_BOUND) && (points[`${c}-${k}`].get(p.id)?.cls ?? 'NOT CHECKED') === 'NOT CHECKED').length, ...money(a)]; });
  const sens = [['as measured', {}], ['gas costs twice as much', { gas: 2 }], ['gas costs ten times as much', { gas: 10 }], ['the loan costs 0.05 percent', { fee: 0.0005 }], ['half of the profit goes to somebody else', { share: 0.5 }], ['90 percent of the profit goes to somebody else', { share: 0.9 }]];
  const W = json('winners.json') ?? {}, firsts = have.filter((c) => W[c]), far = ['same transaction', 'same block', 'up to F + L', 'later', 'none seen'], hooks = have.map((c) => [c, json(`hooks-${c}.json`)]).filter(([, x]) => x), tries = have.map((c) => [c, json(`passing-${c}.json`)]).filter(([, x]) => x), R = json('real.json') ?? {}, reals = have.filter((c) => R[c]);
  const split = byChain(chains, [['the first one', {}], ...(tighter ? [['the tighter one, an endless older pool', { bounds: tighter }], ['also the limit on what the pools hold', { bounds: tighter, rule: third }]] : [])]), SAY = { pays: 'passes, and a round trip pays before gas', passes: 'passes, no round trip pays', empty: 'the new pool sells nothing in this direction', allowed: 'only allowed addresses pass', unclear: 'not clear who can pass' };
  const first20 = best(chains, points), again = json('best20.json'), twice = (p, k) => { const x = again?.chains[p.chain]?.[p.id]?.[k]; if (!x) throw new Error(`${p.id}: not in best20.json`); return usd(counted(x)); };
  for (const c of firsts) if (sum(Object.values(W[c].profitable), (x) => x) !== chains.find((x) => x.chain === c).pools.filter((p) => p.cls === 'PROFITABLE').length) throw new Error(`winners.json has other PROFITABLE pools than results-${c}.json.gz`);
  const inF = (R.robinhood?.trips ?? []).filter((t) => t.counted && t.after === 0);
  const who = json('who.json'), g = who?.groups, top = who?.launch ?? [];
  const text = [
    MARK, '', `Written by \`node engine/newpools/report.js\` from the saved results. No number below is typed by hand.`, '',
    `**Verdict: ${say}.** In the calm period, without the largest event: ${usd(v.gate.now.a)} a month, ${usd(v.gate.now.b)} in November, ${usd(v.gate.now.c)} in December. The bar is $300 for each of the three.`, '',
    `${open.length} calm pools are open with a bound of $5 or more, or without one (${open.filter((p) => p.bound === null).length} without). If every open and dropped pool had earned its full bound, the three numbers would be ${usd(v.gate.best.a)}, ${usd(v.gate.best.b)} and ${usd(v.gate.best.c)}. That is no profit, only what cannot be ruled out.`, '',
    ...(u ? ['### The verdict with all three bounds', '', 'The second and the third bound were added after the preliminary result was known, the third one also after the result of the second. The gate, the classes and the profits are the same in all rows.', '',
      table(['Bound of the open pools', 'Verdict', 'open pools at $5 or more, or without a bound', 'a month if all open pools paid their bound', 'November', 'December'], [['the first one', word(v.gate.verdict), int(v.gate.open.length), usd(v.gate.best.a), usd(v.gate.best.b), usd(v.gate.best.c)], ['the tighter one, an endless older pool', word(u.gate.verdict), int(u.gate.open.length), usd(u.gate.best.a), usd(u.gate.best.b), usd(u.gate.best.c)], ['also the limit on what the pools hold', word(h.gate.verdict), int(h.gate.open.length), usd(h.gate.best.a), usd(h.gate.best.b), usd(h.gate.best.c)]]), '',
      `A hook that changes the amounts of a swap has no limit here, because one of them pays with money from another place. To see what this choice does: if every pool with such a hook counted as zero, the verdict with the third bound would be ${zero.gate.verdict}, with ${usd(zero.gate.best.a)} a month, ${usd(zero.gate.best.b)} in November and ${usd(zero.gate.best.c)} in December.`, '',
      ...Object.entries(B).map(([c, b]) => `${NAMES[c]}: ${int(b.unknown)} unknown pools, ${int(b.tighter)} of them with a tighter bound, the others keep the first one. Test on the ${int(b.testOnPoolsThatPay.pools)} pools that pay: ${b.testOnPoolsThatPay.below.length} have a tighter bound under their profit before gas, for ${b.testOnPoolsThatPay.notRead} a price cannot be read, and the smallest bound is ${b.testOnPoolsThatPay.smallestRatio?.toFixed(3)} times the profit. The limit on what the pools hold could be read for ${int(b.limited)} of the unknown pools. Of the pools that pay, ${b.testOnPoolsThatPay.holds.below.length} have a limit under their profit before gas, for ${b.testOnPoolsThatPay.holds.notRead} it cannot be read, and the smallest limit is ${b.testOnPoolsThatPay.holds.smallestRatio?.toFixed(3)} times the profit.`), ''] : []),
    '### The verdict of each chain', '', 'The same gate, for the pools of one chain alone. Only the gate over both chains decides. The others are information.', '',
    table(['Chain', 'Bound of the open pools', 'Verdict', 'a month', 'November', 'December', 'open pools at $5 or more, or without a bound', 'a month if all open pools paid their bound'], split.map((x) => [NAMES[x.chain], x.name, x.verdict, usd(x.now.a), usd(x.now.b), usd(x.now.c), int(x.open.length), usd(x.best.a)])), '',
    ...(done ? [] : ['Base is not measured yet, so there is no verdict for Base and none for both chains together.', '']),
    'The simulated profits are an upper limit for a trade at the end of block F + L, because nobody bids against us there. Gaps before or after that block are not counted, and some of them were larger.', '',
    '### All events of the window', '',
    table(['Chain', 'Initialize events', 'pool IDs', 'twice', 'holes', 'eligible', ...Object.keys(REASONS).map((k) => REASONS[k])], Object.entries(census).map(([c, x]) => [NAMES[c], int(x.events), int(x.poolIds), x.twice, x.holes.length, int(x.reasons.candidate ?? 0), ...Object.keys(REASONS).map((k) => int(x.reasons[k] ?? 0))])), '',
    '### Classes at F + L, with the rule on shared pools', '',
    table(['Class', ...parts.map(([k]) => NAMES[k])], [...CLASSES.map((c) => [c, ...parts.map(([, x]) => int(x.classes[c]))]), ['all', ...parts.map(([, x]) => int(x.pools))]]), '',
    '### Net profit at F + L', '',
    table(['', 'events', 'net', 'largest', 'without the largest', 'November', 'December'], [...parts.map(([k, x]) => [NAMES[k], ...money(x), usd(x.november), usd(x.december)]), ...alone.map(([k, x]) => [`${NAMES[k]}, without the rule on shared pools`, ...money(x), usd(x.november), usd(x.december)])]), '',
    'The calm period, without December 3, 4 and 5. November and December are here without the largest event, and not scaled.', '',
    table(['', 'events', 'net', 'largest', 'without the largest', 'a month', 'November', 'December'], parts.map(([k, x]) => [NAMES[k], ...money(x.calm), usd(x.calm.perMonth), usd(x.calm.november), usd(x.calm.december)])), '',
    '### The 20 pools with the most profit', '', '\\* Simulated again on 2027-01-02 from the ordinary sender, each pool alone. $0.00 means that no round trip pays there.', '',
    ...first20.filter((p) => p.chain === 'base' && p.id.startsWith('0xf1aabdc9')).map((p) => `\`${p.id.slice(0, 10)}\` shows ${twice(p, '2L')} at F + 2L because somebody bought its token in the older pool \`0xb0a65b3a\` in that same block, which raised the price there, and the gate does not count this because it only uses the state at the end of block F + L.\n`),
    table(['Pool', 'Chain', 'First liquidity (UTC)', 'Transaction', 'F', 'F + L', 'F + 2L', 'goes in', 'older pool'], first20.map((p) => [short(p.id), NAMES[p.chain], new Date(p.ts * 1000).toISOString().slice(0, 16).replace('T', ' '), short(p.tx), `${twice(p, '0')} *`, usd(p.net), `${twice(p, '2L')} *`, usd(sum(p.trades ?? [], (t) => t.inUsd)), [...new Set((p.trades ?? []).map((t) => short(t.old)))].join(' ')])), '',
    ...(moment('0').length + moment('2L').length ? ['### At F and at F + 2L', '', 'Only pools with a bound of $5 or more at F + L, or without one, are simulated there. Where the compute units were not enough for all of them, a random part was simulated, and the others are NOT CHECKED. The sums are only for the simulated ones. Nothing here counts in the gate.', '', 'On Robinhood Chain these runs were made before the sender was corrected. They were sent from the zero address and can show too much profit. Only the 20 pools in the table above were simulated again.', '', table(['Chain', 'State', 'sent from', 'simulated', 'not checked', 'events', 'net', 'largest', 'without the largest'], [...moment('0'), ...moment('2L')]), ''] : []),
    '### Sensitivity, calm period without the largest event', '',
    table(['', 'a month', 'November', 'December'], sens.map(([name, o]) => { const t = sensitivity(all, o); return [name, usd(t.a), usd(t.b), usd(t.c)]; })), '',
    ...(firsts.length ? ['### Who traded first', '', 'Information only, it changes no class. When the first swap in a new pool came, counted from its first liquidity.', '',
      table(['Chain', 'Pools', ...far], firsts.flatMap((c) => [[NAMES[c], 'all candidates', ...far.map((k) => int(W[c].candidates[k] ?? 0))], [NAMES[c], 'PROFITABLE', ...far.map((k) => int(W[c].profitable[k] ?? 0))]])), '',
      ...firsts.map((c) => `${NAMES[c]}: of ${int(W[c].read)} pools that pay, the transaction of the first swap was read. ${int(W[c].alsoTradedAnOlderPool)} of these transactions also traded an older pool of the same token, and ${int(W[c].paidAboveTheBaseFee)} paid more than the base fee. They come from ${int(W[c].senders)} senders. In ${int(W[c].profitable['none seen'] ?? 0)} of the PROFITABLE pools no swap was seen. A payment to whoever makes the block inside a transaction is not visible here, so none is claimed.`), ''] : []),
    ...(hooks.length ? ['### Hooks that refuse a swap', '', table(['Chain', 'older pools with a hook that acts on swaps', 'refuse us', 'of them with a real swap', 'new pools left open', 'NOT PROFITABLE with a swap of $5 that failed', 'of them a hook', 'out of gas', 'emptied'], hooks.map(([c, x]) => [NAMES[c], ...[x.olderPoolsWithAHook, x.olderPoolsThatRefuse, x.ofThemWithARealSwap, x.newPools, x.notProfitableWithAFailedSwap.pools, x.notProfitableWithAFailedSwap.hook, x.notProfitableWithAFailedSwap.gas, x.notProfitableWithAFailedSwap.emptied].map(int)])), ''] : []),
    ...tries.flatMap(([c, x]) => { const all = Object.values(x.pools), cls = new Map(chains.find((y) => y.chain === c).pools.map((p) => [p.id, p])), now = {}; for (const [id, p] of Object.entries(x.pools)) { const k = `${p.say}|${cls.get(id).cls}`; now[k] = (now[k] ?? 0) + 1; }
      return [`### Can anybody pass the hooks on ${NAMES[c]}?`, '', `One attempt for ${int(all.length)} pools that were open because of such a hook, with the list of pools from before the sender was corrected (an ordinary address sent the swaps of this attempt) and with ${int(x.cu)} CU. Every refused swap was made again as part of a whole round trip, from an ordinary address, straight and through the two public routers. What each answer means is in the amendment above.`, '',
        table(['Answer for the pool', 'class now', 'pools'], Object.entries(now).sort((a, b) => b[1] - a[1]).map(([k, n]) => [...k.split('|').map((y, i) => (i ? y : { answered: 'every refused swap has an answer', allowed: SAY.allowed, unclear: SAY.unclear }[y])), int(n)])), '',
        table(['Answer for the swap', 'first error', 'last error or the way through', 'swaps', 'new pools', 'hooks'], Object.entries(x.groups).filter(([, g]) => g.pools >= 5).map(([k, g]) => { const [a, b, d] = k.split('|'); return [SAY[a], `\`${b}\``, d === '0x' ? (a === 'allowed' ? 'an empty error of the wallet that gets a fee' : 'an empty error') : d, int(g.swaps), int(g.pools), int(g.hooks)]; })), '', 'Groups of fewer than 5 pools are only in the file.', '']; }),
    ...(reals.length ? ['### What really happened between F and F + 2L', '', 'Information only, it changes no class. Real transactions that traded a new pool and an older pool of the same token in these blocks. A round trip bought in one and sold in the other, and paid in no currency on balance. The profit is after gas, and before what a hook or a token keeps.', '',
      table(['Chain', 'new pools with a swap', 'transactions', 'round trips', 'new pools with one', 'senders', 'with a profit', 'net profit', 'largest', 'calm, a month', 'calm, a month, without the largest'], reals.map((c) => [NAMES[c], ...[R[c].poolsWithASwap, R[c].transactions, R[c].roundTrips, R[c].pools, R[c].senders, R[c].withProfit].map(int), usd(R[c].netUsd), usd(R[c].largestUsd), usd(R[c].perMonthUsd), usd(R[c].perMonthWithoutTheLargestUsd)])), '',
      ...(R.base ? [] : ['Real round trips on Base were NOT CHECKED.', '']),
      table(['Chain', 'Block of the trade', 'round trips', 'net profit', 'the ten largest of them'], reals.flatMap((c) => R[c].when.map((w) => [NAMES[c], w.name, int(w.trips), usd(w.netUsd), usd(w.tenLargest)]))), '',
      'This is what all traders together earned, not what one newcomer would get. The trades in block F came in the same block as the first liquidity, a few places behind it. The study looks at the end of a block, so it sees what these trades left over.', '',
      ...reals.map((c) => `${NAMES[c]}, all transactions by kind: ${Object.entries(R[c].kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${int(n)}`).join(', ')}. The round trips went through ${int(R[c].contracts)} contracts.`), ''] : []),
    ...(top.length ? ['### The ten largest real round trips in block F on Robinhood Chain', '', 'Is the trader linked to who made the pool or added its first liquidity? Looked at: the same sender, the same contract, and ETH or tokens that went directly from one side to the other in the whole history up to the end of the window. "Places behind" counts transactions after the one with the first liquidity in the same block.', '',
      table(['Pool', 'Trade', 'net profit', 'places behind', 'trader', 'contract', 'first liquidity from', 'link'], top.map((x) => [short(x.pool), short(x.tx), usd(x.netUsd), x.placesBehind, short(x.trader), short(x.contract), short(x.liquidity.from), x.says])), '',
      `"No link found" only means that none of these three was seen. Money that went through another address or an exchange would not be seen. ${top.filter((x) => x.contract === top[0].contract).length} of the ten largest trades in block F went through the same contract, \`${short(top[0].contract).slice(1, -1)}\`. They made ${usd(sum(top.filter((x) => x.contract === top[0].contract), (x) => x.netUsd))}, ${Math.round(100 * sum(top.filter((x) => x.contract === top[0].contract), (x) => x.netUsd) / sum(inF, (t) => t.netUsd))}% of the profit in that block. ${int(top[0].sendersOfThatContract)} senders used this contract in all round trips. The first liquidity of the ten pools came from ${new Set(top.map((x) => x.liquidity.from)).size} addresses.`, ''] : []),
    ...(g ? ['### How many operators are behind the real round trips?', '', `From saved receipts only. There are ${int(g.senders)} senders and ${int(g.contracts)} contracts. An address is not a person, so this counts groups of addresses and not people.`, '',
      table(['What belongs together', 'groups', 'round trips in the five largest'], [['nothing: every sender alone', int(g.senders), ''], ['senders with the same receiver of the profit, and a sender that is a receiver', int(g.groups.senderAndReceiver.groups), g.groups.senderAndReceiver.largest.map(int).join(', ')], ['also everybody who used the same contract', int(g.groups.all.groups), g.groups.all.largest.map(int).join(', ')]]), '',
      `The receiver shows in ${int(g.receiverSeen)} of ${int(g.roundTrips)} round trips, and these have only ${int(g.receivers)} different receivers. One of them got the profit of ${int(g.groups.receiver.largest[0])} round trips. In the other ${int(g.roundTrips - g.receiverSeen)} no single receiver of at least half of the profit shows, for example because it was paid in ETH itself, which leaves no event. So the real number of operators can be lower. It can also be higher, because a contract or a receiver can serve many people. ${int(g.contractsWithSeveralSenders)} contracts had more than one sender.`, '',
      'Whether contracts have the same code is NOT CHECKED: the code of these contracts was not saved.', ''] : []),
    '### Open and dropped pools by cause', '',
    table(['Chain', 'Class', 'Cause', 'pools', 'calm', 'bound of $5 or more', 'without a bound'], [...whys].sort((x, y) => y[1].n - x[1].n).map(([k, o]) => [...k.split('|'), int(o.n), int(o.calm), int(o.five), int(o.none)])), '',
    `Every pool with its class, bound and cause is in ${have.map((c) => `\`results-${c}.json.gz\``).join(' and ')}.`, '',
  ].join('\n');
  // The top of the study: the summary and the scope, with the same numbers as below.
  const events = sum(Object.values(census), (x) => x.events), hooked = (c) => census[c].reasons.hooks, r = R.robinhood;
  const head = ['# New V4 pools on Base and Robinhood Chain', '', '## Summary', '',
    '**Question.** Can a newcomer without money earn from price gaps between new Uniswap V4 pools and older pools, in one transaction?', '',
    `**Scope.** ${int(all.length)} of ${int(events)} pools made in 60 days. Pools with their own hook are not in it.`, '',
    `**Result.** ${say}. Simulated profit in a calm month, without the largest event: ${usd(v.gate.now.a)}. The bar is $300.`, '',
    `**Why not NO-GO?** ${int(open.length)} pools stay open. Mostly a hook of an older pool refuses us, so nobody knows what they would pay.`, '',
    '**What real traders earned on Robinhood Chain,** all of them together, in 60 days. Base was NOT CHECKED.', '',
    table(['Block', 'Round trips', 'Profit'], r.when.map((w) => [w.name, int(w.trips), usd(w.netUsd)])), '',
    'F is the block of the first liquidity. We simulate the end of block F + L, so most of this money is gone before our model starts.', '',
    '## Scope', '',
    `The window has ${int(events)} new pools. ${int(hooked('robinhood') + hooked('base'))} of them have their own hook and were not studied: ${int(hooked('robinhood'))} on Robinhood Chain and ${int(hooked('base'))} on Base. ${int(events - hooked('robinhood') - hooked('base') - all.length)} more were left out for other reasons, which are in the table of all events under Results. ${int(all.length)} were studied. **The verdict is only for those.** It says nothing about new pools with a hook.`, '', ''].join('\n');
  const FILE = here('STUDY.md'), file = readFileSync(FILE, 'utf8'), old = head + file.slice(file.indexOf('The question: can a newcomer')), cut = old.indexOf(`\n${MARK}\n`);
  if (!file.includes('The question: can a newcomer')) throw new Error('STUDY.md has another start');
  writeFileSync(FILE, `${(cut < 0 ? old : old.slice(0, cut + 1)).trimEnd()}\n\n${text}`);
  writeFileSync(here('verdict.json'), `${JSON.stringify({ verdict: v.gate.verdict, verdictWithTheTighterBound: u?.gate.verdict ?? null, verdictWithTheLimitOnWhatThePoolsHold: h?.gate.verdict ?? null, ifAllOpenPoolsPaidTheThirdBound: h ? Object.fromEntries(Object.entries(h.gate.best).map(([k, x]) => [k, Number.isFinite(x) ? x : 'no limit'])) : null, complete: done, eachChain: split.map((x) => ({ chain: x.chain, bound: x.name, verdict: x.verdict, now: x.now, open: x.open.length })), now: v.gate.now, ifAllOpenPoolsPaidTheirBound: Object.fromEntries(Object.entries(v.gate.best).map(([k, x]) => [k, Number.isFinite(x) ? x : 'no limit'])), openPools: open.length, earlyStop: earlyStop(all), both: v.both, chains: v.chains, withoutTheSharedRule: { verdict: w.gate.verdict, both: w.both }, inputs }, null, 1)}\n`);
  console.log(`${say}, with the tighter bound ${u?.gate.verdict}, with the limit on what the pools hold ${h?.gate.verdict}\n${JSON.stringify(v.gate.now)}\nopen ${open.length}, without a bound ${v.gate.unbounded.length}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) write();
