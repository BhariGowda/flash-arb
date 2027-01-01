// Writes STUDY.md and verdict.json. Every number comes from the saved results, and nothing here asks a node.
//   node --max-old-space-size=6000 engine/unwind/study.js
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { A, events } from './events.js';
import { CLASSES, DAYS, GATE, numbers, reconcile, verdict } from './gate.js';
import { idOf, loadMain } from './inputs.js';
import { viem } from './rpc.js';
import { ethUsd, study } from './payments.js';

const here = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const [inputs, ceiling, exits, winners, results, checks, now, cu, estimate] = ['inputs.json', 'ceiling.json', 'exits.json', 'winners.json', 'events.json', 'checks.json', 'now.json', 'cu.json', 'estimate.json'].map(here);
const symbols = ['stUSDS', 'ynETHx', 'ROY-ST-apyUSD'];
const C = results.collaterals;
const L = GATE.waitBlocks.Ethereum;

const n = (x) => Math.round(x).toLocaleString('en-US');
const usd = (x) => `${x < 0 ? '-' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fix = (x, d = 4) => Number(x).toLocaleString('en-US', { maximumFractionDigits: d });
const e18 = (v, d = 18) => Number(viem.formatUnits(BigInt(v ?? 0), d));
/// An amount of WETH, in words when it is too small to matter.
const weth = (x, before = '') => (x === 0 ? '0 WETH' : x < 1e-6 ? 'almost nothing' : `${before}${fix(x, 6)} WETH`);
const pct = (x, d = 1) => `${(100 * x).toFixed(d)}%`;
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const textTable = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const count = (l, f) => l.filter(f).length;
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
const range = (l, f = fix) => { const v = [...l].sort((a, b) => a - b); return v[0] === v.at(-1) ? f(v[0]) : `${f(v[0])} to ${f(v.at(-1))}`; };
const short = (id) => id.slice(9, 19);
const plural = (k, one, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`;

// The verdicts, by code, from the classes of the events.
const judged = Object.fromEntries(symbols.map((s) => [s, verdict(C[s].events)]));
const variant = (s, which) => C[s].events.map((e) => ({ id: e.id, time: e.time, class: e[which].class, netUsd: e[which].netUsd }));
const show = {
  'without the best remaining minute': (s) => numbers(C[s].events, { alsoBestMinute: true }),
  'with L plus 1, before the winner': (s) => numbers(variant(s, 'oneBlockEarlier')),
  'without merging': (s) => numbers(variant(s, 'withoutMerging')),
  'with the crash, 60 days': (s) => numbers([...C[s].events, ...C[s].crash], { days: DAYS.all }),
};

// Every event of the input in one class.
const rows = loadMain();
const classOf = new Map(symbols.flatMap((s) => C[s].events.map((e) => [e.id, e.class])));
const open = new Set(ceiling.openEvents);
const r = reconcile(rows, (row) => classOf.get(idOf(row)) ?? (open.has(idOf(row)) ? 'NOT CHECKED' : 'collateral dropped in Stage 1'));
const saved = { gate: GATE, collaterals: Object.fromEntries(symbols.map((s) => [s, { ...judged[s], notDeciding: Object.fromEntries(Object.entries(show).map(([k, f]) => [k, f(s)])) }])), reconciliation: r };
writeFileSync(new URL('verdict.json', import.meta.url), `${JSON.stringify(saved, null, 1)}\n`);

