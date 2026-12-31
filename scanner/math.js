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

/// Current rates of a pool from its mid price and fees. Stable-curve pools carry their rates directly.
export function rateOf(x) {
  if (x.isStable) return x.rate;
  if (x.venue.type === 'v4') return rates(x.mid, v4Fee(x.protocolFee, x.lpFee, x.loanIs0), v4Fee(x.protocolFee, x.lpFee, !x.loanIs0));
  return rates(x.mid, x.feePpm);
}

/// Same integer steps as getAmountOut in Aerodrome's stable pools, x^3*y + y^3*x = k.
export function stableOut(amountIn, reserveIn, reserveOut, decIn, decOut, feePpm) {
  const E = 10n ** 18n;
  const [ui, uo] = [10n ** BigInt(decIn), 10n ** BigInt(decOut)];
  const f = (x, y) => (((x * y) / E) * ((x * x) / E + (y * y) / E)) / E;
  const d = (x, y) => (3n * x * ((y * y) / E)) / E + (((x * x) / E) * x) / E;
  const [rx, ry] = [(reserveIn * E) / ui, (reserveOut * E) / uo];
  const k = f(rx, ry);
  const x = rx + ((amountIn - (amountIn * BigInt(feePpm / 100)) / 10_000n) * E) / ui;
  let y = ry;
  for (let i = 0; i < 255; i++) {
    const at = f(x, y);
    const slope = d(x, y);
    if (slope === 0n) return 0n;
    let dy = ((at < k ? k - at : at - k) * E) / slope;
    if (at < k) {
      if (dy === 0n) { if (f(x, y + 1n) > k) { y += 1n; break; } dy = 1n; }
      y += dy;
    } else {
      if (dy === 0n) { if (at === k || f(x, y - 1n) < k) break; dy = 1n; }
      y -= dy;
    }
  }
  return ((ry - y) * uo) / E;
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
