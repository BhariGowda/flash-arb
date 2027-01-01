// Stage 1. Which hard-to-sell collateral could pay at all, from the open data alone. No RPC.
//
//   node engine/unwind/ceiling.js          # writes engine/unwind/ceiling.json
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { GATE, ceiling } from './gate.js';

/// The open data has no quoted cells. A line with another number of cells stops the run.
export function parseCsv(text) {
  const [head, ...lines] = text.trimEnd().split('\n').map((l) => l.replace(/\r$/, '').split(','));
  return lines.map((cells, i) => {
    if (cells.length !== head.length) throw new Error(`line ${i + 2} has ${cells.length} cells, not ${head.length}`);
    return Object.fromEntries(head.map((h, j) => [h, cells[j]]));
  });
}
export const liquidations = () => parseCsv(gunzipSync(readFileSync(new URL('../../data/liquidations.csv.gz', import.meta.url))).toString('utf8'));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = liquidations();
  const all = ceiling(rows);
  const left = all.filter((g) => g.monthWithoutLargestUsd > GATE.usdAMonth);
  const out = { limitUsdAMonth: GATE.usdAMonth, events: all.reduce((s, g) => s + g.events, 0), collaterals: all.length, left: left.map((g) => g.address), all };
  writeFileSync(new URL('ceiling.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${out.events} calm events without a quote in ${all.length} collaterals, ${left.length} above $${GATE.usdAMonth} a month`);
  for (const g of all.slice(0, 6)) console.log(`${g.chain} ${g.collateral}: ${g.events} events, $${g.bonusUsd.toFixed(2)}, largest $${g.largestUsd.toFixed(2)}, a month without it $${g.monthWithoutLargestUsd.toFixed(2)}`);
}
