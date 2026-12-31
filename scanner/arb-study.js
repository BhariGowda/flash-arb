// Writes docs/arbitrage-study.md from the saved watch runs. Reads files only, no network.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chainRun, judge, RULE } from './arb.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || join(HERE, 'data');
const NAMES = { base: 'Base', robinhood: 'Robinhood Chain' };
const RUNS = [['20 minute run', 'watch'], ['run3', 'run3/watch'], ['run4', 'run4/watch']];
const OPEN = Date.UTC(2026, 11, 31, 14, 30); // 09:30 in New York on the day of run4
const SESSION_MINUTES = 390;

const load = (dir) => {
  const rows = readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  return Object.fromEntries(['base', 'robinhood'].map((c) => [c, chainRun(rows.filter((r) => r.chain === `${c}-tail`))]));
};
const missing = RUNS.filter(([, d]) => !existsSync(join(DATA, d)));
if (missing.length) { console.error(`No saved run in ${missing.map(([, d]) => `data/${d}`).join(', ')}. The runs are not part of the repository.`); process.exit(1); }
const runs = RUNS.map(([name, d]) => [name, load(join(DATA, d))]);

const n = (x) => x.toLocaleString('en-US');
const usd = (x) => `$${x.toFixed(2)}`;
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const hm = (t) => new Date(t).toISOString().slice(11, 16);
const day = (t) => new Date(t).toISOString().slice(0, 10);
const ny = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const all = runs.flatMap(([name, r]) => Object.entries(r).map(([c, x]) => ({ name, c, x })));
const total = (f) => all.reduce((a, y) => a + f(y.x), 0);
const run4 = runs.at(-1)[1];
const v = judge(run4);
const biggest = all.map((y) => ({ ...y, g: y.x.top })).sort((a, b) => b.g.netUsd - a.g.netUsd)[0];
const both = (f) => ['base', 'robinhood'].map((c) => f(run4[c], NAMES[c]));
const strict = both((x, name) => [x.anyError / x.all.open > RULE.rpcErrors, name]).filter(([over]) => over).map(([, name]) => name);
const missed = Math.round((run4.base.from - OPEN) / 60_000);
const [old] = runs;
const oldSkipped = old[1].base.all.skipped + old[1].robinhood.all.skipped;
const chainKey = (name) => Object.keys(NAMES).find((c) => NAMES[c] === name);
const SESSION = { regular: 'regular hours', extended: 'pre-market', closed: 'market closed' };

