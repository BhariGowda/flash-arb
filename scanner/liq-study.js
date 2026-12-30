// Would a new Morpho Blue liquidator have won anything? Read-only study of past events. No key, no transactions.
import { clean } from './core.js';
import { run } from './liq/study.js';

const args = process.argv.slice(2);
const minutes = Number(args.find((a) => a.startsWith('--minutes='))?.slice(10) ?? 1e9);
const picked = args.filter((a) => !a.startsWith('--'));
for (const chain of picked.length ? picked : ['robinhood', 'base']) {
  try { await run(chain, { minutes }); } catch (e) { console.log(`[${chain}] stopped:`, clean(e)); process.exitCode = 1; }
}
