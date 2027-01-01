// Stage 1. Which hard-to-sell collateral could pay at all, from the open data alone. No RPC.
// The bonus is an upper limit before every cost. It is not profit, and it says nothing about whether the collateral could be sold.
//
//   node engine/unwind/ceiling.js          # writes engine/unwind/ceiling.json
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ceiling, earlyClass, GATE } from './gate.js';
import { idOf, loadMain } from './inputs.js';

const EXPECTED = { stUSDS: 8700, ynETHx: 4300, 'ROY-ST-apyUSD': 311 }; // rough values given before the run, to compare with

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = loadMain();
  const all = ceiling(rows);
  const kept = all.filter((g) => g.kept);
  const isKept = new Set(kept.map((g) => `${g.chain}|${g.address.toLowerCase()}`));
  const reasons = {}, dropped = [], open = [];
  for (const r of rows) {
    const g = `${r.chain}|${r.collateral_address.toLowerCase()}`;
    const reason = earlyClass(r) ?? (isKept.has(g) ? null : 'collateral dropped in Stage 1');
    if (reason) { (reasons[reason] ??= {})[r.chain] = (reasons[reason][r.chain] ?? 0) + 1; if (reason === 'collateral dropped in Stage 1') dropped.push(idOf(r)); } else open.push(idOf(r));
  }
  const out = {
    what: 'upper limit from bonuses, before every cost. Not profit, and no evidence of an exit',
    limitUsdAMonth: GATE.usdAMonth, input: rows.length, excluded: reasons,
    // The first four reasons can be read from the row itself, so only the events of dropped collateral are listed one by one.
    droppedEvents: dropped, openEvents: open, expected: EXPECTED, collaterals: all,
  };
  writeFileSync(new URL('ceiling.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  for (const [k, v] of Object.entries(reasons)) console.log(`${k}: ${JSON.stringify(v)}`);
  console.log(`left open: ${open.length} events in ${kept.length} of ${all.length} collaterals`);
  for (const g of all.slice(0, 7)) console.log(`${g.chain} ${g.collateral}: ${g.events} events, $${g.bonusUsd.toFixed(2)}, largest $${g.largestUsd.toFixed(2)}, a month without it $${g.monthWithoutLargestUsd.toFixed(2)}${g.kept ? '' : ' (dropped)'}${EXPECTED[g.collateral] ? `, expected about $${EXPECTED[g.collateral]}` : ''}`);
}