// What the winners did.
const list = await events();
const byId = new Map(list.map((e) => [e.id, e]));
const KNOWN = { [A.USDC]: ['USDC', 6, () => 1], [A.USDT]: ['USDT', 6, () => 1], [A.USDS]: ['USDS', 18, () => 1], [A.WETH]: ['WETH', 18, (e) => ethUsd(e.time)] };
const ZERO = '0x0000000000000000000000000000000000000000';
const PLACES = { '0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb': 'put into Morpho as collateral', '0x38b0c12ab81976e9417d4ebfe2a34db6df22e6ad': 'put into Morpho as collateral, with a loan against it', '0x63da1229be88fb4d20210147954a1a3e05f2581b': 'a redemption with a delay was requested' };
const did = (s) => {
  const l = winners.events.filter((w) => byId.get(w.id).collateral.symbol === s);
  const kind = (w) => (w.kept.length ? 'kept' : BigInt(w.resupplied) > 0n ? 'lent' : 'sold');
  return Object.fromEntries(['sold', 'lent', 'kept'].map((k) => { const m = l.filter((w) => kind(w) === k).map((w) => byId.get(w.id)); return [k, { events: m.length, tokens: sum(m, (e) => e18(e.seized)) }]; }));
};
/// What the tokens of one holder brought, as far as it can be traced.
function fate(f, later = false) {
  const e = byId.get(winners.events.find((w) => f.txs.includes(byId.get(w.id).tx))?.id) ?? list.filter((x) => x.collateral.symbol === f.symbol && x.block <= f.first).at(-1);
  const got = {}, notes = new Set();
  let brought = 0, soldTokens = 0, lastSale = 0;
  for (const m of f.moves) for (const t of m.transactions) {
    const place = t.counterparties.map((c) => PLACES[c]).find(Boolean);
    if (place) { notes.add(place); continue; }
    const back = Object.entries(t.net).filter(([k, v]) => k.startsWith('holder ') && BigInt(v) > 0n && KNOWN[k.slice(7)]);
    if (back.length) { for (const [k, v] of back) { const [name, d, price] = KNOWN[k.slice(7)]; got[name] = (got[name] ?? 0) + e18(v, d); brought += e18(v, d) * price(e); } soldTokens += e18(-BigInt(t.net[`holder ${f.token.toLowerCase()}`] ?? 0)); lastSale = m.block; if (t.counterparties.includes(ZERO)) notes.add('redeemed at the vault'); continue; }
    const known = winners.followed.find((x) => x.symbol === f.symbol && x.holder !== f.holder && t.counterparties.includes(x.holder));
    if (known) { notes.add(`passed on to ${known.holder.slice(0, 10)}, which is in the first table`); continue; }
    const next = later ? null : winners.passedOn.find((p) => p.from === f.holder && p.txs.includes(t.tx));
    notes.add(next ? `passed on to ${next.holder.slice(0, 10)}` : 'left without a visible price, UNKNOWN');
  }
  // What was repaid for the part that this holder got, when a win was shared by several holders.
  const own = f.txs.map((tx) => { const l = list.filter((x) => x.tx === tx && x.collateral.symbol === f.symbol); const w = winners.events.find((x) => x.id === l[0]?.id); const mine = (w?.kept ?? []).filter(([a]) => a === f.holder).reduce((t, [, v]) => t + e18(v), 0); return l.length ? (sum(l, (x) => x.repaidUsd) * mine) / e18(w.seizedInTransaction) : 0; });
  const gone = sum(f.moves, (m) => e18(m.out));
  if (e18(f.balanceAtEnd) > 1e-6) notes.add(`${fix(e18(f.balanceAtEnd), 2)} still there at the end`);
  if (gone + e18(f.balanceAtEnd) > e18(f.got) * 1.0001) notes.add('it also got the same token from elsewhere, so this is not only the collateral');
  return { holder: f.holder, got: e18(f.got), repaidUsd: later ? null : sum(own, (x) => x), brought, soldTokens, sold: Object.entries(got).map(([k, v]) => `${fix(v, 2)} ${k}`).join(' and '), days: lastSale ? ((lastSale - f.first) * 12) / 86_400 : null, notes: [...notes].join('; ') };
}
const fates = winners.followed.filter((f) => e18(f.got) >= (f.symbol === 'ynETHx' ? 0.05 : 100)).map((f) => ({ symbol: f.symbol, ...fate(f) }));
const passed = winners.passedOn.map((f) => ({ symbol: f.symbol, from: f.from, ...fate(f, true) }));
const small = winners.followed.length - fates.length;

const at = (s, f) => exits.collaterals[s].readAtTheEndOfTheBlockBefore.map(f);
const gateOf = (e) => e.replays.find((b) => b.block === e.winnerBlock - L);
const reached = (e) => { const g = gateOf(e).A; return g.ok ? Number(g.got) / Number(g.liquidationRepaid) : g.got && g.need && Number(g.need) ? Number(g.got) / Number(g.need) : null; };
const paysBack = (e) => gateOf(e).A.ok;
const replays = sum(symbols, (s) => sum(C[s].events, (e) => e.replays.length));

