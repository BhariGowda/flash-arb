// Would a new Morpho Blue liquidator have won anything? Read-only study of past events. No key, no transactions.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean } from './core.js';
import { keptUsd, writeReport } from './liq/report.js';
import { BudgetError, DIR, Rpc } from './liq/rpc.js';
import { addTo, callsTo, group, newcomerRows, samples, sent } from './liq/newcomers.js';
import { run } from './liq/study.js';

const args = process.argv.slice(2);
const minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 1e9);
const picked = args.filter((a) => !a.startsWith('--'));
// --report writes the document again from the saved results, without measuring.
for (const chain of args.includes('--report') ? [] : picked.length ? picked : ['robinhood', 'base']) {
  try { await run(chain, { minutes }); } catch (e) { console.log(`[${chain}] stopped:`, clean(e)); process.exitCode = 1; }
}

const files = ['robinhood', 'base'].map((c) => join(DIR, `results-${c}.json`));
if (files.every((f) => existsSync(f))) {
  const results = files.map((f) => JSON.parse(readFileSync(f)));
  const base = results[1];
  let extra;
  try {
    const rpc = new Rpc('base');
    await addTo(rpc, base);
    await addTo(new Rpc('robinhood'), results[0]);
    const grouping = await group(rpc, base, base.lastBlock);
    const fresh = [...new Set(base.events.map((x) => x.liquidator.toLowerCase()))].filter((a) => base.firstSeen[a] >= base.start).sort();
    const calls = await callsTo(fresh, fresh, samples(base.firstBlock, base.lastBlock));
    const rows = newcomerRows(base, grouping.groups, calls, keptUsd);
    const counts = await sent(rpc, base, rows, grouping.groups);
    rows.forEach((r, i) => { r.sent = counts[i]; });
    // Robinhood Chain is decided by address. Its operators are only shown.
    const robin = await group(new Rpc('robinhood'), results[0], results[0].lastBlock);
    extra = { grouping, rows, calls, robin };
  } catch (e) {
    console.log(e instanceof BudgetError ? `newcomers not done: ${e.message}` : clean(e));
    process.exitCode = 1;
  }
  // The kept profit counted in other ways, measured in a copy by liq/fixes.js.
  const fixes = fileURLToPath(new URL('./data/liq-eth/phase2-fixes.json', import.meta.url));
  const out = fileURLToPath(new URL('../docs/liquidation-study.md', import.meta.url));
  for (const v of writeReport(results, out, extra, existsSync(fixes) ? JSON.parse(readFileSync(fixes)) : null)) {
    console.log(`\n${v.chain}: ${v.go ? 'GO' : 'NO-GO'}`);
    for (const c of v.checks) console.log(`  ${c.ok ? 'holds' : 'fails'}: ${c.text}`);
  }
  console.log(`\nwritten to ${out}`);
}
