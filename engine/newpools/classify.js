// Stage 4. Turns what one call said about a pool into its class. No network.
import { MIN_BOUND, net } from './calc.js';

export const TX_BYTES = 900; // a transaction with up to three round trips, without compression
export const TX_GAS = 21_000 + 16 * TX_BYTES; // what it costs before the first opcode
/// Gas price in wei and the fee for the data in wei, from what the chain's own contracts said at that block. baseFee is only needed on Base.
export function gasOf(chain, gas, baseFee) {
  if (chain === 'robinhood') return gas ? { price: Number(gas[5]), data: Number(gas[0]) + TX_BYTES * Number(gas[1]) } : null;
  return gas && baseFee !== undefined ? { price: Number(baseFee), data: Number(gas[0]) } : null;
}
/// The first round trips that are worth their gas: the prefix with the most left. null when nothing was found.
export function bestPrefix(r, g) {
  const own = r.trades.reduce((s, t) => s + t.gas, 0), scale = own > 0 ? Math.max(1, r.gasUnits / own) : 1;
  let best = null, usd = 0, gas = TX_GAS;
  r.trades.forEach((t, i) => {
    usd += t.usd; gas += t.gas * scale;
    const n = net({ profitUsd: usd, gasUnits: gas, gasPriceWei: g.price, l1FeeWei: g.data, ethUsd: r.ethUsd });
    if (!best || n.netUsd > best.net) best = { net: n.netUsd, gasUsd: n.gasUsd, gross: usd, count: i + 1 };
  });
  return best;
}
/// { cls, net, bound, why }. r: the line of run.js, or nothing when the pool was not reached.
export function classify(chain, r, { baseFee } = {}) {
  // A pool is dropped only for a finite bound under $5, and only when its simulation has no answer. A round trip that was simulated and does not cover its gas is
  // NOT PROFITABLE, whatever the bound is. The two are kept apart because a dropped pool counts with its full bound against a NO-GO.
  const open = (why) => (r.bound != null && r.bound < MIN_BOUND ? say('DROPPED', `the bound is under $5, and ${why}`) : say('UNKNOWN', why));
  const say = (cls, why, more) => ({ cls, net: 0, bound: r?.bound ?? null, why, ...more });
  if (!r) return say('NOT CHECKED', 'the budget ended before this pool');
  if (r.looked === undefined) return r.notLooked ? say('UNKNOWN', `the call failed: ${r.error}`) : say('NO OLDER ROUTE', 'no known pool changes the other side of the older pools into the quote asset');
  let best = null;
  if (r.trades.length) {
    const g = gasOf(chain, r.gas, baseFee);
    if (!g || !Number.isFinite(r.ethUsd)) return open('the gas price or the price of ETH is missing');
    best = bestPrefix(r, g);
    if (best.net > 0) return say('PROFITABLE', 'the round trip pays after all costs', best);
  }
  if (r.bought && !r.soldBack && !r.wentThrough) return say('NOT SELLABLE', `a bought token could not be sold back: ${r.sellError ?? 'it pays nothing'}`);
  if (r.notLooked) return open('some older pools could not be looked at');
  if (r.failed) return open('the search did not finish');
  if (!r.passBuy && !r.passSell) {
    if (r.closer && !r.closer.other) return say('NO OLDER ROUTE', 'the smallest round trip through every older pool loses, or needs more gas than a transaction may use');
    if (r.outOfGas) return open('no older pool passed, and a swap in one of them ran out of gas');
    if (r.noLink) return open('no older pool passed, and the pool that changes its token into the quote asset did not work at this block');
    return say('NO OLDER ROUTE', 'a real swap of $5 went through in no older pool in the direction that is needed');
  }
  return best ? say('NOT PROFITABLE', 'gas costs more than the round trip pays', { gross: best.gross, gasUsd: best.gasUsd }) : say('NOT PROFITABLE', 'no round trip pays before gas');
}