const out = [];
const p = (...x) => out.push(...x, '');
const verdicts = symbols.map((s) => judged[s].verdict);
p('# Would an atomic unwind of hard-to-sell collateral have paid?');
p(`**${verdicts.every((v) => v === 'NO-GO') ? 'No. All three collaterals are NO-GO.' : symbols.map((s) => `${s}: ${judged[s].verdict}`).join(', ')}** This file is generated by \`engine/unwind/study.js\` from saved results. It is a data check. No adapter was built.`);
p(table(['Collateral', 'Verdict', 'a) month', 'b) November', 'c) December', 'Calm events', 'Path A repays', 'Profitable', 'Most in Stage 1, a month'], symbols.map((s) => { const v = judged[s], e = C[s].events; return [s, `**${v.verdict}**`, usd(v.a), usd(v.b), usd(v.c), n(e.length), n(count(e, paysBack)), n(count(e, (x) => x.class === 'profitable')), usd(ceiling.collaterals.find((c) => c.collateral === s).monthWithoutLargestUsd)]; })));
p(`Each of a, b and c has to be over $${GATE.usdAMonth}. "Path A repays" counts the events where the sale at the end of the block before the winner brought at least the repayment, before gas and before what the winner paid. The bonus in Stage 1 was real on paper, but the market price of these tokens was below the price that the oracle used, and the difference was larger than the bonus.`);
p(...symbols.map((s) => { const e = C[s].events; const v = e.map(reached).filter((x) => x !== null); return `- **${s}**: in ${n(count(e, paysBack))} of ${n(e.length)} events the sale covered the repayment. The best sale brought ${range(v, (x) => pct(x))} of it. ${judged[s].why.length ? `NO-GO because ${judged[s].why.join(', ')}.` : ''}`; }));

p('## Question');
p('The two liquidation studies left calm events without a quote: nobody had checked whether their collateral could be sold. Would a bot that liquidates, sells the collateral and repays in one transaction, without own capital, have earned money with them?');
p('## The gate');
p(`The gate was fixed before the work and lives in \`engine/unwind/gate.js\`. An event counts as profitable only if all four hold:`);
p('1. Path A succeeds: liquidation, unwind and repayment in one transaction, without a queue, waiting, own capital or changed state. What path B does never matters.',
  '2. Net profit is above zero after repayment, gas, fees, slippage and the builder payment that the real winner made. Without evidence for that payment the event is UNKNOWN.',
  `3. The trade with the amount that the winner seized is profitable on the state at the end of block W minus L. W is the block of the winner, L is ${GATE.waitBlocks.Ethereum} on Ethereum, ${GATE.waitBlocks.Base} on Base and ${GATE.waitBlocks['Robinhood Chain']} on Robinhood Chain. All events that got this far are on Ethereum.`,
  '4. It was simulated on real state. Collateral that was not sold is never profit.');
p(`Every other event adds $0. That includes losing trades, which nobody has to send. **The cost of failed attempts is therefore not in the result.** The single largest profitable event of the ${DAYS.calm} calm days is removed once, and a, b and c are calculated from what is left: a is the net profit divided by ${DAYS.calm} and multiplied by 30, b is calendar November and c is calendar December, both UTC and not scaled. GO needs a, b and c each over $${GATE.usdAMonth} and a class for every calm event.`);

p('## Input');
p(`\`data/liquidations.csv.gz\` has ${n(r.total)} liquidations on three chains from 2026-10-31 18:00 to 2026-12-30 18:00 UTC. The calm period leaves out December 3 to 5. Path, size, SHA-256, schema and totals of every file used are in \`engine/unwind/inputs.json\`. The totals reconcile with the published reports: ${inputs.reconciles ? 'yes' : 'NO'}. Nothing was missing and nothing was rebuilt.`);

p('## Stage 1: the ceiling, a filter only');
p(`The liquidation bonus before every cost, for calm events with a delay of at least one block and without a quote. It is an upper limit. It is not a profit and no evidence that the collateral could be sold.`);
p(table(['Collateral', 'Chain', 'Events', 'Bonus', 'Largest event', 'A month without the largest', 'Kept'], ceiling.collaterals.slice(0, 6).map((c) => [c.collateral, c.chain, n(c.events), usd(c.bonusUsd), usd(c.largestUsd), usd(c.monthWithoutLargestUsd), c.kept ? 'yes' : 'no'])));
p(`${n(ceiling.collaterals.length)} collaterals had such events. ${n(count(ceiling.collaterals, (c) => !c.kept))} of them, with ${n(sum(ceiling.collaterals.filter((c) => !c.kept), (c) => c.events))} events, were at or under $${GATE.usdAMonth} and were dropped. The table shows the six highest. Each dropped event and its reason is in \`engine/unwind/ceiling.json\`. The three expected values of about $8,700, $4,300 and $311 were matched.`);

