// What a swap must return, worked out with BigInt from recorded pool state. No RPC and no pool code.
// Written from the formulas in the Uniswap V3 and V2 whitepapers, with the rounding that favours the pool.
// Uniswap V3, V4, PancakeSwap V3 and Aerodrome CL share it: a swap is a walk over ticks, and it also stops at the
// end of every bitmap word. Those stops change no liquidity, but each one rounds, so they are needed for the last unit.

const Q96 = 1n << 96n;
const PPM = 1_000_000n;
const up = (a, b) => (a + b - 1n) / b;

function isqrt(n) {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) { const y = (x + n / x) >> 1n; if (y >= x) return x; x = y; }
}

// 2^128 / 1.0001^(2^i / 2), rounded to the nearest whole number, from 400 bits of precision
const FACTORS = (() => {
  const ONE = 1n << 400n;
  let r = isqrt((ONE * ONE * 10_000n) / 10_001n); // 1 / sqrt(1.0001)
  const out = [];
  for (let i = 0; i < 20; i++) { out.push((r + (1n << 271n)) >> 272n); r = (r * r) >> 400n; }
  return out;
})();

/// sqrt(1.0001^tick) * 2^96, rounded up
export function sqrtAtTick(tick) {
  const t = Math.abs(tick);
  if (t > 887272) throw new Error('tick out of range');
  let ratio = 1n << 128n;
  for (let i = 0; i < 20; i++) if (t & (1 << i)) ratio = (ratio * FACTORS[i]) >> 128n;
  if (tick > 0) ratio = ((1n << 256n) - 1n) / ratio;
  return up(ratio, 1n << 32n);
}

/// The next stop of the walk: an initialized tick, or the end of this bitmap word.
export function nextStop(bitmap, tick, spacing, down) {
  const c = Math.floor(tick / spacing) + (down ? 0 : 1);
  const word = Math.floor(c / 256);
  const bit = c - word * 256;
  if (!(word in bitmap)) throw new Error(`bitmap word ${word} is not recorded`);
  const bits = BigInt(bitmap[word]);
  const end = down ? 0 : 255;
  for (let b = bit; ; b += down ? -1 : 1) {
    if ((bits >> BigInt(b)) & 1n) return { tick: (word * 256 + b) * spacing, initialized: true };
    if (b === end) return { tick: (word * 256 + b) * spacing, initialized: false };
  }
}

/// Exact input with no price limit. `pool`: sqrtPriceX96, tick, liquidity, tickSpacing, swapFee, bitmap, ticks.
export function clSwap(pool, amountIn, zeroForOne) {
  let [price, liquidity, left] = [BigInt(pool.sqrtPriceX96), BigInt(pool.liquidity), BigInt(amountIn)];
  let { tick } = pool;
  const fee = BigInt(pool.swapFee);
  let out = 0n;
  const crossed = [];
  let steps = 0;
  while (left > 0n) {
    if (++steps > 10_000) throw new Error('the walk does not end');
    const stop = nextStop(pool.bitmap, tick, pool.tickSpacing, zeroForOne);
    if (Math.abs(stop.tick) > 887272) throw new Error('the pool is empty before the input is used up');
    const target = sqrtAtTick(stop.tick);
    const L = liquidity << 96n;
    const [low, high] = zeroForOne ? [target, price] : [price, target];
    const forInput = (a, b) => (zeroForOne ? up(up(L * (b - a), b), a) : up(liquidity * (b - a), Q96));
    const usable = (left * (PPM - fee)) / PPM;
    const all = forInput(low, high);
    const reached = usable >= all;
    let next = target;
    if (!reached) next = zeroForOne ? up(L * price, L + usable * price) : price + (usable << 96n) / liquidity;
    const [a, b] = zeroForOne ? [next, price] : [price, next];
    out += zeroForOne ? (liquidity * (b - a)) / Q96 : (L * (b - a)) / b / a;
    const used = next === target ? all : forInput(a, b);
    left = next === target ? left - used - up(used * fee, PPM - fee) : 0n; // a last step keeps the rest as fee
    price = next;
    if (next !== target) break;
    if (stop.initialized) {
      if (!(stop.tick in pool.ticks)) throw new Error(`tick ${stop.tick} is not recorded`);
      const net = BigInt(pool.ticks[stop.tick]);
      liquidity += zeroForOne ? -net : net;
      crossed.push(stop.tick);
    }
    tick = zeroForOne ? stop.tick - 1 : stop.tick;
  }
  return { out, crossed, steps, sqrtPriceX96: price, liquidity };
}

export function v2Swap(reserveIn, reserveOut, amountIn, feeBps) {
  const x = BigInt(amountIn) * (10_000n - BigInt(feeBps));
  return (x * BigInt(reserveOut)) / (BigInt(reserveIn) * 10_000n + x);
}

/// One leg as it stands in engine/fork-records.
export function swapLeg(leg, amountIn) {
  const zeroForOne = leg.tokenIn.toLowerCase() < leg.tokenOut.toLowerCase();
  if (leg.kind === 3) {
    const r = [leg.reserve0, leg.reserve1];
    return { out: v2Swap(zeroForOne ? r[0] : r[1], zeroForOne ? r[1] : r[0], amountIn, leg.fee), crossed: [], steps: 0 };
  }
  // The record keeps words and ticks as lists, which a Solidity test can read.
  const map = (keys, values) => Object.fromEntries(keys.map((k, i) => [k, values[i]]));
  return clSwap({ ...leg, bitmap: map(leg.words, leg.bitmaps), ticks: map(leg.ticks, leg.liquidityNet) }, amountIn, zeroForOne);
}
