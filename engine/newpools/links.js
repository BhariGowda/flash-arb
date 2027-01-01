// Stage 1. Picks the pools that change one token into another inside a round trip: the deepest ETH and dollar pool of a chain, and the deepest pool
// against a quote asset for the tokens that most older pools are quoted in. Picked once, from the state in the middle of the window.
//
//   node engine/newpools/links.js robinhood      # needs the meter. Writes links.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { asset } from './rules.js';
import { spent } from './rpc.js';
import { at, leg } from './simulate.js';
import { unitOf, usable } from './screen.js';

const TOKENS = 25; // tokens other than the quote assets that get a link
const EACH = 30; // pools looked at for one token

/// How many dollars, roughly, a pool can take before its price moves by about one percent. Only for the choice.
export function depth(p, s, quoteIsZero, usdPerRaw) {
  if (p.kind >= 2) return Number(quoteIsZero ? s.reserve0 : s.reserve1) * usdPerRaw / 200;
  const root = Number(s.sqrtPriceX96) / 2 ** 96, l = Number(s.liquidity);
  return (quoteIsZero ? l / root : l * root) * usdPerRaw / 200;
}
async function main(chain) {
  const c = CHAINS[chain], mid = Math.floor((c.first + c.last) / 2);
  const { index, wanted, quotes } = candidates(chain, { forLinks: true });
  const out = [];
  const pick = async (token) => {
    const list = index.older(token, mid - 1_000_000, '').filter((p) => { const y = asset(p.c0, c) === token ? p.c1 : p.c0; return quotes.has(asset(y, c)) && asset(y, c) !== token && (!p.hooks || /^0x0+$/.test(p.hooks)) && (p.fee ?? 0) <= 10_000; }).slice(0, EACH);
    if (!list.length) return;
    const from = list.map((p) => (asset(p.c0, c) === token ? p.c1 : p.c0));
    const [states] = await at(c, chain, mid, [{ on: 'Looker', fn: 'states', args: [list.map((p, i) => leg(p, from[i])), from.map((t) => unitOf(t, c))] }]);
    const rows = list.map((p, i) => ({ p, s: states[i], d: states[i].ok ? depth(p, states[i], from[i] === p.c0, c.quotes[from[i]].usd ? 1e-6 : 1.56e-15) * (1 - (p.fee ?? 3000) / 20_000) : 0 })).filter((x) => { x.s.want = 0n; return usable(x.s); }).sort((x, y) => y.d - x.d);
    if (rows[0]?.d > 10) out.push({ ...rows[0].p, depthUsd: Math.round(rows[0].d) });
  };
  await pick(c.weth);
  for (const t of wanted.slice(0, TOKENS)) await pick(t);
  const FILE = new URL('links.json', import.meta.url);
  const all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  all[chain] = out;
  writeFileSync(FILE, `${JSON.stringify(all, null, 1)}\n`);
  console.log(chain, out.map((p) => `${p.name} ${p.fee ?? p.spacing} ${p.c0.slice(0, 8)}/${p.c1.slice(0, 8)} ${p.depthUsd}`).join('\n'));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('1', `pools for changing tokens on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
