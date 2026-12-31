// Draws docs/arbitrage-chart.svg from ../data/arbitrage-gaps.csv. No network, no packages.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readData } from './open-data.js';
import { gapTotals, int, parseCsv, usd } from './tables.js';

const W = 760, H = 216, LEFT = 230, FULL = 440, TOP = 74, STEP = 50, BAR = 22;

/// Bars from one baseline, to scale. The image brings its own background, so it reads the same on a light and on a dark page.
export function chart(t) {
  const bars = [['On paper', 'best trade, after gas', t.paper], ['Reachable', 'still open when we could act', t.reachable], ['Still paid when quoted', 'the same trade, priced again', t.stillPaid]];
  const max = Math.max(...bars.map(([, , v]) => v));
  const title = `What ${int(t.gaps)} price gaps were worth`;
  const alt = `Bar chart. ${title}, all three runs together: ${bars.map(([name, , v]) => `${name.toLowerCase()} ${usd(v)}`).join(', ')}.`;
  const bar = ([name, note, v], i) => {
    const [y, w] = [TOP + i * STEP, (v / max) * FULL];
    const r = Math.min(4, w);
    return `  <text class="name" x="${LEFT - 14}" y="${y + 9}" text-anchor="end">${name}</text>
  <text class="note" x="${LEFT - 14}" y="${y + 25}" text-anchor="end">${note}</text>
  <path class="bar" d="M${LEFT} ${y}h${(w - r).toFixed(2)}q${r.toFixed(2)} 0 ${r.toFixed(2)} ${r.toFixed(2)}v${(BAR - 2 * r).toFixed(2)}q0 ${r.toFixed(2)} -${r.toFixed(2)} ${r.toFixed(2)}h-${(w - r).toFixed(2)}z"/>
  <text class="value" x="${(LEFT + w + 10).toFixed(1)}" y="${y + 16}">${usd(v)}</text>`;
  };
  return { alt, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
  <title id="t">${title}</title>
  <desc id="d">${alt}</desc>
  <style>
    text { font-family: system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; fill: #191919 }
    .page { fill: #ffffff; stroke: #d0d0d0 } .title { font-size: 17px; font-weight: 600 } .name { font-size: 14px } .value { font-size: 15px; font-weight: 600 }
    .note, .sub { font-size: 12px; fill: #666666 } .bar { fill: #257de0 } .axis { stroke: #8a8a8a }
    @media (prefers-color-scheme: dark) {
      text { fill: #efefef } .page { fill: #191919; stroke: #444444 } .note, .sub { fill: #9c9c9c } .bar { fill: #338ced }
    }
  </style>
  <rect class="page" x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="8"/>
  <text class="title" x="20" y="30">${title}</text>
  <text class="sub" x="20" y="49">US dollars, all three runs on Base and Robinhood Chain together</text>
${bars.map(bar).join('\n')}
  <line class="axis" x1="${LEFT}" y1="${TOP - 8}" x2="${LEFT}" y2="${TOP + 2 * STEP + BAR + 8}"/>
</svg>
` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { alt, svg } = chart(gapTotals(parseCsv(readData('arbitrage-gaps'))));
  writeFileSync(fileURLToPath(new URL('../docs/arbitrage-chart.svg', import.meta.url)), svg);
  console.log(`written to docs/arbitrage-chart.svg\n${alt}`);
}
