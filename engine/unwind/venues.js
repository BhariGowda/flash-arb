// Where each collateral can be sold in one transaction, what every place pays for a size, and the steps that sell it there.
import { readFileSync } from 'node:fs';
import { A } from './events.js';
import { curve, curveOld, curveShares, flashSize, psmBuy, psmSell, quotes, redeem, v3, v4, wrap } from './simulate.js';
import { viem } from './rpc.js';

export const VENUES = JSON.parse(readFileSync(new URL('venues.json', import.meta.url), 'utf8'));
export const PARTS = 16; // a sale is split between the places in sixteenths
const low = (a) => a.toLowerCase();
const ETH = '0x0000000000000000000000000000000000000000';
const USDC_USDT = '0x3416cF6C708Da44DB2624D63ea0AAef7113527C6'; // Uniswap V3, 0.01%
const QUOTER = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e'; // Uniswap V3 QuoterV2
const MAX = 1461446703485210103287273052203988822378723970341n;
export const YND_ETH = [ETH, A.YND, 3000, 60, ETH]; // the V4 pool a winner used
const abi = viem.parseAbi(['function get_dy(int128,int128,uint256) view returns (uint256)', 'function maxWithdraw(address) view returns (uint256)', 'function maxRedeem(address) view returns (uint256)', 'function quoteExactInputSingle((address,address,uint256,uint24,uint160)) returns (uint256,uint160,uint32,uint256)', 'function price() view returns (uint256)']);
const other = { get_dy2: viem.parseAbi(['function get_dy(uint256,uint256,uint256) view returns (uint256)']) };
const one = (name) => [abi.find((f) => f.name === name)];

/// Square root price at which one stUSDS (18 decimals) pays `floor` dollars of a token. Nothing below half the value is worth a look.
const sqrt96 = (x) => BigInt(Math.floor(Math.sqrt(x) * 2 ** 48)) << 48n;
const decimals = (a) => (low(a) === low(A.USDS) ? 18 : 6);
const sides = (key, token) => (low(key[0]) === low(token) ? [true, key[1]] : [false, key[0]]);
const limitOf = (key, token, floor) => { const [zero, quote] = sides(key, token); const raw = floor * 10 ** (decimals(quote) - 18); return sqrt96(zero ? raw : 1 / raw); };

const V4S = VENUES.stUSDS.v4.map((p) => ({ ...p, quote: sides(p.key, A.stUSDS)[1], limit: limitOf(p.key, A.stUSDS, 0.5) }));
const sizesOf = (seized) => Array.from({ length: PARTS }, (_, i) => (seized * BigInt(i + 1)) / BigInt(PARTS)).filter((x) => x > 0n);

/// What every place pays for 1/16, 2/16 ... of the amount, in 18 decimal dollars, and how much the vault would redeem.
export async function bookStUsds(seized, block) {
  const sizes = sizesOf(seized);
  if (!sizes.length) return { redeemable: 0n, places: [] };
  const v3call = (a, fee) => [QUOTER, one('quoteExactInputSingle'), [[A.stUSDS, A.USDS, a, fee, sqrt96(0.5)]]];
  const [p, more] = await quotes(A.V4, V4S.map((x) => x.key), A.stUSDS, V4S.map((x) => x.limit), sizes, block, [
    [A.stUSDS, one('maxWithdraw'), ['0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb']], ...sizes.map((a) => [A.stUSDSCurve, one('get_dy'), [1n, 0n, a]]), ...sizes.map((a) => v3call(a, 500)), ...sizes.map((a) => v3call(a, 10000)),
  ]);
  const n = sizes.length;
  const places = [
    { name: 'Curve USDS/stUSDS', kind: 'curve', out: more.slice(1, n + 1).map((x) => x ?? 0n) },
    { name: 'Uniswap V3 0.05% stUSDS/USDS', kind: 'v3', pool: A.stUSDSV3, out: more.slice(n + 1, 2 * n + 1).map((x) => x?.[0] ?? 0n) },
    { name: 'Uniswap V3 1% stUSDS/USDS', kind: 'v3', pool: A.stUSDSV3High, out: more.slice(2 * n + 1).map((x) => x?.[0] ?? 0n) },
    ...V4S.map((x, i) => { const scale = 10n ** BigInt(18 - decimals(x.quote)); let best = 0n; return { name: `Uniswap V4 ${x.id.slice(0, 10)}`, kind: 'v4', v4: x, out: p[i].map(([, out]) => { best = out * scale > best ? out * scale : best; return best; }) }; }),
  ].filter((x) => x.out.some((y) => y > 0n));
  return { sizes, redeemable: more[0] ?? 0n, places };
}