p('## Stage 2: how could it be sold');
for (const s of symbols) {
  const x = exits.collaterals[s];
  p(`### ${s}`, `${x.what} ${x.price}`);
  p(textTable(['Way out', 'Counts', 'Why'], x.exits.map((w) => [w.way, w.counts ? 'yes' : 'no', w.note])));
  p(`On to the loan token: ${x.onward}.`);
  if (s === 'stUSDS') p(`At the end of the block before each of the ${n(at(s, (b) => b).length)} event blocks: the vault would have paid out at most ${fix(Math.max(...at(s, (b) => e18(b.redeemableUsds))), 4)} USDS, the Curve pool held ${range(at(s, (b) => e18(b.curveUsds)), n)} USDS against ${range(at(s, (b) => e18(b.curveStUsds)), n)} stUSDS, and the vault rate was ${range(at(s, (b) => e18(b.vaultRateUsds)))} USDS.`);
  if (s === 'ynETHx') p(`At the end of the block before each of the ${n(at(s, (b) => b).length)} event blocks: the vault would have paid out ${weth(Math.max(...at(s, (b) => e18(b.redeemableWeth))), 'at most ')}, the Curve pool held ${range(at(s, (b) => e18(b.curveWeth)), (v) => fix(v, 1))} WETH against ${range(at(s, (b) => e18(b.curveYnEthx)), (v) => fix(v, 1))} ynETHx, and the vault rate was ${range(at(s, (b) => e18(b.vaultRateWeth)))} WETH. The way from WETH to msETH was not the problem: 1 WETH gave ${range(at(s, (b) => e18(b.msEthFor1Weth)))} msETH and 50 WETH gave ${range(at(s, (b) => e18(b.msEthFor50Weth) / 50))} msETH each. The market counts 1 msETH as 1 ETH.`);
  if (s === 'ROY-ST-apyUSD') p(`At all ${n(at(s, (b) => b).length)} event blocks nobody without a role could redeem, and the public way had a delay of ${n(at(s, (b) => b.entryPoint.base.redemptionDelaySeconds)[0] / 3600)} hours. The pool with the 99% fee would have paid at most ${usd(Math.max(...at(s, (b) => e18(b.poolTakesAndPays[0][1], 6))))} for the amount of an event. It is a way out in one transaction, so this token went on to Stage 3 instead of being called a token without an exit.`);
}
p('**Where was looked:**', ...exits.scope.looked.map((x) => `- ${x}`));
p('**Limits of the search:**', ...exits.scope.limits.map((x) => `- ${x}.`));
p(exits.scope.meaning);

p('### What the real winners did');
p(table(['Collateral', 'Sold in the same transaction', 'Put back into Morpho as collateral', 'Kept, at least a part'], symbols.map((s) => { const d = did(s); const c = (x) => `${plural(x.events, 'event')}, ${fix(x.tokens, 2)} tokens`; return [s, c(d.sold), c(d.lent), c(d.kept)]; })));
p(`Winners who did not sell paid the repayment with their own money or with new debt. That is a different business and does not count here. Their tokens were followed for up to 30 days, or to block ${n(winners.followedBlocks?.last ?? 26_756_000)}:`);
p(textTable(['Token', 'Holder', 'Collateral kept', 'Repaid for it', 'Later sold for', 'Days to the last sale', 'What else'], fates.map((f) => [f.symbol, `\`${f.holder.slice(0, 10)}\``, fix(f.got, 2), usd(f.repaidUsd), f.sold ? `${f.sold} (${fix(f.soldTokens, 2)} tokens)` : 'nothing seen', f.days === null ? '' : fix(f.days, 1), f.notes])));
p('Tokens that were passed on to another wallet were followed one step further:');
p(textTable(['Token', 'Wallet', 'From', 'Got', 'Later sold for', 'Days', 'What else'], passed.map((f) => [f.symbol, `\`${f.holder.slice(0, 10)}\``, `\`${f.from.slice(0, 10)}\``, fix(f.got, 2), f.sold ? `${f.sold} (${fix(f.soldTokens, 2)} tokens)` : 'nothing seen', f.days === null ? '' : fix(f.days, 1), f.notes || 'UNKNOWN'])));
p(`${plural(small, 'holder')} with less than 0.05 ynETHx or 100 tokens of the others are only in \`engine/unwind/winners.json\`. Where nothing was sold for a visible price, what the tokens brought is UNKNOWN. None of this is atomic and none of it counts.`);