const out = [
  '# Do price gaps between pools pay on Base and Robinhood Chain?',
  'Read-only measurement of two-pool arbitrage, on the tokens that the automatic search of the scanner found, stock tokens included. Written by `npm run arb-study` from saved watch runs. No transaction was sent.',
  `**Stock tokens: ${v.verdict} on both chains.** The rule needs at least ${usd(RULE.stillPaid)} still paid when quoted. The result is ${usd(v.total)}.`,
  `Over all three runs the watcher saw ${n(total((x) => x.all.gaps))} gaps. On paper they were worth ${usd(total((x) => x.all.paper))}. By the time our quote was ready, the same trades still paid ${usd(total((x) => x.all.stillPaid))}.`,
  '## The runs',
  table(['Run', 'Day', 'UTC', 'New York', 'Minutes', 'US stock market'], runs.map(([name, { base: b }]) => [name, day(b.from), `${hm(b.from)} to ${hm(b.to)}`, `${ny(b.from)} to ${ny(b.to)}`, Math.round(b.minutes), { '20 minute run': 'regular hours', run3: 'closed, pre-market from 04:00 New York time', run4: 'regular hours' }[name]])),
  'Both chains were watched at the same time in every run.',
  '## Terms',
  [
    '- **Gap**: buying in one pool and selling in another pays after swap fees, before gas and before the trade moves the price. Routes with the same token and opening block count as one gap.',
    '- **On paper**: profit of the best trade at the end of the block in which the gap opened, after gas.',
    '- **Reaction**: blocks between the opening and the moment our quote was ready.',
    '- **Reachable**: paper profit of routes that stayed open for more than one block after the reaction.',
    '- **Still paid when quoted**: the same trade, priced again at the block in which our quote was ready. This is the number that counts. A route can stay a hair above zero after somebody took the profit, and then it looks reachable without paying.',
  ].join('\n'),
  '## Results',
  table(['Run', 'Chain', 'Gaps', 'Closed in the same block', 'Profitable on paper', 'Paper profit', 'Reachable', 'Still paid when quoted, measured', 'Median reaction, blocks'], [
    ...all.map(({ name, c, x: { all: a } }) => [name, NAMES[c], n(a.gaps), n(a.sameBlock), n(a.paying), usd(a.paper), usd(a.reachable), usd(a.stillPaid), a.reaction]),
    ['**Total**', '', ...[(a) => n(a((x) => x.gaps)), (a) => n(a((x) => x.sameBlock)), (a) => n(a((x) => x.paying)), (a) => usd(a((x) => x.paper)), (a) => usd(a((x) => x.reachable)), (a) => usd(a((x) => x.stillPaid))].map((f) => `**${f((g) => total((x) => g(x.all)))}**`), ''],
  ]),
  `The rows of the last money column add up to ${usd(all.reduce((a, y) => a + Number(y.x.all.stillPaid.toFixed(2)), 0))} because each one is rounded. The exact sum is $${total((x) => x.all.stillPaid).toFixed(3)}.`,
  `The largest gap on paper was ${usd(biggest.g.netUsd)}, on ${NAMES[biggest.c]} in ${biggest.name}, block ${biggest.g.openBlock}. It lived ${biggest.g.lifetimeBlocks} block and our quote took ${biggest.g.reactionBlocks}. At that point the same trade lost ${usd(-biggest.g.netAtReaction)}. It alone is ${pct(biggest.g.netUsd / total((x) => x.all.paper))} of all paper profit.`,
  `"Still paid" follows the route that was best on paper. Taking the best route at the moment of the quote instead gives ${usd(total((x) => x.anyRoute))} for all runs, and ${both((x, name) => `${usd(x.anyRoute)} on ${name}`).join(' and ')} in run4.`,
  `**Second quotes.** ${n(total((x) => x.all.unknown))} of the ${n(total((x) => x.all.paying))} gaps that paid on paper have no price at the reaction block. On paper those were worth ${usd(total((x) => x.all.unknownPaper))}. ${total((x) => x.all.unknown) ? 'What they still paid is unknown and is in no sum above.' : 'So "still paid when quoted" is measured for every one of them, and no missing quote was counted as zero.'}`,
  '### What is not known',
  table(['Run', 'Chain', 'Gaps counted', 'No price at all', 'of which closed in the same block', 'of which RPC error', 'RPC error on at least one route', 'Profitable on paper', 'of which no second quote', 'Their paper profit', 'Still paid when quoted, measured'],
    all.filter((y) => y.name !== '20 minute run').flatMap(({ name, c, x }) => [['all', x.all, x.anyError], ['stock tokens', x.stocks, x.stockAnyError]].map(([what, a, any]) => [name, NAMES[c], what, n(a.noPrice), n(a.sameBlock), n(a.rpcErrors), n(any), n(a.paying), n(a.unknown), usd(a.unknownPaper), usd(a.stillPaid)]))),
  `A gap without any price is not a gap worth $0. Its profit is unknown. In run4 that is ${both((x, name) => `${n(x.stocks.rpcErrors)} stock-token gaps on ${name}`).join(' and ')} that outlived their block and hit an RPC error, and nothing in the data limits what they were worth.`,
  '### Stock tokens',
  table(['Run', 'Chain', 'US stock market', 'Gaps', 'Closed in the same block', 'Profitable on paper', 'Paper profit', 'Reachable', 'Still paid when quoted, measured'],
    all.flatMap(({ name, c, x }) => x.sessions.sort(([a], [b]) => a.localeCompare(b)).map(([s, a]) => [name, NAMES[c], SESSION[s] ?? s, n(a.gaps), n(a.sameBlock), n(a.paying), usd(a.paper), usd(a.reachable), usd(a.stillPaid)]))),
  '## The rule and the verdict',
  `**Set before run4.** Stock tokens on both chains need at least ${usd(RULE.stillPaid)} still paid when quoted, without the largest gap. That is $300 a month over 21 trading days.`,
  `**Set during run4, before its report was seen.** A fail is inconclusive if more than ${100 * RULE.rpcErrors}% of the "gaps that outlived their opening block and have NO PRICE because of rpc error", or if the median reaction is above ${RULE.reaction.base} blocks on Base or ${RULE.reaction.robinhood} on Robinhood Chain. These two limits were added while the run was going, so they are weaker evidence than a rule fixed in advance.`,
  table(['run4', 'Stock tokens, still paid', 'Without the largest gap', 'Gaps that outlived their block and got no price because of an RPC error', 'Median reaction, blocks', 'Is the fail conclusive?'], v.chains.map((c) => [NAMES[c.chain], usd(c.stillPaid), usd(c.withoutLargest), `${pct(c.errors)} (${n(run4[c.chain].all.rpcErrors)} of ${n(run4[c.chain].all.open)})`, `${c.reaction}, limit ${c.limit}`, c.inconclusive ? 'no' : 'yes'])),
  `**A stricter way of counting gives another answer.** The rule counts gaps without any price. A gap can also lose some of its routes to an error and still get a price from the others. Both ways, against the same ${100 * RULE.rpcErrors}% limit:`,
  table(['run4, share of the gaps that outlived their block', ...both((_, name) => name)], [
    ['No price because of an RPC error, the rule', ...both((x) => `${(100 * x.all.rpcErrors / x.all.open).toFixed(2)}% (${n(x.all.rpcErrors)} of ${n(x.all.open)})`)],
    ['RPC error on at least one route, stricter', ...both((x) => `${(100 * x.anyError / x.all.open).toFixed(2)}% (${n(x.anyError)} of ${n(x.all.open)})`)],
  ]),
  strict.length ? `**By the stricter count run4 would be inconclusive**, because ${strict.join(' and ')} is over the limit. The rule as it was set decides, and the limit was not changed.` : 'Both ways stay under the limit.',
  `**Missing second quotes cannot change the result.** If every stock-token gap without a second quote had still paid its full paper profit, the sum without the largest gap would be ${usd(v.atMost)}, against ${usd(RULE.stillPaid)}.`,
  `**${v.verdict}.** ${usd(v.total)} is under ${usd(RULE.stillPaid)}${v.verdict === 'NO-GO' ? ', and by the rule as it was set neither chain is over a limit that would make the fail inconclusive' : ''}. run4 is about half a trading day, but zero is also under half of the limit.`,
  '## Limits',
  [
    `- **run4 missed the first ${missed} minutes after the open** and stopped before the close. It covers ${Math.round(run4.base.minutes)} of the ${SESSION_MINUTES} minutes of regular trading, on one day. What happened at the open is not known.`,
    `- **run4 was slowed by HTTP 429 answers from the RPC provider.** The saved data says only "rpc error", without the code. ${both((x, name) => `On ${name} the heartbeats count ${n(x.slow.errors)} errors in ${x.slow.minutes} separate minutes between ${hm(x.slow.first)} and ${hm(x.slow.last)} UTC. The slowest quote there took ${n(x.slow.worst)} blocks, for a gap written at ${hm(x.slow.worstAt)} UTC, and ${pct(x.all.reactions.filter((b) => b > RULE.reaction[chainKey(name)]).length / x.all.reactions.length)} of the priced gaps were quoted later than ${RULE.reaction[chainKey(name)]} blocks.`).join(' ')} The median over the whole run was ${run4.base.all.reaction} and ${run4.robinhood.all.reaction} blocks.`,
    `- **Gaps that closed in the same block were never priced**: ${n(total((x) => x.all.sameBlock))} of ${n(total((x) => x.all.gaps))}. The quoter only sees the end of a block. A bot that waits for the finished block, like this one, is too late for them.`,
    `- **Paper profit assumes no competition and no failed transactions.** It is not income.`,
    `- **${n(total((x) => x.all.rpcErrors))} gaps that outlived their block have no price because of an RPC error.** Where only some routes of a gap failed, the best of the others was used, so its profit can be too low. The 20 minute run used an older version that also skipped ${n(oldSkipped)} gaps on purpose, because the same pair had just lost money, so its totals are too low.`,
    `- **${n(total((x) => x.discarded))} routes were thrown away while still open**, because a fee changed, a log arrived late or the run ended. Their lifetime is not known exactly. They are in no total.`,
    '- Only routes over two pools, only tokens the search found, and only pools without hooks. Gas is an estimate and the stablecoins count as one dollar.',
    '- Three runs on two days are a small sample. The result says what these runs saw, not that a gap can never pay.',
  ].join('\n'),
  '## How to repeat it',
  'One row for every gap is in [data/arbitrage-gaps.csv](../data/arbitrage-gaps.csv). `npm run check-data` in `scanner/` adds it up and compares the totals with this document. The saved runs themselves, with every single route, are not part of the repository. A new measurement works like this and will give other numbers:',
  '```bash\ncd scanner\nWATCH_MINUTES=20 npm run watch -- --tail   # needs RPC URLs and uses their quota\nnpm run gaps                               # tables for data/watch\n```',
  '`npm run arb-study` writes this document again. It needs the saved runs in `scanner/data/watch`, `scanner/data/run3` and `scanner/data/run4`.',
];
const file = process.env.ARB_DOC || join(HERE, '..', 'docs', 'arbitrage-study.md');
writeFileSync(file, `${out.join('\n\n')}\n`);
console.log(`${v.verdict}, written to docs/arbitrage-study.md`);
