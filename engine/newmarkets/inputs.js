// Stage 0. What the study starts from: path, size, SHA-256, schema and counts of every input.
//
//   node --max-old-space-size=6000 engine/newmarkets/inputs.js      # writes engine/newmarkets/inputs.json, no network
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIQUIDATION_COLUMNS } from '../../scanner/tables.js';
import { compareRaw, idOf, loadMain, loadRaw, MAIN, totals } from '../unwind/inputs.js';
import { WINDOW } from './chains.js';

const ROOT = new URL('../../', import.meta.url);
const RESULTS = { ethereum: 'scanner/data/liq-eth/results-ethereum.json', base: 'scanner/data/liq/results-base.json', robinhood: 'scanner/data/liq/results-robinhood.json' };
const ANSWERS = ['scanner/data/liq/rpc-base.jsonl', 'scanner/data/liq/rpc-robinhood.jsonl', 'scanner/data/liq-eth/rpc-ethereum.jsonl'];
/// Size, hash and number of lines, read once.
const measure = (path) => new Promise((done, fail) => { const h = createHash('sha256'); let lines = 0; createReadStream(new URL(path, ROOT)).on('data', (c) => { h.update(c); for (let i = -1; (i = c.indexOf(10, i + 1)) >= 0;) lines++; }).on('end', () => done({ path, bytes: statSync(new URL(path, ROOT)).size, sha256: h.digest('hex'), lines })).on('error', fail); });

const missing = [MAIN, ...Object.values(RESULTS), ...ANSWERS].filter((p) => !existsSync(new URL(p, ROOT)));
if (missing.length) { console.error(`UNKNOWN: missing input ${missing.join(', ')}`); process.exit(1); }
const measured = await Promise.all([MAIN, ...Object.values(RESULTS), ...ANSWERS].map(measure));
const rows = loadMain();
const problems = [];
if (Object.keys(rows[0]).join() !== LIQUIDATION_COLUMNS.join()) problems.push('the columns are not the published ones');
if (new Set(rows.map(idOf)).size !== rows.length) problems.push('an event is in the file twice');
const leftOut = {}, chainTotals = {};
for (const [chain, path] of Object.entries(RESULTS)) {
  const raw = loadRaw(path);
  const c = compareRaw(rows, raw);
  problems.push(...c.problems);
  const out = raw.markets.filter((m) => m.excluded);
  const events = out.reduce((s, m) => s + m.events, 0);
  chainTotals[chain] = { onChain: raw.check.chain, inTheFile: c.same, selfLiquidations: c.selfLiquidationsLeftOut, inMarketsLeftOut: events, adds: raw.check.chain === c.same + c.selfLiquidationsLeftOut + events };
  if (!chainTotals[chain].adds) problems.push(`${chain}: the published events do not add up to the logs`);
  leftOut[chain] = out.map((m) => ({ market: m.id, pair: m.pair, events: m.events, repaidUsd: m.repaidUsd ?? null, bonusUsd: m.bonusUsd ?? null, unpriced: m.unpriced ?? 0, why: m.excluded.why, detail: m.excluded.detail }));
  const f = measured.find((x) => x.path === path);
  f.schema = { top: Object.keys(raw), event: [...new Set(raw.events.flatMap((e) => Object.keys(e)))].sort() };
  f.count = `${raw.events.length} liquidations, ${raw.markets.length} markets`;
}
measured[0].schema = LIQUIDATION_COLUMNS;
measured[0].count = `${rows.length} liquidations`;
for (const p of ANSWERS) Object.assign(measured.find((x) => x.path === p), { schema: ['k: hash of the request', 'v: answer'], use: 'saved node answers of the studies, only for the grouping of operators' });
writeFileSync(fileURLToPath(new URL('inputs.json', import.meta.url)), `${JSON.stringify({ window: WINDOW, files: measured.map(({ lines, ...f }) => ({ ...f, count: f.count ?? `${lines} answers` })), totals: totals(rows), chains: chainTotals, leftOut, problems }, null, 1)}\n`);
console.log(`${rows.length} events, ${JSON.stringify(chainTotals)}, problems: ${problems.length}`);
if (problems.length) { console.error(problems.slice(0, 10).join('; ')); process.exitCode = 1; }
