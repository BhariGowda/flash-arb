// Stage 0. What the study starts from: files, sizes, hashes, schema and totals, checked against each other and the reports.
//
//   node --max-old-space-size=6000 engine/unwind/inputs.js      # writes engine/unwind/inputs.json, no network
//
// The raw files in scanner/data are not part of the repository. The run stops when one is missing or does not fit.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { compare, LIQUIDATION_COLUMNS, parseCsv } from '../../scanner/tables.js';
import { readAll } from '../../scanner/open-data.js';

const ROOT = new URL('../../', import.meta.url);
export const MAIN = 'data/liquidations.csv.gz';
export const RAW = {
  'scanner/data/liq/results-base.json': 'results of the Base study, one object per liquidation',
  'scanner/data/liq/results-robinhood.json': 'results of the Robinhood Chain study, one object per liquidation',
  'scanner/data/liq-eth/results-ethereum.json': 'results of the Ethereum study, one object per liquidation. Gives borrower, sender and payments',
  'scanner/data/liq-eth/rpc-ethereum.jsonl': 'saved node answers of the Ethereum study. Gives the evidence for the builder payments',
};
const NAMES = { ethereum: 'Ethereum', base: 'Base', robinhood: 'Robinhood Chain' };

/// The fixed ID of an event. Chain, transaction and log index never change.
export const eventId = (chain, tx, logIndex) => `${chain}:${tx.toLowerCase()}:${Number(logIndex)}`;
export const idOf = (r) => eventId(r.chain, r.tx, r.log_index);
export const loadMain = () => parseCsv(gunzipSync(readFileSync(new URL(MAIN, ROOT))).toString('utf8'));
export const loadRaw = (path) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));

const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] === '' || r[k] === null || r[k] === undefined ? 0 : Number(r[k])), 0);
const sha256 = (path) => new Promise((done, fail) => { const h = createHash('sha256'); createReadStream(new URL(path, ROOT)).on('data', (c) => h.update(c)).on('end', () => done(h.digest('hex'))).on('error', fail); });

/// Totals of the main file, per chain.
export function totals(rows) {
  const out = {};
  for (const chain of Object.values(NAMES)) {
    const l = rows.filter((r) => r.chain === chain);
    out[chain] = {
      events: l.length, calm: l.filter((r) => r.calm === 'yes').length, delayUnknown: l.filter((r) => r.delay_blocks === '').length, withQuote: l.filter((r) => r.quote_profit_usd !== '').length,
      repaidUsd: +sum(l, 'repaid_usd').toFixed(2), bonusUsd: +sum(l, 'bonus_usd').toFixed(2), paymentUsd: +sum(l, 'payment_usd').toFixed(2), gasUsd: +sum(l, 'gas_usd').toFixed(2),
      firstBlock: Math.min(...l.map((r) => Number(r.block))), lastBlock: Math.max(...l.map((r) => Number(r.block))),
    };
  }
  return out;
}

/// Compares the main file with the raw results event by event. Returns what does not fit.
export function compareRaw(rows, raw) {
  const problems = [];
  const mine = new Map(rows.filter((r) => r.chain === NAMES[raw.chain]).map((r) => [idOf(r), r]));
  let same = 0, self = 0;
  for (const x of raw.events) {
    if (x.self) { self++; continue; }
    const id = eventId(NAMES[raw.chain], x.tx, x.logIndex);
    const r = mine.get(id);
    if (!r) { problems.push(`${id} is not in the main file`); continue; }
    const near = (a, b) => (a === '' ? b === null || b === undefined || Number.isNaN(b) : Math.abs(Number(a) - b) <= 1e-6 * Math.max(1, Math.abs(b)));
    if (Number(r.block) !== x.block || r.market_id !== x.market || !near(r.repaid_usd, x.repaidUsd) || !near(r.bonus_usd, x.bonusUsd) || !near(r.delay_blocks, x.delay)) problems.push(`${id} differs`);
    else same++;
    mine.delete(id);
  }
  for (const id of mine.keys()) problems.push(`${id} is not in the raw results`);
  return { same, selfLiquidationsLeftOut: self, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missing = [MAIN, ...Object.keys(RAW)].filter((p) => !existsSync(new URL(p, ROOT)));
  if (missing.length) { console.error(`UNKNOWN: missing input ${missing.join(', ')}`); process.exit(1); }
  const rows = loadMain();
  const ids = new Set(rows.map(idOf));
  const stop = [];
  if (ids.size !== rows.length) stop.push(`${rows.length - ids.size} event IDs appear twice`);
  if (Object.keys(rows[0]).join() !== LIQUIDATION_COLUMNS.join()) stop.push('the columns are not the published ones');

  const files = [];
  const describe = async (path, what, schema, events) => files.push({ path, what, bytes: statSync(new URL(path, ROOT)).size, sha256: await sha256(path), inRepository: path === MAIN, schema, events });
  await describe(MAIN, 'the published open data, the main input', LIQUIDATION_COLUMNS, rows.length);
  const raw = {};
  for (const [path, what] of Object.entries(RAW)) {
    if (!path.endsWith('.json')) { await describe(path, what, ['k: hash of the request', 'v: answer'], null); continue; }
    const r = loadRaw(path);
    raw[r.chain] = compareRaw(rows, r);
    stop.push(...raw[r.chain].problems.slice(0, 5));
    await describe(path, what, { top: Object.keys(r), event: [...new Set(r.events.flatMap((e) => Object.keys(e)))].sort() }, r.events.length);
  }
  const all = compare(readAll());
  const checks = all.filter(([what]) => /^(Ethereum|Base|Robinhood Chain), (60 days|calm)/.test(what));
  const wrong = all.filter(([, a, b]) => a !== b);
  stop.push(...wrong.map(([w, a, b]) => `${w}: ${a} in the file, ${b} in the report`));
  const out = {
    window: { from: '2026-10-31T18:00:00Z', to: '2026-12-30T18:00:00Z', crash: ['2026-12-03', '2026-12-04', '2026-12-05'] },
    eventId: 'chain:transaction:log index', files, events: rows.length, uniqueIds: ids.size, totals: totals(rows),
    rawAgainstMain: Object.fromEntries(Object.entries(raw).map(([c, x]) => [c, { same: x.same, selfLiquidationsLeftOut: x.selfLiquidationsLeftOut, problems: x.problems.length }])),
    againstReports: { compared: all.length, same: all.length - wrong.length, liquidationTotals: checks.map(([what, file, report]) => ({ what, file, report })) },
    rebuiltData: 'none', reconciles: stop.length === 0, problems: stop,
  };
  writeFileSync(fileURLToPath(new URL('inputs.json', import.meta.url)), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${rows.length} events, ${all.length - wrong.length} of ${all.length} totals match the reports, raw results: ${Object.entries(raw).map(([c, x]) => `${c} ${x.same} the same`).join(', ')}`);
  if (stop.length) { console.error(`UNKNOWN: ${stop.slice(0, 10).join('; ')}`); process.exitCode = 1; }
}