p('## Stage 3: the real events, simulated');
p(`All ${n(sum(symbols, (s) => C[s].events.length))} calm events were replayed, at ${n(replays)} pairs of event and block. A throwaway contract that starts without any token is created inside a read-only call on the real state at the end of a block. No balance, code, storage or time was changed.`);
p('- **Path A**, the only one that decides: Morpho sends the collateral, calls `onMorphoLiquidate`, the contract sells there, and Morpho then pulls the repayment. The source of Morpho shows that the collateral is sent before the repayment is pulled, so no flash loan is needed.',
  '- **Path B**, for comparison: the same inside a flash loan of Morpho, with both repayments recorded separately.');
const onlyB = sum(symbols, (s) => sum(C[s].events, (e) => count(e.replays, (b) => b.B.ok && !b.A.ok)));
const ab = (s, path) => { const l = C[s].events.map((e) => gateOf(e)[path]); return [n(count(l, (x) => x.ok)), n(count(l, (x) => x.ok && x.netUsd > 0)), usd(sum(l.filter((x) => x.ok && x.netUsd > 0), (x) => x.netUsd)), range(l.map((x) => x.gas), n)]; };
p(table(['Collateral', 'Path', 'Events', 'Repays', 'Net above zero', 'Sum of those', 'Gas'], symbols.flatMap((s) => ['A', 'B'].map((x) => [s, x, n(C[s].events.length), ...ab(s, x)]))));
p(`This table is at the end of block W minus ${L}, for each event on its own and before merging. ${onlyB ? `In ${n(onlyB)} replays path B worked where path A failed. That changes nothing.` : `In none of the ${n(replays)} replays did path B work where path A failed.`} It needs more gas.`);
const ok = symbols.flatMap((s) => C[s].events.filter(paysBack).map((e) => [s, e]));
p('### Every event where path A repaid');
p(ok.length ? table(['Collateral', 'Winner', 'Time, UTC', 'Repaid', 'Left after repayment', 'Gas', 'Winner paid the builder', 'Winner\'s priority fee', 'Net', 'Class'], ok.map(([s, e]) => { const g = gateOf(e).A; return [s, `\`${short(e.id)}\``, e.time.slice(0, 16).replace('T', ' '), usd(e18(g.liquidationRepaid, e.loan === 'USDC' ? 6 : 18) * e.loanUsd), usd(g.leftUsd), usd(g.gasUsd), usd(e.payment.builderUsd), usd(e.payment.priorityFeeUsd), usd(g.netUsd), e.class]; })) : 'There was none.');
p('### Classes');
p(table(['Class', ...symbols], CLASSES.slice(5).map((c) => [c, ...symbols.map((s) => n(count(C[s].events, (e) => e.class === c)))])));
const why = new Map(); for (const s of symbols) for (const e of C[s].events) if (e.class === 'not profitable' || e.class === 'UNKNOWN') { const k = `${e.class}: ${e.reason.replace(/-?[\d.]+ dollars are/, 'nothing is')}`; why.set(k, (why.get(k) ?? 0) + 1); }
p('The reasons:', ...[...why].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `- ${n(v)} ${k}`));
p('### Timing');
const early = symbols.flatMap((s) => C[s].events.filter((e) => e.earliestProfitable).map((e) => [s, e]));
p(`Each event was replayed at the end of each of the 10 blocks before the winner, then at 20, 40, 80 and so on up to the first block at whose end the position could be liquidated. ${early.length ? `${plural(early.length, 'event')} had a profitable block:` : 'No event had a profitable block.'}`);
if (early.length) p(table(['Collateral', 'Winner', 'Earliest profitable block found', 'Blocks before the winner', 'First block where it could be liquidated, blocks before'], early.map(([s, e]) => [s, `\`${short(e.id)}\``, n(e.earliestProfitable.block), n(e.earliestProfitable.blocksBefore), n(e.winnerBlock - e.firstLiquidatableBlock)])));
p('The search goes back in doubling steps, so it can miss a short profitable window further back.');
p('### Smaller amounts');
const better = symbols.flatMap((s) => C[s].events.filter((e) => e.bestSize?.ok && e.bestSize.netUsd > 0).map((e) => [s, e]));
p(`The gate uses the amount that the winner seized. Separately, sixteenths of it and 1/32 down to 1/4096 were tried at the same block, with the full payment of the winner as the cost. ${better.length ? `${plural(better.length, 'event')} had a size with a net profit, together ${usd(sum(better, ([, e]) => e.bestSize.netUsd))} if each could be taken, without merging:` : 'No size had a net profit.'}`);
if (better.length) p(table(['Collateral', 'Winner', 'Share of the winner\'s amount', 'Net at the best size', 'Net at the full amount'], better.sort((a, b) => b[1].bestSize.netUsd - a[1].bestSize.netUsd).slice(0, 10).map(([s, e]) => { const g = gateOf(e).A; return [s, `\`${short(e.id)}\``, pct(e.bestSize.part ?? 1, 2), usd(e.bestSize.netUsd), g.ok ? usd(g.netUsd) : 'does not repay']; })), ...(better.length > 10 ? ['', `The ten best of ${n(better.length)} are shown.`] : []));
p('### Merging and competing events');
const again = sum(symbols, (s) => count(C[s].putBack, (x) => x.liquidatedLater.length));
const hidden = symbols.flatMap((s) => C[s].events.filter((e) => e.class === 'merged' && e.withoutMerging.class === 'profitable'));
const groups = symbols.flatMap((s) => C[s].groups.map((g) => [s, g]));
p('Events of one position are merged if, at the block before the first of them, the position could already be liquidated and already held everything that was seized up to the later event. One liquidator could have taken all of it at once. The largest seizure carries the result. This rule was fixed before the results were known. '+ (again ? `${n(again)} positions that winners had put seized collateral into were liquidated later in these events, see events.json.` : `Winners put seized collateral into ${n(sum(symbols, (s) => C[s].putBack.length))} positions, and none of those was liquidated later in these events, so there is no other reason to merge.`));
p(groups.length ? table(['Collateral', 'Position', 'Events in the group', 'Carries the result', 'Held then', 'Seized by all', 'Could be liquidated since block'], groups.map(([s, g]) => [s, `\`${g.evidence.borrower.slice(0, 10)}\``, n(g.members.length), `\`${short(g.canonical)}\``, fix(e18(g.evidence.collateralThen), 2), fix(e18(g.evidence.seizedByAll), 2), n(g.evidence.liquidatableSince)])) : 'No events were merged.');
if (hidden.length) p(`${plural(hidden.length, 'merged event')} would have been profitable alone, with ${hidden.map((e) => usd(e.withoutMerging.netUsd)).join(' and ')}. They add $0, because a larger event carries the result of their group and that one was not profitable. The variant without merging below counts them.`);
const drained = sum(symbols, (s) => count(C[s].events, (e) => /used up/.test(e.reason ?? '')));
const comp = symbols.flatMap((s) => C[s].competing.map((c) => [s, c]));
p(`${plural(comp.length, 'set')} of events of different positions were at most 10 blocks apart and used the same exit. They ran one after another on one evolving state, in time order, and each has its own result after the ones before it. ${n(sum(comp, ([, c]) => count(c.order, (x) => x.sent)))} of their trades would have been sent. ${drained ? `${plural(drained, 'event')} became UNKNOWN` : 'No event became UNKNOWN'} because our own sales had used up an exit.`);

