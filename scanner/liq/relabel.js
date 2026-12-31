// Reads again why the markets of a finished study were left out, and writes it into its results. Measures nothing. Which markets are out
// must not change, otherwise the study has to be measured again.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clean } from '../core.js';
import { filterMarkets } from './oracles.js';
import { budget, DIR, Rpc } from './rpc.js';
import { events, lastBlock, marketList } from './study.js';

for (const chain of process.argv.slice(2)) try {
  const file = join(DIR, `results-${chain}.json`);
  const res = JSON.parse(readFileSync(file));
  const rpc = new Rpc(chain);
  const { rows, end } = await events(chain, rpc);
  const markets = [...new Map(rows.map((x) => [x.market, x.m])).values()];
  const { excluded } = await filterMarkets(chain, rpc, markets, end, lastBlock(rows));
  const was = new Set(res.markets.filter((m) => m.excluded).map((m) => m.id));
  const moved = markets.filter((m) => was.has(m.marketId) !== !!excluded[m.marketId]).map((m) => m.marketId);
  if (moved.length) throw new Error(`these markets came in or fell out, measure the study again: ${moved.join(', ')}`);
  res.markets = await marketList(chain, rpc, rows, markets, excluded);
  budget.save();
  writeFileSync(file, JSON.stringify(res));
  const by = {};
  for (const m of res.markets) if (m.excluded) { const r = (by[m.excluded.why] ??= { markets: 0, events: 0, repaidUsd: 0, bonusUsd: 0, unpriced: 0 }); r.markets++; for (const k of ['events', 'repaidUsd', 'bonusUsd', 'unpriced']) r[k] += m[k]; }
  console.log(chain, JSON.stringify(by, null, 1), `${budget.used} CU`);
} catch (e) { budget.save(); console.error(chain, clean(e)); process.exitCode = 1; }
