// Would a new Morpho Blue liquidator have won anything? Read-only study of past events. No key, no transactions.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean } from './core.js';
import { writeReport } from './liq/report.js';
import { DIR } from './liq/rpc.js';
import { run } from './liq/study.js';

const args = process.argv.slice(2);
const minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 1e9);
const picked = args.filter((a) => !a.startsWith('--'));
for (const chain of picked.length ? picked : ['robinhood', 'base']) {
  try { await run(chain, { minutes }); } catch (e) { console.log(`[${chain}] stopped:`, clean(e)); process.exitCode = 1; }
}

const files = ['robinhood', 'base'].map((c) => join(DIR, `results-${c}.json`));
if (files.every((f) => existsSync(f))) {
  const out = fileURLToPath(new URL('../docs/liquidation-study.md', import.meta.url));
  for (const v of writeReport(files.map((f) => JSON.parse(readFileSync(f))), out)) {
    console.log(`\n${v.chain}: ${v.go ? 'GO' : 'NO-GO'}`);
    for (const c of v.checks) console.log(`  ${c.ok ? 'holds' : 'fails'}: ${c.text}`);
  }
  console.log(`\nwritten to ${out}`);
}
