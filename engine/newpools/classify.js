// Stage 4. Turns what one call said about a pool into its class. No network.
import { bound as boundOf, MIN_BOUND, net } from './calc.js';

export const TX_BYTES = 900; // a transaction with up to three round trips, without compression
const TX_GAS = 21_000 + 16 * TX_BYTES; // what it costs before the first opcode
/// Gas price in wei and the fee for the data in wei, from what the chain's own contracts said at that block. baseFee is only needed on Base.
export function gasOf(chain, gas, baseFee) {
  if (chain === 'robinhood') return gas ? { price: Number(gas[5]), data: Number(gas[0]) + TX_BYTES * Number(gas[1]) } : null;
  return gas && baseFee !== undefined ? { price: Number(baseFee), data: Number(gas[0]) } : null;
}
/// { eligible, reason } or { cls, net, bound, why }. r: the line of run.js, or nothing when the pool was not reached.
export function classify(chain, r, { baseFee } = {}) {
  if (!r) return { eligible: true, cls: 'NOT CHECKED', net: 0, bound: null, why: 'the budget ended before this pool' };
  if (r.error && !r.olds) return { eligible: true, cls: 'UNKNOWN', net: 0, bound: null, why: `the call failed: ${r.error}` };
  const routes = r.olds.filter((o) => o.ok && o.route);
  if (!routes.length) return r.olderLeft ? { eligible: true, cls: 'UNKNOWN', net: 0, bound: null, why: 'no usable older pool among those looked at, and some were not looked at' } : { eligible: false, reason: 'notUsable' };
  const bound = boundOf({ quote: r.quoteHeldUsd, quoteUsd: 1, other: r.otherHeld, price: r.bestOlderPrice });
  const open = (why) => ({ eligible: true, cls: 'UNKNOWN', net: 0, bound, why });
  if (bound !== null && bound < MIN_BOUND) return { eligible: true, cls: 'DROPPED', net: 0, bound, why: 'the bound is under $5' };
  if (r.failed) return open('the search did not finish');
  if (!r.trades.length) return r.olderLeft ? open('no round trip paid, but some older pools were not looked at') : { eligible: true, cls: 'NOT PROFITABLE', net: 0, bound, why: 'no round trip pays before gas' };
  const g = gasOf(chain, r.gas, baseFee);
  if (!g || !Number.isFinite(r.ethUsd)) return open('the gas price or the price of ETH is missing');
  const n = net({ profitUsd: r.grossUsd, gasUnits: r.gasUnits + TX_GAS, gasPriceWei: g.price, l1FeeWei: g.data, ethUsd: r.ethUsd });
  if (n.netUsd > 0) return { eligible: true, cls: 'PROFITABLE', net: n.netUsd, bound, gasUsd: n.gasUsd, gross: r.grossUsd };
  return r.olderLeft ? open('no round trip paid after gas, but some older pools were not looked at') : { eligible: true, cls: 'NOT PROFITABLE', net: 0, bound, gasUsd: n.gasUsd, gross: r.grossUsd, why: 'gas costs more than the round trip pays' };
}
