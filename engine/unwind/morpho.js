// The sums of Morpho's liquidate(), from its verified source. Nothing here reads a file or the network.
const WAD = 10n ** 18n, SCALE = 10n ** 36n;
const up = (x, y, d) => (x * y + d - 1n) / d;
const down = (x, y, d) => (x * y) / d;

/// Liquidation incentive factor: 1 / (1 - 0.3 x (1 - LLTV)), at most 1.15.
export function incentive(lltv) {
  const f = down(WAD, WAD, WAD - down(3n * 10n ** 17n, WAD - lltv, WAD));
  return f < 115n * 10n ** 16n ? f : 115n * 10n ** 16n;
}

/// What the two ways to call liquidate give: by the amount to seize, and by the shares to repay.
export function explainRepaid({ totalBorrowAssets, totalBorrowShares, lltv, price, seized, repaidShares }) {
  const assets = (shares) => up(shares, totalBorrowAssets + 1n, totalBorrowShares + 1_000_000n);
  const f = incentive(lltv);
  const shares = up(up(up(seized, price, SCALE), WAD, f), totalBorrowShares + 1_000_000n, totalBorrowAssets + 1n);
  return [
    { how: 'by the amount to seize', seized, repaid: assets(shares) },
    { how: 'by the debt shares to repay', seized: down(down(down(repaidShares, totalBorrowAssets + 1n, totalBorrowShares + 1_000_000n), f, WAD), SCALE, price), repaid: assets(repaidShares) },
  ];
}

/// Debt over what may be borrowed. Above 1 a position can be liquidated.
export const health = ({ collateral, borrowShares, totalBorrowAssets, totalBorrowShares, price, lltv }) => {
  const debt = up(borrowShares, totalBorrowAssets + 1n, totalBorrowShares + 1_000_000n);
  const most = down(down(collateral, price, SCALE), lltv, WAD);
  return { debt, used: most ? Number((debt * 1_000_000n) / most) / 1e6 : Infinity };
};