p('## Numbers that do not decide');
p(table(['Collateral', 'Variant', 'a', 'b', 'c', 'Profitable events', 'Removed event'], symbols.flatMap((s) => [['the gate', judged[s]], ...Object.entries(show).map(([k, f]) => [k, f(s)])].map(([k, v]) => [s, k, usd(v.a), usd(v.b), usd(v.c), n(v.profitable), usd(v.removedUsd)]))));
p(`L plus 1 is the end of block W minus ${L + 1}. On Ethereum that is the first chance to land before the winner, because a trade on the state of block W minus 1 lands in the block of the winner itself. Without merging, the same collateral counts more than once, so that row is too high. For the crash, all ${n(sum(symbols, (s) => C[s].crash.length))} events of the three tokens from December 3 to 5 with a delay of at least one block were replayed at two blocks each. That sample was fixed before looking. They are not merged, which also makes that row too high. ${plural(sum(symbols, (s) => count(C[s].crash, (e) => e.class === 'UNKNOWN')), 'crash event is', 'crash events are')} UNKNOWN and add nothing, because the payment to the builder has no evidence.`);

p('## Five events against the real transactions');
p('Chosen before looking: the largest event of each of the four markets and the largest other event whose winner sold everything in the transaction. Seized amount, repaid amount and collateral price are calculated from the state before the block, the interest of the transaction and the source of Morpho.');
p(table(['Collateral', 'Winner', 'Seized', 'Repaid', 'Seized, difference in units', 'Repaid, difference in units', 'Explained by'], checks.map((c) => [`${c.collateral}/${c.loan}`, `\`${short(c.id)}\``, fix(e18(c.seized), 6), fix(e18(c.repaid, c.loan === 'USDC' ? 6 : 18), 6), c.seizedDifference, c.repaidDifference, c.explainedBy])));
const same = checks.filter((c) => c.winnerGot).map((c) => { const e = C[c.collateral].events.find((x) => x.id === c.id); const d = c.loan === 'USDC' ? 6 : 18; const g = gateOf(e).A; return g.ok ? `The winner of \`${short(c.id)}\` received ${fix(e18(c.winnerGot, d), 6)} ${c.loan} for the collateral. Our sale one block earlier brought ${fix(e18(g.got, d), 6)}.` : null; }).filter(Boolean);
if (same.length) p(...same);

