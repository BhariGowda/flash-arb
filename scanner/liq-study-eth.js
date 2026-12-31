// Could a new Morpho Blue liquidator earn $300 a month on Ethereum? Read-only study of past events. No key, no transactions.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// The modules pick their folder and their counter while they load, so both are set first.
process.env.LIQ_DIR ||= here('./data/liq-eth');
process.env.LIQ_CU_TOTAL ||= '1000';
const { clean } = await import('./core.js');
const { CU, stage1 } = await import('./liq/eth.js');
const { newcomers, real } = await import('./liq/eth-newcomers.js');
const { group, newcomerRows } = await import('./liq/newcomers.js');
const { withDelays } = await import('./liq/ranges.js');
const { endsText, writeEthReport } = await import('./liq/eth-report.js');
const { BudgetError, budget, DIR, Rpc } = await import('./liq/rpc.js');
const { END, run, say, START } = await import('./liq/study.js');

// Every answer is cached, so stage 1 only costs something the first time. What it cost is written down then.
const file = join(DIR, 'stages.json');
const spent = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
const cu = () => ({ stage1: spent.stage1, stage2: Math.round(budget.used) - spent.stage1 });
const write = (x) => {
  const out = here('../docs/eth-liquidation-study.md');
  const r = writeEthReport({ ...x, cu: cu(), file: out });
  console.log(`\nethereum: ${r.go ? 'GO' : 'NO-GO'}`);
  for (const [i, c] of (r.d?.checks ?? []).entries()) console.log(`  ${c.id}: ${endsText(r.d, i)} (${c.value})`);
  if (r.d) console.log(`  usable quotes: ${(100 * r.d.coverage).toFixed(1)}% of the calm gross bonus`);
  console.log(`\nwritten to ${out}`);
};

try {
  budget.daily = spent.stage1 === undefined ? CU.stage1 : budget.used + CU.stage1;
  const s1 = { ...(await stage1(new Rpc('ethereum'))), start: START, end: END };
  if (spent.stage1 === undefined) { spent.stage1 = Math.round(budget.used); writeFileSync(file, JSON.stringify(spent)); }
  say('ethereum', `stage 1 ${s1.gate.go ? 'passed' : 'not passed'}: ${JSON.stringify(s1.gate.checks)}, ${spent.stage1} CU`);
  if (!s1.gate.go) write({ s1 });
  else {
    // LIQ_CU_MAX is a lower limit for one run, on the same counter.
    budget.daily = Math.min(spent.stage1 + CU.stage2, Number(process.env.LIQ_CU_MAX || Infinity));
    const res = await run('ethereum', { calmFirst: true, trace: true, others: { known: { tokens: true, shared: 'known' } } });
    const more = await newcomers(new Rpc('ethereum'), res, say);
    // The high end of the kept profit: only known vaults, routers and the like are not the winner's.
    const high = withDelays(JSON.parse(readFileSync(join(DIR, 'kept-ethereum-known.json'))), res);
    const grouping = await group(new Rpc('ethereum'), high, high.lastBlock, { wallets: 'all' });
    more.high = { res: high, grouping, rows: newcomerRows(high, grouping.groups, more.calls, real), calls: more.calls };
    // The older study is read, never written. Its figures are kept here, so a rerun does not need its large cache.
    const old = join(DIR, 'phase2.json');
    if (!existsSync(old)) writeFileSync(old, execFileSync(process.execPath, ['--max-old-space-size=8000', here('./liq/compare.js')], { env: { ...process.env, LIQ_DIR: here('./data/liq'), LIQ_CU_TOTAL: '', LIQ_READONLY: '1' }, maxBuffer: 1 << 26 }));
    const fixes = join(DIR, 'phase2-fixes.json'); // written by liq/fixes.js
    write({ s1, res, more, others: JSON.parse(readFileSync(old)), fixes: existsSync(fixes) ? JSON.parse(readFileSync(fixes)) : null });
  }
} catch (e) {
  budget.save();
  console.log(e instanceof BudgetError ? `stopped at the limit, everything read so far is saved: ${e.message}` : clean(e));
  process.exitCode = 1;
}
