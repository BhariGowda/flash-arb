const Q96 = 2 ** 96;

/// token per loan, in raw units, from a V3 sqrt price
export function midFromSqrt(sqrtPriceX96, loanIsToken0) {
  const r = Number(sqrtPriceX96) / Q96;
  const p = r * r; // token1 per token0
  return loanIsToken0 ? p : 1 / p;
}

export function v2Out(amountIn, reserveIn, reserveOut, feePpm) {
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n) return 0n;
  const x = amountIn * BigInt(1_000_000 - feePpm);
  return (x * reserveOut) / (reserveIn * 1_000_000n + x);
}

/// Rates after fee: buy = token out per loan in, sell = loan out per token in
export function rates(mid, buyPpm, sellPpm = buyPpm) {
  return { buy: mid * (1 - buyPpm / 1e6), sell: (1 - sellPpm / 1e6) / mid };
}

/// Uniswap V4 packs two protocol fees in one number. The swap pays it on top of the LP fee.
export function v4Fee(protocolFee, lpFee, zeroForOne) {
  const p = zeroForOne ? protocolFee & 0xfff : protocolFee >> 12;
  return p + lpFee - (p * lpFee) / 1e6;
}

/// All pool pairs whose zero-size round trip beats fees. If this is <= 0, no trade size can profit.
export function crossings(pools) {
  const out = [];
  let best = -Infinity;
  for (const b of pools) for (const s of pools) {
    if (b === s || !b.rate || !s.rate) continue;
    const edge = b.rate.buy * s.rate.sell - 1;
    if (!Number.isFinite(edge)) continue;
    if (edge > best && edge <= 1) best = edge;
    if (edge > 0) out.push({ buy: b, sell: s, edge });
  }
  return { best, routes: out.sort((x, y) => y.edge - x.edge) };
}

export function geomSizes(min, max, n) {
  const k = (max / min) ** (1 / (n - 1));
  return Array.from({ length: n }, (_, i) => min * k ** i);
}