p('## Stage 4: is it still there');
p(`At the end of block ${n(now.block)}, ${now.time.slice(0, 16).replace('T', ' ')} UTC:`);
const px = { stUSDS: () => 1, 'ROY-ST-apyUSD': () => 1, ynETHx: () => C.ynETHx.events.at(-1).loanUsd };
p(table(['Market', 'Supply', 'Borrowed', 'Free', 'Can be liquidated now', 'Within 1% of it', 'Within 5%', 'One token repays', 'One token sells for'], now.markets.map((m) => { const g = (x) => `${n(x.positions)} with ${usd(x.debt * px[m.collateral]())} debt`; return [`${m.collateral}/${m.loan}`, usd(m.supply * px[m.collateral]()), usd(m.borrow * px[m.collateral]()), usd(m.free * px[m.collateral]()), g(m.liquidatable), g(m.within1Percent), g(m.within5Percent), `${fix(m.repayForOne)} ${m.loan}`, now.exits[m.collateral].sale.map((x) => `${fix(x.paysForOne)} at ${n(x.tokens)}`).join(', ')]; })));
p(`"One token repays" is what the liquidation of one token costs, and "sells for" is what each token brings at that amount, in the loan token: the best split between the pools for stUSDS, Curve for ynETHx and the one pool for ROY. msETH is counted at ${usd(px.ynETHx())}, the price at the last event. The stUSDS vault would pay out ${fix(now.exits.stUSDS.redeemableUsds, 2)} USDS at this block, and its Curve pool held ${n(now.exits.stUSDS.curveUsds)} USDS. The ynETHx vault would pay out ${weth(now.exits.ynETHx.redeemableWeth)}, and its Curve pool held ${fix(now.exits.ynETHx.curveWeth, 1)} WETH.`);

for (const m of now.markets) { const s = now.exits[m.collateral].sale[0]; m.open = s.paysForOne > m.repayForOne; }
const opened = [...new Set(now.markets.filter((m) => m.open).map((m) => m.collateral))], shut = symbols.filter((s) => !opened.includes(s));
if (opened.length) p(`**${opened.join(' and ')} can be sold again at this block** for more than the repayment. That is not a reason to change the verdict. At the blocks of the events the vault paid out nothing and the pools paid too little. With an open way out a liquidation is an ordinary one that others can quote too, and the two earlier studies cover those. This study did not test whether we would win any of them.`);
if (shut.length) p(`For ${shut.join(' and ')} one token still sells for less than it repays. ${now.markets.filter((m) => shut.includes(m.collateral) && m.liquidatable.positions).map((m) => `That fits the ${n(m.liquidatable.positions)} ${m.collateral} positions that can be liquidated and are still open.`).join(' ')}`);

