// Read-only arbitrage scanner. It never needs or uses a private key.
import { chains, clean, Scanner } from './core.js';

const args = process.argv.slice(2);
const sizesOnly = args.includes('--sizes');
const tail = args.includes('--tail');
const names = args.filter((a) => !a.startsWith('--'));
const picked = names.length ? names : Object.keys(chains);
const runOne = async (name) => {
  const cfg = chains[name];
  if (!cfg) return console.log(`unknown chain ${name}, use: ${Object.keys(chains).join(', ')}`);
  if (!process.env[cfg.rpcEnv] && !cfg.publicRpc) return console.log(`[${name}] skipped: ${cfg.rpcEnv} is not set in .env`);
  try { await (sizesOnly ? new Scanner(name, cfg, tail).sizeTable() : new Scanner(name, cfg, tail).run()); } catch (e) { console.log(`[${name}] stopped:`, clean(e)); process.exitCode = 1; }
};
// The size check is heavy, so do one chain at a time. The scanner watches chains side by side.
if (sizesOnly) for (const name of picked) await runOne(name);
else await Promise.all(picked.map(runOne));