/// Gives each sixteenth to the place that pays most for it. Every place pays less for more, so this is the best split. split[k] is for k + 1 parts.
export function greedy(places, parts = PARTS) {
  const have = places.map(() => 0);
  const split = [];
  for (let k = 0; k < parts; k++) {
    let best = -1, most = 0n;
    places.forEach((p, i) => { const gain = (p.out[have[i]] ?? 0n) - (have[i] ? p.out[have[i] - 1] : 0n); if (gain > most) { most = gain; best = i; } });
    if (best < 0) break;
    have[best]++;
    split.push([...have]);
  }
  return split;
}

/// The ways to sell `parts` sixteenths of stUSDS: [{ name, steps }].
export function plansStUsds(book, seized, loan, parts = PARTS) {
  const total = (seized * BigInt(parts)) / BigInt(PARTS);
  const toLoan = low(loan) === low(A.USDC) ? [v3(USDC_USDT, A.USDT, A.USDC), psmBuy(A.PSM, A.USDS, A.USDC)] : [v3(USDC_USDT, A.USDT, A.USDC), psmSell(A.PSM, A.USDC, A.USDS)];
  const direct = low(loan) === low(A.USDC) ? [psmBuy(A.PSM, A.USDS, A.USDC)] : [];
  const pool = [1, 0];
  const plans = [
    { name: 'Curve, through pool shares', steps: [curveShares(A.stUSDSCurve, A.stUSDS, A.USDS, ...pool), ...direct] },
    { name: 'Curve swap', steps: [curve(A.stUSDSCurve, A.stUSDS, A.USDS, ...pool), ...direct] },
  ];
  const split = greedy(book.places)[parts - 1];
  if (split && split.some((n, i) => n && book.places[i].kind !== 'curve')) for (const [how, sell] of [['through pool shares', curveShares], ['swap', curve]]) {
    const rest = [];
    const used = [];
    split.forEach((n, i) => {
      if (!n) return;
      const p = book.places[i];
      const amount = (seized * BigInt(n)) / BigInt(PARTS);
      used.push(`${n}/16 ${p.name}`);
      if (p.kind === 'v4') rest.push(v4(A.V4, p.v4.key, A.stUSDS, p.v4.quote, p.v4.limit, amount));
      if (p.kind === 'v3') rest.push(v3(p.pool, A.stUSDS, A.USDS, amount));
    });
    plans.push({ name: `split (${used.join(', ')}), Curve ${how}`, steps: [...rest, sell(A.stUSDSCurve, A.stUSDS, A.USDS, ...pool), ...toLoan] });
  }
  if (book.redeemable > 0n) for (const p of plans.slice(0, 2)) plans.push({ name: `redeem what the vault has, then ${p.name}`, steps: [redeem(A.stUSDS, A.stUSDS, A.USDS), ...p.steps] });
  return plans.map((p) => ({ ...p, amount: total }));
}

/// The ways to sell ynETHx for msETH. The first leg ends in WETH, the second buys msETH.
export function plansYnEthx() {
  const first = [
    ['Curve, through pool shares', [curveShares(A.ynETHxCurve, A.ynETHx, A.WETH, 0, 1)]],
    ['Curve swap', [curve(A.ynETHxCurve, A.ynETHx, A.WETH, 0, 1)]],
    ['redeem what the vault has, then Curve swap', [redeem(A.ynETHx, A.ynETHx, A.WETH), curve(A.ynETHxCurve, A.ynETHx, A.WETH, 0, 1)]],
    ['YND', [curveOld(A.ynETHxYND, A.ynETHx, A.YND, 0, 1), v4(A.V4, YND_ETH, A.YND, ETH, MAX), wrap(A.WETH)]],
    ['ynETH and wstETH', [curve(A.ynETHynETHx, A.ynETHx, A.ynETH, 1, 0), curveOld(A.ynETHwstETH, A.ynETH, A.wstETH, 0, 1), v3(A.wstETHWETH, A.wstETH, A.WETH)]],
  ];
  const second = [['Curve msETH', curve(A.msETHCurve, A.WETH, A.msETH, 1, 0)], ['Aerodrome msETH', v3(A.msETHAero, A.WETH, A.msETH)]];
  return first.flatMap(([n, a], i) => second.slice(0, i < 2 ? 2 : 1).map(([m, b]) => ({ name: `${n}, then ${m}`, steps: [...a, b] })));
}
export const plansRoy = () => VENUES['ROY-ST-apyUSD'].v4.map((p) => ({ name: 'Uniswap V4 pool with a 99% fee', steps: [v4(A.V4, p.key, A.ROY, A.USDC, MAX)] }));
export const withFlash = (steps, amount) => [...steps, flashSize(amount)];
export { abi as viewAbi, other as oldAbi };
