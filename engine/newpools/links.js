// Stage 1. Picks the pools that change one token into another inside a round trip: the deepest ETH and dollar pool of a chain, and the deepest pool
// against a quote asset for the tokens that most older pools are quoted in. Picked at three blocks: early, in the middle and late in the window.
//
//   node engine/newpools/links.js robinhood      # needs the meter. Writes links.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { asset } from './rules.js';
import { ask, hex, spent, viem } from './rpc.js';
import { at, leg } from './simulate.js';

const TOKENS = 60; // tokens other than the quote assets that get a link
const EACH = 60; // pools in one call
const MOST = 600; // pools looked at for one token, the oldest ones
const LEAST = 5; // dollars. A pool that moves by a percent with less is no link
export const ETH_USD = 1560; // only for the choice, never for a result

/// How many dollars move the price of a pool by one percent: the smaller of what has to go in and what really comes out the other way.
/// The liquidity of a pool must not be used for this. A position in one narrow range has a huge liquidity and next to no tokens.
export const depth = ([goesIn, comesOut], usdPerRaw) => Math.min(Number(goesIn), Number(comesOut)) * usdPerRaw;
/// What is wrong with an entry of links.json, or nothing. No pool can pay more of its quote token in one percent than it or the V4 manager holds.
export function impossible(l) {
  if (!(l.depthUsd >= LEAST)) return 'too shallow';
  if (!(l.heldUsd >= l.depthUsd)) return 'deeper than what is there';
}
const balance = viem.parseAbi(['function balanceOf(address) view returns (uint256)']);
async function held(c, chain, token, who, block) {
  if (/^0x0+$/.test(token)) return BigInt(await ask('eth_getBalance', [who, hex(block)], chain));
  return BigInt(await ask('eth_call', [{ to: token, data: viem.encodeFunctionData({ abi: balance, args: [who] }) }, hex(block)], chain));
}
async function main(chain) {
  const c = CHAINS[chain], points = [c.first + 200_000, Math.floor((c.first + c.last) / 2), c.last - 200_000];
  const { index, wanted, quotes } = await candidates(chain, { forLinks: true });
  const usd = (t) => (c.quotes[t].usd ? 10 ** -c.quotes[t].decimals : ETH_USD / 1e18);
  const pick = async (token, block) => {
    const y = (p) => (asset(p.c0, c) === token ? p.c1 : p.c0);
    const list = index.older(token, block, '').filter((p) => y(p) in c.quotes && asset(y(p), c) !== token && (!p.hooks || /^0x0+$/.test(p.hooks)) && (p.fee ?? 0) <= 10_000).slice(0, MOST);
    const parts = Array.from({ length: Math.ceil(list.length / EACH) }, (_, i) => list.slice(i * EACH, (i + 1) * EACH));
    const rows = (await Promise.all(parts.map(async (l) => { const [d] = await at(c, chain, block, [{ on: 'Looker', fn: 'deep', args: [l.map((p) => leg(p, y(p)))] }]); return l.map((p, i) => ({ p, d: d ? depth(d[i], usd(y(p))) : 0, failed: !d })); }))).flat();
    if (rows.some((x) => x.failed)) console.log(`${token} at ${block}: a call failed`);
    const best = rows.map((x) => ({ ...x, s: x.d * (1 - (x.p.fee ?? 3000) / 20_000) })).sort((a, b) => b.s - a.s)[0];
    if (!(best?.d >= LEAST)) return null;
    return { ...best.p, at: block, depthUsd: Math.round(best.d), heldUsd: Math.round(Number(await held(c, chain, y(best.p), best.p.kind === 0 ? c.manager : best.p.pool, block)) * usd(y(best.p))) };
  };
  const out = (await Promise.all([c.weth, ...wanted.slice(0, TOKENS)].flatMap((t) => points.map((b) => pick(t, b))))).filter(Boolean);
  for (const l of out) { const why = impossible(l); if (why) throw new Error(`${l.pool}: ${why}`); }
  const FILE = new URL('links.json', import.meta.url);
  const all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  all[chain] = out;
  writeFileSync(FILE, `${JSON.stringify(all, null, 1)}\n`);
  console.log(chain, `${wanted.length} tokens wanted`, out.map((p) => `${p.name} ${p.fee ?? p.spacing} ${p.c0.slice(0, 8)}/${p.c1.slice(0, 8)} ${p.at} depth ${p.depthUsd} held ${p.heldUsd}`).join('\n'));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('1', `pools for changing tokens on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