p('## Reconciliation');
const chains = ['Base', 'Robinhood Chain', 'Ethereum'];
p(`Every event of the input ends in exactly one class, tested in this order.`);
p(table(['Class', ...chains, 'All'], [...CLASSES.map((c) => [c, ...chains.map((x) => n(r.count[c][x] ?? 0)), n(sum(Object.values(r.count[c]), (x) => x))]), ['**Sum**', ...chains.map((x) => n(sum(CLASSES, (c) => r.count[c][x] ?? 0))), `**${n(r.total)}**`]]));
p(`The input has ${n(rows.length)} events. ${r.total === rows.length ? 'The sum matches.' : 'THE SUM DOES NOT MATCH.'}`);

p('## Compute units');
p(table(['Stage', 'What', 'Start', 'End', 'Used'], cu.map((x) => [x.stage, x.what, n(x.start), n(x.end), n(x.end - x.start)])));
const last = Math.max(...cu.map((x) => x.end));
p(`${n(last)} of 500,000 were used. Before the full replay its cost was estimated from one event of each collateral at ${n(estimate.expectedCu)}. It took ${n(sum(cu.filter((x) => x.what.startsWith('replay')), (x) => x.end - x.start))}. The estimate for ynETHx was too low, because a first attempt had failed halfway and its saved answers were not counted again. Calls that were not part of a measured step, such as tests of the routes, make up the gaps between the lines. They are in the total. Answers that the meter had already saved cost nothing and are not counted again.`);

p('## Method');
p('- All calls went through `engine/tools/rpc-meter.js` with its own counter. No transaction was sent and no key was used.',
  '- **Costs.** Our gas is the gas of the simulated call plus 21,000 and the call data, at the base fee of the block where the trade would have landed. On top come the whole priority fee of the winner and everything the winner sent to a block builder. A winner with several liquidations in one transaction has both shared by the repaid amounts.',
  `- **Builder payments.** They were calculated again from the saved list of every ETH transfer of the block, internal ones included, and from the token transfers of the transaction, and compared with the published number. ${n(count(symbols.flatMap((s) => C[s].events), (e) => e.payment.unknown))} of ${n(sum(symbols, (s) => C[s].events.length))} events have an unknown payment. A zero means that it was measured as zero.`,
  '- **Prices.** USDC, USDT and USDS count as $1. msETH has the price that the Ethereum study used for the event, which is its market price and not the one of ETH. ETH has the daily price of that study.',
  '- **Selling.** For stUSDS, every pool was asked at every replayed block what it pays for each sixteenth of the amount, and the amount was split to get the most. For ynETHx seven routes were tried at every block, and for ROY the one pool. The best result of all routes counts.',
  '- Files: `inputs.js`, `ceiling.js`, `exits.js`, `winners.js`, `replay.js`, `results.js`, `checks.js`, `now.js`, `study.js` in `engine/unwind/`, and the contract `test/unwind/Unwind.sol`. Tests: `node --test test/unwind/*.test.js`. CI runs them too.');

p('## Limits');
p('- The simulation has the state at the end of a block. Trades that came before the winner inside its own block are not in it.',
  '- A bot that bids against the winner would have to pay more than the winner did. Here it only has to pay the same. So the net results are too high if anything.',
  '- The cost of failed attempts is not in the result.',
  ...exits.scope.limits.map((x) => `- ${x}.`),
  '- The full amount was split into sixteenths. A finer split could bring a little more.',
  '- Kept tokens were followed by looking at the balance once a day and right after each win. Tokens that went out and came back in between are not seen.',
  `- The ${n(winners.events.length)} events are the past. Prices, pools and markets change, and Stage 4 is one block.`);

const file = new URL('STUDY.md', import.meta.url);
const textOut = `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
writeFileSync(file, textOut);
for (const s of symbols) console.log(s, judged[s].verdict, 'a', judged[s].a.toFixed(2), 'b', judged[s].b.toFixed(2), 'c', judged[s].c.toFixed(2), judged[s].why.join('; '));
console.log('sum', r.total, 'of', rows.length, '| STUDY.md', before === textOut ? 'is the same as before' : 'changed');
