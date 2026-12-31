// Writes ../data/*.csv from the saved runs and studies. With --check it only reads the files and compares their totals with the reports.
// No network. The check works in a fresh clone.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { compare, GAP_COLUMNS, gapRows, leaks, LIQUIDATION_COLUMNS, liquidationRows, parseCsv, toCsv } from './tables.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SAVED = process.env.DATA_DIR || join(HERE, 'data');
const OUT = process.env.OPEN_DATA_DIR || join(HERE, '..', 'data');
const DOCS = join(HERE, '..', 'docs');
const MB = 1e6;
const RUNS = [['20 minute run', 'watch'], ['run3', 'run3/watch'], ['run4', 'run4/watch']];
const RESULTS = ['liq/results-base.json', 'liq/results-robinhood.json', 'liq-eth/results-ethereum.json'];

/// The text of a data file, gzipped or not.
export function readData(name, dir = OUT) {
  const file = join(dir, `${name}.csv`);
  return existsSync(file) ? readFileSync(file, 'utf8') : gunzipSync(readFileSync(`${file}.gz`)).toString('utf8');
}
export const readAll = (dir = OUT) => ({
  gaps: parseCsv(readData('arbitrage-gaps', dir)), liquidations: parseCsv(readData('liquidations', dir)),
  arb: readFileSync(join(DOCS, 'arbitrage-study.md'), 'utf8'), liq: readFileSync(join(DOCS, 'liquidation-study.md'), 'utf8'), eth: readFileSync(join(DOCS, 'eth-liquidation-study.md'), 'utf8'),
});

function write(name, columns, rows) {
  const text = toCsv(columns, rows);
  const found = Object.entries(leaks(text)).filter(([, n]) => n);
  if (found.length) throw new Error(`${name} holds ${found.map(([k, n]) => `${n} ${k}`).join(', ')}, not written`);
  const file = join(OUT, `${name}.csv`);
  const big = Buffer.byteLength(text) > 10 * MB;
  const body = big ? gzipSync(text, { level: 9 }) : Buffer.from(text);
  for (const f of [file, `${file}.gz`]) rmSync(f, { force: true });
  writeFileSync(big ? `${file}.gz` : file, body);
  console.log(`${name}.csv${big ? '.gz' : ''}: ${rows.length} rows, ${(body.length / MB).toFixed(1)} MB${big ? ` (${(Buffer.byteLength(text) / MB).toFixed(1)} MB unpacked)` : ''}`);
  return body.length;
}

async function exportAll() {
  const missing = [...RUNS.map(([, d]) => d), ...RESULTS].filter((p) => !existsSync(join(SAVED, p)));
  if (missing.length) throw new Error(`no saved data in ${missing.map((p) => `scanner/data/${p}`).join(', ')}. It is not part of the repository. Use --check to compare the files that are.`);
  const { keptUsd } = await import('./liq/report.js');
  const { inCrash } = await import('./liq/newcomers.js');
  const gaps = RUNS.flatMap(([run, dir]) => ['base', 'robinhood'].flatMap((chain) => {
    const rows = readdirSync(join(SAVED, dir)).filter((f) => f.startsWith(`${chain}-tail-`) && f.endsWith('.jsonl')).sort().flatMap((f) => readFileSync(join(SAVED, dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
    return gapRows(run, rows);
  }));
  const liquidations = RESULTS.flatMap((f) => liquidationRows(JSON.parse(readFileSync(join(SAVED, f), 'utf8')), { kept: keptUsd, crash: inCrash }));
  mkdirSync(OUT, { recursive: true });
  const size = write('arbitrage-gaps', GAP_COLUMNS, gaps) + write('liquidations', LIQUIDATION_COLUMNS, liquidations);
  if (size > 25 * MB) throw new Error(`the files are ${(size / MB).toFixed(1)} MB together, more than 25`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (!process.argv.includes('--check')) await exportAll();
    const rows = compare(readAll());
    const wrong = rows.filter(([, a, b]) => a !== b);
    for (const [what, a, b] of process.argv.includes('--all') ? rows : wrong) console.log(`${a === b ? 'same' : 'DIFFERENT'}  ${what}: ${a} in the file, ${b} in the report`);
    console.log(`${rows.length - wrong.length} of ${rows.length} totals from the files match the reports`);
    if (wrong.length) process.exitCode = 1;
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
